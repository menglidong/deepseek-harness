// 2026-12-27：账号模式宿主身份密钥对（RSA-2048 OAEP-SHA256），私钥只落本机 0600 文件。
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ALG = 'RSA-OAEP-256+A256GCM';
const KEY_BYTES = 2048;
const KEY_ID_BYTES = 8;

function identityFile() {
  if (process.env.RELAY_HOST_IDENTITY_FILE) return process.env.RELAY_HOST_IDENTITY_FILE;
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
  return path.join(home, 'relay-host-identity.json');
}

function keyIdOfSpkiDer(der) {
  return crypto.createHash('sha256').update(der).digest('hex').slice(0, KEY_ID_BYTES * 2);
}

function generateIdentity() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: KEY_BYTES });
  const der = publicKey.export({ type: 'spki', format: 'der' });
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const publicKeyB64 = der.toString('base64');
  const keyId = keyIdOfSpkiDer(der);
  return { version: 1, alg: ALG, publicKeyB64, keyId, privateKeyPem, createdAt: Date.now() };
}

function writeIdentity(file, identity) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(identity, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
  try { fs.chmodSync(file, 0o600); } catch { /* Windows 上尽力而为 */ }
}

function validIdentity(raw) {
  if (!raw || typeof raw !== 'object') return false;
  if (typeof raw.privateKeyPem !== 'string' || typeof raw.publicKeyB64 !== 'string' || typeof raw.keyId !== 'string') return false;
  try {
    const privateKey = crypto.createPrivateKey(raw.privateKeyPem);
    const der = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'der' });
    return keyIdOfSpkiDer(der) === raw.keyId && raw.publicKeyB64 === der.toString('base64');
  } catch {
    return false;
  }
}

/** 读取或首次生成宿主身份密钥。损坏的文件会重新生成（旧设备需重新入网）。 */
function loadOrCreateHostIdentity() {
  const file = identityFile();
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (validIdentity(raw)) return { ...raw, file };
  } catch { /* 缺失或损坏都按首次生成处理 */ }
  const identity = generateIdentity();
  writeIdentity(file, identity);
  return { ...identity, file };
}

module.exports = { ALG, KEY_BYTES, identityFile, keyIdOfSpkiDer, generateIdentity, loadOrCreateHostIdentity };
