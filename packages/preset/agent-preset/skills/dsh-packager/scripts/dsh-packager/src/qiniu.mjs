/**
 * Minimal zero-dependency Qiniu Kodo client for the packager:
 * upload a small object (build request manifest) and download a URL.
 * Credentials come from env QINIU_* or a local untracked keys/qiniu.env file.
 */
import { createHmac } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
export const DEFAULT_QINIU_ENV_FILE = join(here, '..', 'keys', 'qiniu.env')

const UP_HOSTS = {
  z0: 'upload.qiniup.com',
  z1: 'upload-z1.qiniup.com',
  z2: 'upload-z2.qiniup.com',
  na0: 'upload-na0.qiniup.com',
  as0: 'upload-as0.qiniup.com',
}
const SCHEME_RE = /^[a-z][a-z0-9+.-]*:\/\//iu

function urlsafeB64(text) {
  return Buffer.from(text, 'utf8').toString('base64').replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=+$/u, '')
}

export function qiniuUploadToken({ accessKey, secretKey, bucket, key, expiresSeconds = 3600 }) {
  const policy = urlsafeB64(JSON.stringify({
    scope: `${bucket}:${key}`,
    deadline: Math.floor(Date.now() / 1000) + expiresSeconds,
  }))
  const sign = createHmac('sha1', secretKey).update(policy).digest('base64').replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=+$/u, '')
  return `${accessKey}:${sign}:${policy}`
}

/** Bare CDN host from a value that may carry a scheme prefix or trailing slash. */
export function normalizeCdnHost(raw) {
  let value = String(raw ?? '').trim()
  while (SCHEME_RE.test(value)) value = value.replace(SCHEME_RE, '').trim()
  value = value.replace(/\/+$/u, '').trim()
  return /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/iu.test(value) ? value : undefined
}

/** Parse KEY=VALUE lines from a dotenv-style text (ignores blanks and # comments). */
export function parseEnvText(text) {
  const out = {}
  for (const line of String(text).split(/\r?\n/u)) {
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    out[key] = value
  }
  return out
}

/**
 * Load Qiniu settings from process env with fallback to keys/qiniu.env.
 * @returns {{ accessKey: string, secretKey: string, bucket: string, zone: string, cdnHost: string }}
 */
export function loadQiniuConfig({ env = process.env, envFile = DEFAULT_QINIU_ENV_FILE } = {}) {
  const fileValues = envFile && existsSync(envFile) ? parseEnvText(readFileSync(envFile, 'utf8')) : {}
  const pick = name => (env[name]?.trim() || fileValues[name]?.trim() || '')
  const accessKey = pick('QINIU_ACCESS_KEY')
  const secretKey = pick('QINIU_SECRET_KEY')
  const bucket = pick('QINIU_BUCKET')
  const zone = (pick('QINIU_ZONE') || 'z2').toLowerCase()
  const cdnHost = normalizeCdnHost(pick('QINIU_CDN_HOST'))
  const missing = []
  if (accessKey === '') missing.push('QINIU_ACCESS_KEY')
  if (secretKey === '') missing.push('QINIU_SECRET_KEY')
  if (bucket === '') missing.push('QINIU_BUCKET')
  if (cdnHost === undefined) missing.push('QINIU_CDN_HOST（裸域名，可带 https:// 前缀）')
  if (!Object.hasOwn(UP_HOSTS, zone)) throw new Error(`QINIU_ZONE 非法: ${zone}（支持 ${Object.keys(UP_HOSTS).join('|')}）`)
  if (missing.length > 0) {
    throw new Error(`缺少七牛配置: ${missing.join(', ')}（设环境变量或写入 ${envFile}）`)
  }
  return { accessKey, secretKey, bucket, zone, cdnHost }
}

/**
 * Upload a UTF-8 text object via Qiniu form upload.
 * @returns {Promise<{ key: string, url: string }>}
 */
export async function uploadTextObject(config, key, text, { mimeType = 'application/json', fetchImpl = fetch } = {}) {
  const token = qiniuUploadToken({
    accessKey: config.accessKey,
    secretKey: config.secretKey,
    bucket: config.bucket,
    key,
  })
  const form = new FormData()
  form.append('token', token)
  form.append('key', key)
  form.append('file', new Blob([text], { type: mimeType }), key.split('/').pop())
  const url = `https://${UP_HOSTS[config.zone]}/`
  const response = await fetchImpl(url, { method: 'POST', body: form })
  const body = await response.text()
  if (!response.ok) {
    throw new Error(`七牛上传失败 (${key}, status=${response.status}): ${body.slice(0, 300)}`)
  }
  return { key, url: `https://${config.cdnHost}/${key}` }
}

/** Download a text resource from the CDN with a cache-busting query. */
export async function downloadText(url, { fetchImpl = fetch, timeoutMs = 60_000 } = {}) {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) })
  const body = await response.text()
  if (!response.ok) {
    throw new Error(`下载失败 (status=${response.status}) ${url}: ${body.slice(0, 200)}`)
  }
  return body
}
