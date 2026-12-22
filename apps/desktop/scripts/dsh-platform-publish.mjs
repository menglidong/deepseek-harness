/**
 * Publish win-x64 unsigned build artifacts to the DSH operations platform (`runner-push`).
 *
 * Flow (contract `dsh-hub/docs/platform-contract.md` §5):
 *   1. POST {apiBase}/dsh/build/uploadTicket with the job-scoped X-DSH-Build-Token
 *   2. PUT/POST each file to the returned pre-signed object-storage credential
 *   3. POST {apiBase}/dsh/build/artifactCommit with objectKey/size/sha256
 *
 * Environment: DSH_PLATFORM_API_BASE, DSH_JOB_ID, DSH_BUILD_TOKEN.
 * Usage: node dsh-platform-publish.mjs <artifact-dir>
 */
import { createHash } from 'node:crypto'
import { createReadStream, openAsBlob } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,199}$/u
const API_TIMEOUT_MS = 60_000

/** Classify a artifact filename into the platform `kind` whitelist (mirrors artifact.ClassifyKind). */
export function classifyKind(filename) {
  const base = String(filename).trim().toLowerCase()
  if (base === '') return 'other'
  if (base.endsWith('.blockmap') || base.includes('blockmap')) return 'blockmap'
  if (base.endsWith('.yml') || base.endsWith('.yaml')) return 'feed'
  if (base.includes('checksum') || base.endsWith('.sha256') || base.endsWith('.sha512')) return 'checksums'
  if (/\.(?:exe|msi|dmg|pkg|appimage|deb|rpm)$/u.test(base)) return 'installer'
  if (base.includes('portable') || base.includes('unpacked') || base.endsWith('.zip') || base.endsWith('.tar.gz') || base.endsWith('.tgz') || base.endsWith('.7z')) return 'portable'
  if (base.endsWith('.json') || base.endsWith('.txt') || base.endsWith('.md')) return 'report'
  return 'other'
}

/** Content-Type per artifact filename (matches the platform upload-ticket defaults). */
export function contentTypeForFilename(filename) {
  const base = String(filename).trim().toLowerCase()
  if (/\.(?:exe|msi)$/u.test(base)) return 'application/vnd.microsoft.portable-executable'
  if (base.endsWith('.json')) return 'application/json'
  if (base.endsWith('.yml') || base.endsWith('.yaml')) return 'application/yaml'
  if (base.endsWith('.txt') || base.endsWith('.sha256') || base.endsWith('.sha512')) return 'text/plain; charset=utf-8'
  if (base.endsWith('.zip')) return 'application/zip'
  if (base.endsWith('.html')) return 'text/html; charset=utf-8'
  return 'application/octet-stream'
}

function normalizeApiBase(raw) {
  const value = String(raw ?? '').trim().replace(/\/+$/u, '')
  if (value === '') throw new Error('DSH_PLATFORM_API_BASE 未配置')
  let parsed
  try {
    parsed = new URL(value)
  } catch {
    throw new Error(`DSH_PLATFORM_API_BASE 不是合法 URL: ${value}`)
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`DSH_PLATFORM_API_BASE 仅支持 http/https: ${value}`)
  }
  return value
}

async function sha256File(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

async function requestJson(fetchImpl, url, options) {
  const response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(API_TIMEOUT_MS) })
  const text = await response.text()
  let body
  try {
    body = JSON.parse(text)
  } catch {
    throw new Error(`平台接口返回非 JSON (status=${response.status}): ${text.slice(0, 200)}`)
  }
  if (!response.ok || body?.code !== 0) {
    const code = body?.code ?? 'unknown'
    const msg = typeof body?.msg === 'string' ? body.msg : text.slice(0, 200)
    throw new Error(`平台接口失败 (status=${response.status}, code=${code}): ${msg}`)
  }
  return body.data
}

async function uploadOne(fetchImpl, file, ticket) {
  const method = String(ticket?.uploadMethod ?? 'PUT').toUpperCase()
  if (method === 'PUT') {
    const headers = { ...(ticket.uploadHeaders ?? {}) }
    if (!Object.keys(headers).some(name => name.toLowerCase() === 'content-type')) {
      headers['Content-Type'] = file.contentType
    }
    const response = await fetchImpl(ticket.uploadUrl, {
      method: 'PUT',
      headers,
      body: await openAsBlob(file.path),
    })
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 200)
      throw new Error(`直传 PUT 失败 (${file.filename}, status=${response.status}): ${detail}`)
    }
    return
  }
  if (method === 'POST') {
    const form = new FormData()
    for (const [name, value] of Object.entries(ticket.uploadFields ?? {})) form.append(name, String(value))
    form.append(ticket.fileFieldName || 'file', await openAsBlob(file.path), file.filename)
    const response = await fetchImpl(ticket.uploadUrl, { method: 'POST', body: form })
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 200)
      throw new Error(`直传 POST 失败 (${file.filename}, status=${response.status}): ${detail}`)
    }
    return
  }
  throw new Error(`不支持的上传方式 ${method} (${file.filename})`)
}

