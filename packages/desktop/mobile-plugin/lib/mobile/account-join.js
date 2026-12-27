// 2026-12-27：账号模式免扫码入网（RSA-OAEP-256+A256GCM 信封，网关 joinToken 校验）。
'use strict';

/**
 * 账号模式入网：App 用宿主公钥加密 CEK，用 CEK 的 AES-256-GCM 把设备密钥材料交给宿主。
 *
 * 这条路由在手机尚未持有设备凭据时被调用，所以**不包 guarded**；资格由网关签发的一次性
 * joinToken 承担（宿主拿 hostCredential 调网关 `host/join/verify` 消费）。请求体、响应体
 * 都不含明文 deviceKey / T1：前者由 App 加密，后者由 responseKey 加密。
 */

const crypto = require('node:crypto');
const { sendJson, readJsonBody } = require('../shared/http-util');
const { DEVICE_KEY_RE, KEY_ID_RE } = require('../shared/e2ee-pair');
const permissions = require('./permissions.js');
const { ALG, loadOrCreateHostIdentity } = require('../relay/host-identity.js');

const JOIN_MAX_BODY = 64 * 1024;
const RESPONSE_ALG = 'A256GCM';
const INSTALL_ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;
const GATEWAY_TIMEOUT_MS = 10_000;

function b64Of(value) {
  if (typeof value !== 'string' || !value || value.length > 4096) return null;
  try {
    return Buffer.from(value, 'base64');
  } catch {
    return null;
  }
}

function aadRequest(instanceId, keyId) {
  return Buffer.from(`join|v1|${instanceId}|${keyId}`, 'utf8');
}

function aadResponse(instanceId, keyId) {
  return Buffer.from(`join|v1|resp|${instanceId}|${keyId}`, 'utf8');
}

/** 解请求信封，返回可信明文与 32 字节 responseKey；任何失败都按同一形状拒绝，不泄漏细节。 */
function openJoinEnvelope({ body, instanceId, privateKeyPem }) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  if (body.v !== 1 || body.alg !== ALG) return null;
  const keyId = typeof body.keyId === 'string' ? body.keyId : '';
  if (!KEY_ID_RE.test(keyId)) return null;
  const ek = b64Of(body.ek);
  const iv = b64Of(body.iv);
  const c = b64Of(body.c);
  if (!ek || ek.length < 128 || ek.length > 1024) return null;
  if (!iv || iv.length !== 12) return null;
  if (!c || c.length < 16 || c.length > JOIN_MAX_BODY) return null;

  let cek;
  try {
    cek = crypto.privateDecrypt(
      { key: privateKeyPem, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
      ek,
    );
  } catch {
    return null;
  }
  if (!cek || cek.length !== 32) return null;

  let plainRaw;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', cek, iv);
    decipher.setAAD(aadRequest(instanceId, keyId));
    decipher.setAuthTag(c.subarray(c.length - 16));
    plainRaw = Buffer.concat([decipher.update(c.subarray(0, c.length - 16)), decipher.final()]);
  } catch {
    return null;
  }
  let plain;
  try {
    plain = JSON.parse(plainRaw.toString('utf8'));
  } catch {
    return null;
  }
  if (!plain || typeof plain !== 'object' || Array.isArray(plain)) return null;
  if (plain.keyId !== keyId) return null;
  if (typeof plain.deviceKey !== 'string' || !DEVICE_KEY_RE.test(plain.deviceKey)) return null;
  if (typeof plain.installId !== 'string' || !INSTALL_ID_RE.test(plain.installId)) return null;
  const responseKey = b64Of(plain.responseKey);
  if (!responseKey || responseKey.length !== 32) return null;
  return { plain, responseKey };
}

/** 解网关统一信封 `{code,data:{biz_code,biz_data}}`；非 JSON / 网络错都收敛成 null。 */
async function callGateway(fetchImpl, url, options) {
  let response;
  try {
    response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS) });
  } catch {
    return { networkError: true };
  }
  let json = null;
  try { json = await response.json(); } catch { /* 非 JSON 按失败处理 */ }
  const bizCode = Number.isFinite(json?.data?.biz_code) ? json.data.biz_code : Number(json?.code);
  return {
    status: response.status,
    bizCode: Number.isFinite(bizCode) ? bizCode : -1,
    bizData: json?.data?.biz_data ?? null,
  };
}

