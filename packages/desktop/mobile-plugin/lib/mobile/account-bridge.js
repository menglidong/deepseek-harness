// 2026-12-27：桌面账号桥——把宿主实例绑定到当前网关账号并拿到 hostCredential。
'use strict';

/**
 * 桌面宿主账号桥。
 *
 * 数据来源两条：
 *   1. 桌面 Host 的 `deepseekAccount` 服务（`getPlatformSession()` / `watch()`）；
 *   2. 本地无头联调用的环境变量 `DSH_MOBILE_ACCOUNT_ORIGIN` + `DSH_MOBILE_ACCOUNT_TOKEN`。
 *
 * 账号 token 只活在本桥内存里，不落盘、不进状态、不进日志；落到 `relay.json` 的只有每实例
 * 的 `hostCredential`、账号 origin / userId / 显示名与宿主公钥标识。登录态消失时解绑并清掉
 * 本地凭据、通知 sidecar 重建隧道（不带 hostCredential 的隧道会被网关拒绝）。
 */

const crypto = require('node:crypto');
const os = require('node:os');
const { loadOrCreateHostIdentity } = require('../relay/host-identity.js');

const DEFAULT_STARTUP_GRACE_MS = 3_000;
const REQUEST_TIMEOUT_MS = 10_000;
const UNBIND_TIMEOUT_MS = 5_000;
const RETRY_MIN_MS = 15_000;
const RETRY_MAX_MS = 60_000;

function normalizeOrigin(value) {
  const raw = typeof value === 'string' ? value.trim().replace(/\/+$/, '') : '';
  if (!raw || !/^https?:\/\/[^\s/]+/i.test(raw)) return '';
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? raw : '';
  } catch {
    return '';
  }
}

function timeoutSignal(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  timer.unref?.();
  return controller.signal;
}

function normalizeSession(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const origin = normalizeOrigin(raw.origin);
  const token = typeof raw.token === 'string' ? raw.token.trim() : '';
  if (!origin || !token) return null;
  return {
    origin,
    token,
    userId: raw.userId == null ? '' : String(raw.userId),
    displayName: typeof raw.displayName === 'string' ? raw.displayName : '',
  };
}

function bindingPresent(state) {
  return Boolean(state && (state.hostCredential || state.accountOrigin || state.accountUserId || state.hostKeyId));
}

function clearBindingFields(state) {
  state.hostCredential = '';
  state.accountOrigin = '';
  state.accountUserId = '';
  state.accountName = '';
  state.accountBoundAt = 0;
  state.hostKeyId = '';
}

/**
 * @param {object} deps
 * @param {object} deps.state 宿主状态（就地修改）
 * @param {Function} deps.saveState 落盘回调
 * @param {Function} deps.onChanged 绑定变化后回调（触发 sidecar 重配）
 * @param {object} [deps.hostContext] CORDIS 根上下文（取 `deepseekAccount` 服务）
 * @param {object} [deps.account] 测试/宿主直接注入的账号服务
 * @param {Function} deps.credentials 设备凭据库
 * @param {Function} [deps.loadIdentity] 宿主身份加载器
 * @param {Function} [deps.fetchImpl] fetch 实现
 * @param {object} [deps.env] 环境变量对象
 * @param {string} [deps.version] 插件版本
 * @param {string} [deps.platform] 宿主机平台
 * @param {Function} [deps.hostname] 主机名
 * @param {number} [deps.startupGraceMs] 等账号服务/环境变量的宽限
 * @param {(message: string) => void} [deps.log]
 */
