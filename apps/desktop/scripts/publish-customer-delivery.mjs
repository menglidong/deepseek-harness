/**
 * Publish a staged customer delivery directory (installer, report, checksums) to Qiniu:
 *   dsh-deliveries/<customerCode>/<buildVersion>/<filename>
 *
 * Each build version uses fresh object keys, so no CDN cache refresh is needed.
 * Upload uses the zero-dependency multipart uploader (parallel-upload-qiniu.mjs):
 * one 4MB block for small files, concurrent mkblk/mkfile for the installer.
 *
 * Environment: QINIU_ACCESS_KEY, QINIU_SECRET_KEY, QINIU_BUCKET, QINIU_CDN_HOST (bare host or
 * https URL), optional QINIU_ZONE (default z2), optional QINIU_UPLOAD_CONCURRENCY (default 16),
 * optional QINIU_DELIVERY_PREFIX (default dsh-deliveries), optional GITHUB_STEP_SUMMARY.
 *
 * Usage: node publish-customer-delivery.mjs <artifact-dir> <customer-code> <build-version>
 */
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizeQiniuCdnHost } from './qiniu-host.mjs'
import { parallelPut } from './parallel-upload-qiniu.mjs'

const FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,199}$/u
const CUSTOMER_CODE_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/u
const BUILD_VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z._+-]{0,127}$/u
const ZONES = new Set(['z0', 'z1', 'z2', 'na0', 'as0'])

function fail(message) {
  console.error(`publish-customer-delivery: ${message}`)
  process.exit(1)
}

/** Validate customer code / build version and return the object key prefix. */
export function deliveryKeyPrefix(customerCode, buildVersion, prefix = 'dsh-deliveries') {
  if (!CUSTOMER_CODE_RE.test(customerCode)) throw new Error(`invalid customer code: ${customerCode}`)
  if (!BUILD_VERSION_RE.test(buildVersion)) throw new Error(`invalid build version: ${buildVersion}`)
  if (!/^[a-z0-9][a-z0-9/-]*$/u.test(prefix) || prefix.includes('//') || prefix.endsWith('/')) {
    throw new Error(`invalid delivery prefix: ${prefix}`)
  }
  return `${prefix}/${customerCode}/${buildVersion}`
}

export function buildDeliveryKey(customerCode, buildVersion, filename, prefix = 'dsh-deliveries') {
  if (!FILENAME_RE.test(filename)) throw new Error(`invalid artifact filename: ${filename}`)
  return `${deliveryKeyPrefix(customerCode, buildVersion, prefix)}/${filename}`
}

export function contentTypeFor(filename) {
  const base = filename.toLowerCase()
  if (/\.(?:exe|msi)$/u.test(base)) return 'application/vnd.microsoft.portable-executable'
  if (base.endsWith('.blockmap')) return 'application/octet-stream'
  if (base.endsWith('.yml') || base.endsWith('.yaml')) return 'application/yaml'
  if (base.endsWith('.json')) return 'application/json'
  if (base.endsWith('.txt') || base.endsWith('.sha256')) return 'text/plain; charset=utf-8'
  return 'application/octet-stream'
}

/** List top-level files in the staged delivery directory (sorted). */
export async function listDeliveryFiles(artifactDir) {
  const entries = await readdir(artifactDir, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    if (!entry.isFile()) continue
    if (!FILENAME_RE.test(entry.name)) throw new Error(`invalid artifact filename: ${entry.name}`)
    files.push(entry.name)
  }
  if (files.length === 0) throw new Error(`no delivery files found in ${artifactDir}`)
  return files.sort()
}

async function sha256File(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

/**
 * Upload every staged delivery file and return the uploaded object list.
 */
export async function publishCustomerDelivery({ artifactDir, customerCode, buildVersion, env = process.env }) {
  const accessKey = (env.QINIU_ACCESS_KEY ?? '').trim()
  const secretKey = (env.QINIU_SECRET_KEY ?? '').trim()
  const bucket = (env.QINIU_BUCKET ?? '').trim()
  for (const [name, value] of [['QINIU_ACCESS_KEY', accessKey], ['QINIU_SECRET_KEY', secretKey], ['QINIU_BUCKET', bucket]]) {
    if (value === '') throw new Error(`${name} must be set to a non-empty value`)
  }
  const host = normalizeQiniuCdnHost(env.QINIU_CDN_HOST)
  if (host === undefined) throw new Error(`QINIU_CDN_HOST must be a bare host name, got "${env.QINIU_CDN_HOST}"`)
  const zoneName = (env.QINIU_ZONE?.trim() || 'z2').toLowerCase()
  if (!ZONES.has(zoneName)) throw new Error(`QINIU_ZONE must be one of ${[...ZONES].join(', ')}; got "${env.QINIU_ZONE}"`)
  const concurrency = Number(env.QINIU_UPLOAD_CONCURRENCY?.trim() || 16)
  const prefix = (env.QINIU_DELIVERY_PREFIX?.trim() || 'dsh-deliveries').replace(/\/+$/u, '')

  const dir = resolve(artifactDir)
  const files = await listDeliveryFiles(dir)
  const uploaded = []
  for (const filename of files) {
    const localFile = join(dir, filename)
    const fileStat = await stat(localFile)
    const sha256 = await sha256File(localFile)
    const key = buildDeliveryKey(customerCode, buildVersion, filename, prefix)
    await parallelPut({
      file: localFile,
      key,
      bucket,
      zone: zoneName,
      mimeType: contentTypeFor(filename),
      accessKey,
      secretKey,
      concurrency: Number.isFinite(concurrency) && concurrency > 0 ? concurrency : 16,
    })
    uploaded.push({ filename, size: fileStat.size, sha256, key, url: `https://${host}/${key}` })
    console.log(`publish-customer-delivery: uploaded ${key} size=${fileStat.size} sha256=${sha256}`)
  }
  return { customerCode, buildVersion, host, prefix, uploaded }
}

function summaryMarkdown(result) {
  const lines = [
    `## 客户交付已上传七牛`,
    '',
    `- 客户：\`${result.customerCode}\``,
    `- 版本：\`${result.buildVersion}\``,
    `- 目录：https://${result.host}/${result.prefix}/${result.customerCode}/${result.buildVersion}/`,
    '',
    '| 文件 | 大小 | sha256 |',
    '|---|---|---|',
    ...result.uploaded.map(f => `| ${f.filename} | ${f.size} | \`${f.sha256}\` |`),
    '',
  ]
  return lines.join('\n')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [artifactDir, customerCode, buildVersion] = process.argv.slice(2)
  if ([artifactDir, customerCode, buildVersion].some(value => value === undefined || value === '')) {
    fail('usage: node publish-customer-delivery.mjs <artifact-dir> <customer-code> <build-version>')
  }
  try {
    const result = await publishCustomerDelivery({ artifactDir, customerCode, buildVersion })
    const markdown = summaryMarkdown(result)
    console.log(markdown)
    if (process.env.GITHUB_STEP_SUMMARY?.trim()) {
      const { appendFile } = await import('node:fs/promises')
      await appendFile(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`, 'utf8')
    }
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error))
  }
}