function sealJoinResponse(responseKey, instanceId, keyId, payload) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', responseKey, iv);
  cipher.setAAD(aadResponse(instanceId, keyId));
  const encrypted = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(payload), 'utf8')), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    ok: true,
    alg: RESPONSE_ALG,
    iv: iv.toString('base64'),
    c: Buffer.concat([encrypted, tag]).toString('base64'),
  };
}

function metadataText(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/**
 * `POST /api/mobile/v1/account/join` 的 handler（匿名路由：`(req, res)`，不包 guarded）。
 *
 * @param {object} deps
 * @param {object} deps.state 宿主状态（instanceId / accountOrigin / hostCredential）
 * @param {object} deps.credentials 设备凭据库（issue / revoke）
 * @param {Function} [deps.getHistoryKey] 实例历史密钥取值器
 * @param {Function} [deps.loadIdentity] 宿主身份密钥加载器（测试可替换）
 * @param {Function} [deps.fetchImpl] fetch 实现（测试可注入）
 * @param {(message: string) => void} [deps.log]
 */
function createAccountJoinHandler(deps) {
  const { state, credentials } = deps;
  const loadIdentity = typeof deps.loadIdentity === 'function'
    ? deps.loadIdentity
    : (typeof deps.identityLoader === 'function' ? deps.identityLoader : loadOrCreateHostIdentity);
  const fetchImpl = typeof deps.fetchImpl === 'function' ? deps.fetchImpl : globalThis.fetch;
  const log = typeof deps.log === 'function' ? deps.log : () => {};
  const getHistoryKey = typeof deps.getHistoryKey === 'function' ? deps.getHistoryKey : null;
  const hostPlatform = typeof deps.hostPlatform === 'function' ? deps.hostPlatform : (() => process.platform);

  return async function handleAccountJoin(req, res) {
    if (String(req?.method || 'POST').toUpperCase() !== 'POST') {
      sendJson(res, 405, { ok: false, code: 'method-not-allowed', error: '这条要 POST' });
      return;
    }
    const origin = typeof state.accountOrigin === 'string' ? state.accountOrigin.trim().replace(/\/+$/, '') : '';
    const hostCredential = typeof state.hostCredential === 'string' ? state.hostCredential.trim() : '';
    if (!origin || !hostCredential || !/^https?:\/\/[^\s/]+/i.test(origin) || typeof fetchImpl !== 'function') {
      sendJson(res, 503, { ok: false, code: 'account-not-bound', error: '这台电脑还没有绑定账号，请先在桌面端登录账号' });
      return;
    }
    const joinToken = typeof req?.headers?.['x-dsh-join-token'] === 'string'
      ? req.headers['x-dsh-join-token'].trim()
      : '';
    if (!joinToken || joinToken.length > 256) {
      sendJson(res, 401, { ok: false, code: 'join-token-invalid', error: '入网凭证缺失或已失效' });
      return;
    }
    const body = await readJsonBody(req, JOIN_MAX_BODY);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      sendJson(res, 400, { ok: false, code: 'join-request-invalid', error: 'invalid join request' });
      return;
    }

    const instanceId = String(state.instanceId || '');
    let identity;
    try {
      identity = loadIdentity();
    } catch (error) {
      log(`join: host identity unavailable: ${error && error.message}`);
      sendJson(res, 500, { ok: false, code: 'internal-error', error: 'internal error' });
      return;
    }
    const opened = openJoinEnvelope({ body, instanceId, privateKeyPem: identity.privateKeyPem });
    if (!opened) {
      sendJson(res, 400, { ok: false, code: 'join-request-invalid', error: 'invalid join request' });
      return;
    }
    const { plain, responseKey } = opened;
    const keyId = plain.keyId;

    const verified = await callGateway(fetchImpl, `${origin}/api/v0/mobile/host/join/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-dsh-host-credential': hostCredential },
      body: JSON.stringify({ joinToken }),
    });
    if (verified.networkError) {
      sendJson(res, 502, { ok: false, code: 'gateway-unavailable', error: '无法连接账号网关，请稍后再试' });
      return;
    }
    if (verified.status === 401 && verified.bizCode === 40102) {
      sendJson(res, 503, { ok: false, code: 'account-not-bound', error: '这台电脑的账号绑定已失效，请在桌面端重新登录' });
      return;
    }
    if (verified.status === 401 || verified.status === 403 || verified.bizCode === 40101) {
      sendJson(res, 401, { ok: false, code: 'join-token-invalid', error: '入网凭证已过期或已使用，请回到 App 重试' });
      return;
    }
    if (verified.status !== 200 || verified.bizCode !== 0 || !verified.bizData) {
      sendJson(res, 502, { ok: false, code: 'gateway-unavailable', error: '账号网关暂时不可用，请稍后再试' });
      return;
    }
    const grant = verified.bizData;
    if (String(grant.instanceId || '') !== instanceId
      || String(grant.deviceKeyId || '') !== keyId
      || String(grant.installId || '') !== plain.installId) {
      sendJson(res, 401, { ok: false, code: 'join-token-invalid', error: '入网凭证与这台设备不匹配' });
      return;
    }

    const deviceId = crypto.randomUUID();
    const deviceMeta = {
      deviceId,
      name: metadataText(plain.deviceName, 64),
      model: metadataText(plain.model, 64),
      platform: metadataText(plain.platform, 32),
      osVersion: metadataText(plain.osVersion, 32),
      appVersion: metadataText(plain.appVersion, 32),
      packageId: metadataText(plain.packageId, 32),
    };
    let issued;
    try {
      issued = credentials.issue(instanceId, deviceMeta, '', undefined, {
        deviceKey: plain.deviceKey,
        keyId,
        permissions: permissions.permissionsForTier('full'),
      });
    } catch (error) {
      log(`join: issue credential failed: ${error && error.message}`);
      sendJson(res, 500, { ok: false, code: 'internal-error', error: 'internal error' });
      return;
    }

    const registered = await callGateway(fetchImpl, `${origin}/api/v0/mobile/host/devices/upsert`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-dsh-host-credential': hostCredential },
      body: JSON.stringify({
        deviceId,
        deviceName: deviceMeta.name,
        keyId,
        platform: deviceMeta.platform,
        appVersion: deviceMeta.appVersion,
      }),
    });
    if (registered.networkError || registered.status !== 200 || registered.bizCode !== 0) {
      try {
        if (credentials && typeof credentials.revoke === 'function') credentials.revoke(issued.credential, instanceId);
      } catch { /* 回滚尽力而为 */ }
      if (registered.status === 401 && registered.bizCode === 40102) {
        sendJson(res, 503, { ok: false, code: 'account-not-bound', error: '这台电脑的账号绑定已失效，请在桌面端重新登录' });
        return;
      }
      sendJson(res, 502, { ok: false, code: 'device-register-failed', error: '设备登记失败，请稍后再试' });
      return;
    }

    const historyKey = getHistoryKey ? (getHistoryKey() || '') : '';
    const payload = {
      ok: true,
      proto: 2,
      instanceId,
      deviceId,
      deviceCredential: issued.credential,
      credentialExpiresAt: issued.expiresAt,
      permissions: Array.isArray(issued.permissions) ? issued.permissions : permissions.permissionsForTier('full'),
      serverTime: Date.now(),
      hostPlatform: String(hostPlatform() || process.platform),
      ...(historyKey ? { historyKey } : {}),
    };
    let sealed;
    try {
      sealed = sealJoinResponse(responseKey, instanceId, keyId, payload);
    } catch (error) {
      log(`join: seal response failed: ${error && error.message}`);
      sendJson(res, 500, { ok: false, code: 'internal-error', error: 'internal error' });
      return;
    }
    sendJson(res, 200, sealed);
  };
}

module.exports = {
  createAccountJoinHandler,
  openJoinEnvelope,
  sealJoinResponse,
  aadRequest,
  aadResponse,
  RESPONSE_ALG,
};