function createAccountBridge(deps) {
  const { state, saveState, onChanged, credentials } = deps;
  const hostContext = deps.hostContext || null;
  const env = deps.env || process.env;
  const fetchImpl = typeof deps.fetchImpl === 'function' ? deps.fetchImpl : globalThis.fetch;
  const loadIdentity = typeof deps.loadIdentity === 'function' ? deps.loadIdentity : loadOrCreateHostIdentity;
  const log = typeof deps.log === 'function' ? deps.log : () => {};
  const version = typeof deps.version === 'string' ? deps.version : '';
  const platform = typeof deps.platform === 'string' && deps.platform ? deps.platform : process.platform;
  const hostname = typeof deps.hostname === 'function' ? deps.hostname : () => os.hostname();
  const startupGraceMs = Number.isFinite(deps.startupGraceMs) ? Math.max(0, deps.startupGraceMs) : DEFAULT_STARTUP_GRACE_MS;

  let phase = bindingPresent(state) ? 'pending' : 'signed-out';
  let lastError = null;
  let stopped = false;
  let started = false;
  let graceElapsed = startupGraceMs <= 0;
  let graceTimer = null;
  let retryTimer = null;
  let retryDelay = RETRY_MIN_MS;
  let queue = Promise.resolve();
  let service = null;
  let injectedAccount = deps.account || null;
  let watchState = null;
  let lastRegisteredFingerprint = null;
  let serviceCleanup = null;

  function safeSave() {
    try {
      if (typeof saveState === 'function') saveState();
    } catch (error) {
      log(`account bridge: save state failed: ${error && error.message ? error.message : error}`);
    }
  }

  function notifyChanged() {
    try {
      if (typeof onChanged === 'function') onChanged();
    } catch (error) {
      log(`account bridge: notify failed: ${error && error.message ? error.message : error}`);
    }
  }

  function cancelRetryTimer() {
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    retryDelay = RETRY_MIN_MS;
  }

  function scheduleRetry() {
    if (stopped || retryTimer) return;
    const delay = retryDelay;
    retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void reconcile('retry');
    }, delay);
    retryTimer.unref?.();
  }

  function setError(code) {
    lastError = code;
    phase = 'error';
  }

  async function postGateway(origin, path, headers, body, timeoutMs = REQUEST_TIMEOUT_MS) {
    if (typeof fetchImpl !== 'function') return { networkError: true };
    let response;
    try {
      response = await fetchImpl(`${origin}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
        signal: timeoutSignal(timeoutMs),
      });
    } catch {
      return { networkError: true };
    }
    let json = null;
    try { json = await response.json(); } catch { /* 非 JSON 按失败处理 */ }
    const rawBiz = json && json.data && typeof json.data.biz_code === 'number'
      ? json.data.biz_code
      : (json && typeof json.code === 'number' ? json.code : -1);
    return {
      status: response.status,
      bizCode: Number.isFinite(rawBiz) ? rawBiz : -1,
      bizData: json && json.data ? json.data.biz_data : null,
    };
  }

  async function unbindHost(origin, credential) {
    const result = await postGateway(origin, '/api/v0/mobile/host/unbind', {
      'x-dsh-host-credential': credential,
    }, {}, UNBIND_TIMEOUT_MS);
    if (result.networkError) return false;
    if (result.status === 200 && result.bizCode === 0) return true;
    // 凭据已失效/已解绑同样算清干净。
    return result.status === 401 || result.status === 404;
  }

  function envSession() {
    const origin = normalizeOrigin(env.DSH_MOBILE_ACCOUNT_ORIGIN);
    const token = typeof env.DSH_MOBILE_ACCOUNT_TOKEN === 'string' ? env.DSH_MOBILE_ACCOUNT_TOKEN.trim() : '';
    if (!origin || !token) return null;
    return {
      origin,
      token,
      userId: env.DSH_MOBILE_ACCOUNT_USER_ID ? String(env.DSH_MOBILE_ACCOUNT_USER_ID) : '',
      displayName: typeof env.DSH_MOBILE_ACCOUNT_NAME === 'string' ? env.DSH_MOBILE_ACCOUNT_NAME : '',
    };
  }

  async function resolveSession() {
    if (service) {
      if (typeof service.getPlatformSession !== 'function') return { session: null, source: 'service' };
      try {
        const raw = await service.getPlatformSession();
        const fromService = normalizeSession(raw);
        if (fromService) return { session: fromService, source: 'service' };
      } catch {
        return { error: 'session-unavailable' };
      }
      const fromEnv = envSession();
      if (fromEnv) return { session: fromEnv, source: 'env' };
      return { session: null, source: 'service' };
    }
    const fromEnv = envSession();
    if (fromEnv) return { session: fromEnv, source: 'env' };
    return { session: null, source: 'none' };
  }

  async function handleSignedOut() {
    cancelRetryTimer();
    const oldOrigin = typeof state.accountOrigin === 'string' ? state.accountOrigin : '';
    const oldCredential = typeof state.hostCredential === 'string' ? state.hostCredential : '';
    const hadBinding = bindingPresent(state);
    clearBindingFields(state);
    lastRegisteredFingerprint = null;
    lastError = null;
    phase = 'signed-out';
    if (hadBinding) {
      safeSave();
      notifyChanged();
    }
    if (oldCredential && oldOrigin) {
      const unbound = await unbindHost(oldOrigin, oldCredential);
      if (!stopped) {
        if (!unbound) {
          // 离线登出时保留一份旧凭据，下次换账号注册可凭它接管实例。
          state.hostCredentialPrevious = oldCredential;
          safeSave();
        } else if (state.hostCredentialPrevious) {
          state.hostCredentialPrevious = '';
          safeSave();
        }
      }
    }
  }

  function applyBinding(session, identity, data, origin) {
    const credential = data && typeof data.hostCredential === 'string' ? data.hostCredential.trim() : '';
    if (!credential) return false;
    const user = data && data.user && typeof data.user === 'object' ? data.user : {};
    const userId = user.id != null ? String(user.id) : session.userId;
    const displayName = (typeof user.displayName === 'string' && user.displayName)
      || (typeof user.username === 'string' && user.username)
      || session.displayName
      || '';
    const sameOwner = state.accountOrigin === origin && state.accountUserId === userId;
    const switching = Boolean(state.accountUserId && state.accountUserId !== userId)
      || Boolean(state.accountOrigin && state.accountOrigin !== origin);
    const firstBind = state.accountDevicesCleaned !== true;
    if (firstBind || switching) {
      try {
        if (credentials && typeof credentials.revokeAllByInstance === 'function') {
          credentials.revokeAllByInstance(state.instanceId);
        }
      } catch (error) {
        log(`account bridge: revoke old credentials failed: ${error && error.message ? error.message : error}`);
      }
      state.accountDevicesCleaned = true;
    }
    const now = Date.now();
    state.hostCredential = credential;
    state.accountOrigin = origin;
    state.accountUserId = userId;
    state.accountName = displayName;
    state.accountBoundAt = sameOwner && state.accountBoundAt > 0 ? state.accountBoundAt : now;
    state.hostKeyId = identity.keyId;
    state.hostCredentialPrevious = '';
    safeSave();
    notifyChanged();
    return true;
  }

  async function handleSignedIn(session) {
    const origin = session.origin;
    let identity;
    try {
      identity = loadIdentity();
    } catch (error) {
      log(`account bridge: host identity unavailable: ${error && error.message ? error.message : error}`);
      if (!stopped) {
        setError('host-identity-unavailable');
        scheduleRetry();
      }
      return;
    }
    const tokenHash = crypto.createHash('sha256').update(session.token).digest('hex');
    const fingerprint = `${origin}\n${tokenHash}\n${identity.keyId}`;
    if (phase === 'bound'
      && state.hostCredential
      && state.accountOrigin === origin
      && state.hostKeyId === identity.keyId
      && (!session.userId || state.accountUserId === String(session.userId))
      && lastRegisteredFingerprint === fingerprint) {
      lastError = null;
      return;
    }

    // 换到另一个网关 origin：先尽力解绑旧 origin 的实例，再按新 origin 注册。
    if (state.hostCredential && state.accountOrigin && state.accountOrigin !== origin) {
      const oldOrigin = state.accountOrigin;
      const oldCredential = state.hostCredential;
      state.hostCredential = '';
      state.hostCredentialPrevious = '';
      await unbindHost(oldOrigin, oldCredential).catch(() => false);
      if (stopped) return;
    }
    const previousCredential = typeof state.hostCredential === 'string' && state.hostCredential
      ? state.hostCredential
      : (typeof state.hostCredentialPrevious === 'string' ? state.hostCredentialPrevious : '');
    const ownerChanging = Boolean(state.accountUserId && session.userId && String(session.userId) !== state.accountUserId);
    const body = {
      instanceId: String(state.instanceId || ''),
      name: typeof state.name === 'string' && state.name.trim() ? state.name.trim().slice(0, 128) : String(hostname() || '').slice(0, 128),
      platform,
      version,
      hostPublicKey: identity.publicKeyB64,
      hostKeyId: identity.keyId,
    };
    if (previousCredential && (ownerChanging || !state.hostCredential || state.accountOrigin !== origin)) {
      body.previousHostCredential = previousCredential;
    }
    const result = await postGateway(origin, '/api/v0/mobile/hosts/register', {
      'x-dsh-auth-token': session.token,
    }, body);
    if (stopped) return;
    if (result.networkError) {
      setError('gateway-unavailable');
      scheduleRetry();
      return;
    }
    if (result.status === 401 || result.status === 403) {
      const stale = state.hostCredential;
      if (stale) state.hostCredentialPrevious = stale;
      clearBindingFields(state);
      lastRegisteredFingerprint = null;
      setError(result.status === 403 ? 'account-forbidden' : 'account-token-invalid');
      safeSave();
      notifyChanged();
      return;
    }
    if (result.status === 409 || result.bizCode === 40009) {
      clearBindingFields(state);
      state.hostCredentialPrevious = '';
      lastRegisteredFingerprint = null;
      setError('instance-bound-to-another-account');
      safeSave();
      notifyChanged();
      return;
    }
    if (result.status !== 200 || result.bizCode !== 0 || !result.bizData) {
      setError('register-failed');
      scheduleRetry();
      return;
    }
    cancelRetryTimer();
    if (!applyBinding(session, identity, result.bizData, origin)) {
      setError('register-failed');
      scheduleRetry();
      return;
    }
    lastRegisteredFingerprint = fingerprint;
    lastError = null;
    phase = 'bound';
  }

  async function doReconcile() {
    if (stopped) return;
    const resolved = await resolveSession();
    if (stopped) return;
    if (resolved.error) {
      setError(resolved.error);
      scheduleRetry();
      return;
    }
    if (resolved.session) {
      await handleSignedIn(resolved.session);
      return;
    }
    // 启动宽限期内账号服务还没装载：先保留已有绑定，等宽限期结束再判登出。
    if (resolved.source === 'none' && !graceElapsed && bindingPresent(state)) {
      phase = 'pending';
      return;
    }
    await handleSignedOut();
  }

  function reconcile(reason = 'manual') {
    queue = queue.then(() => doReconcile(reason)).catch((error) => {
      log(`account bridge: reconcile failed: ${error && error.message ? error.message : error}`);
    });
    return queue;
  }

  function detachService(account) {
    if (watchState && (!account || watchState.account === account)) {
      watchState.abort.abort();
      watchState = null;
    }
    if (!account || service === account) service = null;
    void reconcile('service-detached');
  }

  function attachService(account) {
    if (!account || typeof account !== 'object') return;
    if (service === account && watchState) return;
    if (watchState) {
      watchState.abort.abort();
      watchState = null;
    }
    service = account;
    if (typeof account.watch === 'function') {
      const abort = new AbortController();
      const entry = { account, abort };
      watchState = entry;
      (async () => {
        try {
          for await (const _update of account.watch(abort.signal, true)) {
            if (abort.signal.aborted) break;
            await reconcile('watch');
          }
        } catch { /* 订阅失败按流结束处理 */ }
        if (watchState === entry && !abort.signal.aborted) {
          watchState = null;
          if (service === account) service = null;
          await reconcile('watch-ended');
        }
      })();
    }
    void reconcile('service-attached');
  }

  function getHostService(ctx, key) {
    try {
      if (!ctx) return null;
      if (typeof ctx.get === 'function') return ctx.get(key) || null;
      return ctx[key] || null;
    } catch {
      return null;
    }
  }

  function attachHostService() {
    if (injectedAccount) {
      attachService(injectedAccount);
      return;
    }
    const existing = getHostService(hostContext, 'deepseekAccount');
    if (existing) {
      attachService(existing);
      return;
    }
    if (hostContext && typeof hostContext.inject === 'function') {
      try {
        hostContext.inject(['deepseekAccount'], (accountCtx) => {
          const account = getHostService(accountCtx, 'deepseekAccount');
          if (!account) return;
          if (typeof accountCtx.effect === 'function') {
            serviceCleanup = accountCtx.effect(() => {
              attachService(account);
              return () => detachService(account);
            });
          } else {
            attachService(account);
          }
        });
      } catch (error) {
        log(`account bridge: inject deepseekAccount failed: ${error && error.message ? error.message : error}`);
      }
    }
  }

  function status() {
    const bound = phase === 'bound';
    return {
      state: phase,
      origin: bound ? String(state.accountOrigin || '') : '',
      userId: bound ? String(state.accountUserId || '') : '',
      displayName: bound ? String(state.accountName || '') : '',
      boundAt: bound ? Number(state.accountBoundAt) || 0 : 0,
      hostKeyId: bound ? String(state.hostKeyId || '') : '',
      error: lastError,
    };
  }

  async function createLoginQr() {
    const resolved = await resolveSession();
    if (resolved.error) return { ok: false, code: 'session-unavailable' };
    if (!resolved.session) return { ok: false, code: 'not-signed-in' };
    const session = resolved.session;
    const result = await postGateway(session.origin, '/api/v0/mobile/qr/login/create', {
      'x-dsh-auth-token': session.token,
    }, {});
    if (result.networkError) return { ok: false, code: 'gateway-unavailable' };
    if (result.status === 401) return { ok: false, code: 'account-token-invalid' };
    if (result.status === 403) return { ok: false, code: 'account-forbidden' };
    const qrCode = result.bizData && typeof result.bizData.code === 'string' ? result.bizData.code.trim() : '';
    const expiresAt = result.bizData && Number.isFinite(result.bizData.expiresAt) ? result.bizData.expiresAt : 0;
    if (result.status !== 200 || result.bizCode !== 0 || !qrCode || !expiresAt) {
      return { ok: false, code: 'qr-create-failed' };
    }
    return { ok: true, origin: session.origin, code: qrCode, expiresAt };
  }

  function start() {
    if (started) return bridge;
    started = true;
    stopped = false;
    if (!graceElapsed) {
      graceTimer = setTimeout(() => {
        graceTimer = null;
        graceElapsed = true;
        void reconcile('grace');
      }, startupGraceMs);
      graceTimer.unref?.();
    }
    attachHostService();
    void reconcile('start');
    return bridge;
  }

  function stop() {
    stopped = true;
    started = false;
    if (graceTimer) { clearTimeout(graceTimer); graceTimer = null; }
    cancelRetryTimer();
    if (watchState) { watchState.abort.abort(); watchState = null; }
    if (typeof serviceCleanup === 'function') {
      try { serviceCleanup(); } catch { /* dispose 清理失败不阻断 */ }
      serviceCleanup = null;
    }
    service = null;
  }

  const bridge = {
    start,
    stop,
    reconcile,
    status,
    attachService,
    createLoginQr,
  };
  return bridge;
}

module.exports = { createAccountBridge, normalizeOrigin };