/**
 * Publish every top-level file in `artifactDir` to the DSH platform.
 * @param {{ artifactDir: string, apiBase: string, jobId: string, token: string, fetchImpl?: typeof fetch, log?: (line: string) => void }} options
 * @returns {Promise<Array<{ kind: string, filename: string, objectKey: string, size: number, sha256: string }>>}
 */
export async function publishArtifacts(options) {
  const fetchImpl = options.fetchImpl ?? fetch
  const log = options.log ?? (line => console.log(line))
  const apiBase = normalizeApiBase(options.apiBase)
  const jobId = String(options.jobId ?? '').trim()
  const token = String(options.token ?? '').trim()
  if (jobId === '') throw new Error('DSH_JOB_ID 未配置')
  if (token === '') throw new Error('DSH_BUILD_TOKEN 未配置（runner-push 需平台签发 job 令牌）')

  const rawDir = String(options.artifactDir ?? '').trim()
  if (rawDir === '') throw new Error('缺少产物目录参数')
  const artifactDir = resolve(rawDir)
  const entries = await readdir(artifactDir, { withFileTypes: true })
  const names = entries
    .filter(entry => entry.isFile())
    .map(entry => entry.name)
    .sort()
  for (const entry of entries) {
    if (entry.isDirectory()) log(`dsh-platform-publish: 跳过目录 ${entry.name}`)
  }
  if (names.length === 0) throw new Error(`产物目录为空: ${artifactDir}`)

  const files = []
  for (const filename of names) {
    if (!FILENAME_RE.test(filename)) throw new Error(`产物文件名不符合平台规则: ${filename}`)
    const path = join(artifactDir, filename)
    const info = await stat(path)
    if (!info.isFile() || info.size <= 0) throw new Error(`产物文件为空或不可读: ${filename}`)
    files.push({
      path,
      filename,
      kind: classifyKind(filename),
      contentType: contentTypeForFilename(filename),
      size: info.size,
      sha256: await sha256File(path),
    })
  }

  const headers = {
    'Content-Type': 'application/json',
    'X-DSH-Build-Token': token,
  }
  const ticketData = await requestJson(fetchImpl, `${apiBase}/dsh/build/uploadTicket`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jobId,
      artifacts: files.map(file => ({
        kind: file.kind,
        filename: file.filename,
        contentType: file.contentType,
        size: file.size,
      })),
    }),
  })
  const tickets = ticketData?.tickets
  if (!Array.isArray(tickets) || tickets.length !== files.length) {
    throw new Error(`直传凭证数量不匹配: files=${files.length} tickets=${Array.isArray(tickets) ? tickets.length : 'invalid'}`)
  }
  const commitItems = []
  for (let index = 0; index < files.length; index++) {
    const file = files[index]
    const ticket = tickets[index]
    if (ticket?.kind !== file.kind || ticket?.filename !== file.filename || !ticket?.objectKey || !ticket?.uploadUrl) {
      throw new Error(`直传凭证与产物不匹配: ${file.filename}`)
    }
    log(`dsh-platform-publish: uploading ${file.filename} kind=${file.kind} size=${file.size}`)
    await uploadOne(fetchImpl, file, ticket)
    log(`dsh-platform-publish: uploaded ${file.filename} -> ${ticket.objectKey}`)
    commitItems.push({
      kind: file.kind,
      filename: file.filename,
      objectKey: ticket.objectKey,
      size: file.size,
      sha256: file.sha256,
    })
  }
  const committed = await requestJson(fetchImpl, `${apiBase}/dsh/build/artifactCommit`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jobId, artifacts: commitItems }),
  })
  log(`dsh-platform-publish: committed ${Array.isArray(committed) ? committed.length : '?'} artifacts for job ${jobId}`)
  return commitItems
}

async function main() {
  const artifactDir = process.argv[2]
  if (!artifactDir) throw new Error('usage: node dsh-platform-publish.mjs <artifact-dir>')
  await publishArtifacts({
    artifactDir,
    apiBase: process.env.DSH_PLATFORM_API_BASE ?? '',
    jobId: process.env.DSH_JOB_ID ?? '',
    token: process.env.DSH_BUILD_TOKEN ?? '',
  })
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().catch(error => {
    console.error(`dsh-platform-publish: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  })
}
