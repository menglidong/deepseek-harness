/**
 * Ed25519 signing for tenant profile bundles.
 * Envelope: ed25519:<keyId>:<base64(signature)> over the raw 32-byte sha256 digest.
 * Private keys never leave the operator's machine; nothing here logs key material.
 */
import { createPrivateKey, createPublicKey, sign, verify, createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const PKCS8_ED25519_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex')
const SPKI_ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')

function seedFromBuffer(buf) {
  if (buf.length === 32) return buf
  if (buf.length === 64) return buf.subarray(0, 32)
  throw new Error('私钥须为 32 字节 ed25519 seed（base64/hex 编码）或 PEM PKCS#8')
}

/** Load a private key from a file: PEM PKCS#8, 64-hex seed, or base64 32-byte seed. */
export function loadPrivateKeyFromFile(filePath) {
  const raw = readFileSync(filePath, 'utf8').trim()
  if (raw === '') throw new Error(`私钥文件为空: ${filePath}`)
  if (raw.includes('-----BEGIN')) {
    return createPrivateKey(raw)
  }
  if (/^[0-9a-fA-F]{64}$/u.test(raw)) {
    return createPrivateKey({ key: Buffer.concat([PKCS8_ED25519_PREFIX, Buffer.from(raw, 'hex')]), format: 'der', type: 'pkcs8' })
  }
  const decoded = Buffer.from(raw, 'base64')
  const seed = seedFromBuffer(decoded)
  return createPrivateKey({ key: Buffer.concat([PKCS8_ED25519_PREFIX, seed]), format: 'der', type: 'pkcs8' })
}

/** Derive the base64 32-byte raw public key for DSH_TENANT_PUBLIC_KEYS. */
export function publicKeyBase64(privateKey) {
  const spki = createPublicKey(privateKey).export({ format: 'der', type: 'spki' })
  return spki.subarray(spki.length - 32).toString('base64')
}

export function sha256Buffer(data) {
  return createHash('sha256').update(data).digest()
}

/** Sign payloadJson text; returns the ed25519:<keyId>:<b64> envelope and digest hex. */
export function signPayload(payloadJson, privateKey, keyId) {
  if (!keyId || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u.test(keyId)) {
    throw new Error('keyId 非法（仅允许字母数字 . _ -）')
  }
  const digest = sha256Buffer(Buffer.from(payloadJson, 'utf8'))
  const signature = sign(null, digest, privateKey)
  return {
    sha256: digest.toString('hex'),
    signature: `ed25519:${keyId}:${signature.toString('base64')}`,
  }
}

/** Verify an ed25519:<keyId>:<b64> envelope against a payloadJson text and a raw 32-byte public key (base64). */
export function verifyEnvelope(payloadJson, envelope, publicKeyB64) {
  const parts = String(envelope).split(':')
  if (parts.length !== 3 || parts[0] !== 'ed25519' || !parts[1] || !parts[2]) {
    return { ok: false, reason: 'signature 必须是 ed25519:<keyId>:<base64>' }
  }
  let keyBytes
  try {
    keyBytes = Buffer.from(publicKeyB64, 'base64')
  } catch {
    return { ok: false, reason: '公钥 base64 非法' }
  }
  if (keyBytes.length !== 32) return { ok: false, reason: '公钥必须是 32 字节 ed25519 原始公钥' }
  let pub
  try {
    pub = createPublicKey({ key: Buffer.concat([SPKI_ED25519_PREFIX, keyBytes]), format: 'der', type: 'spki' })
  } catch {
    return { ok: false, reason: '公钥无法解析' }
  }
  const digest = sha256Buffer(Buffer.from(payloadJson, 'utf8'))
  let sigBytes
  try {
    sigBytes = Buffer.from(parts[2], 'base64')
  } catch {
    return { ok: false, reason: 'signature base64 非法' }
  }
  if (sigBytes.length !== 64) return { ok: false, reason: 'signature 长度非法' }
  const ok = verify(null, digest, pub, sigBytes)
  return ok
    ? { ok: true, keyId: parts[1] }
    : { ok: false, keyId: parts[1], reason: '签名校验失败' }
}
