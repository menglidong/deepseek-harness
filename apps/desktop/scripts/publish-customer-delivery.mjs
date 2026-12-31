/**
 * Publish a staged customer delivery directory (installer, report, checksums) to Qiniu:
 *   dsh-deliveries/<customerCode>/<buildVersion>/<filename>
 *
 * Each build version uses fresh object keys, so no CDN cache refresh is needed.
 * Environment: QINIU_ACCESS_KEY, QINIU_SECRET_KEY, QINIU_BUCKET, QINIU_CDN_HOST (bare host or
 * https URL), optional QINIU_ZONE (default z2), optional QINIU_DELIVERY_PREFIX (default
 * dsh-deliveries), optional GITHUB_STEP_SUMMARY (appends a markdown summary).
 *
 * Usage: node publish-customer-delivery.mjs <artifact-dir> <qiniu-modules-dir> <customer-code> <build-version>
 */
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { createReadStream } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizeQiniuCdnHost } from './qiniu-host.mjs'
import { parallelPut } from './parallel-upload-qiniu.mjs'

const FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,199}$/u
const CUSTOMER_CODE_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/u
const BUILD_VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z._+-]{0,127}$/u
const ZONES = { z0: 'Zone_z0', z1: 'Zone_z1', z2: 'Zone_z2', na0: 'Zone_na0', as0: 'Zone_as0' }
const PARALLEL_THRESHOLD = 32 * 1024 * 1024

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
 * @param {{ fetchImpl?: typeof fetch }} [options]
 */
export async function publishCustomerDelivery({ artifactDir, qiniuModuleDir, customerCode, buildVersion, env = process.env }) {
  for (const name of ['QINIU_ACCESS_KEY', 'QINIU_SECRET_KEY', 'QINIU_BUCKET', 'QINIU_CDN_HOST']) {
    if (env[name]?.trim() === '') throw new Error(`${name} must be set to a non-empty value`)
  }
  const accessKey = env.QINIU_ACCESS_KEY.trim()
  const secretKey = env.QINIU_SECRET_KEY.trim()
  const bucket = env.QINIU_BUCKET.trim()
  const host = normalizeQiniuCdnHost(env.QINIU_CDN_HOST)
  if (host === undefined) throw new Error(`QINIU_CDN_HOST must be a bare host name, got "${env.QINIU_CDN_HOST}"`)
  const zoneName = (env.QINIU_ZONE?.trim() || 'z2').toLowerCase()
  const zoneConst = ZONES[zoneName]
  if (zoneConst === undefined) throw new Error(`QINIU_ZONE must be one of ${Object.keys(ZONES).join(', ')}; got "${env.QINIU_ZONE}"`)
  const prefix = (env.QINIU_DELIVERY_PREFIX?.trim() || 'dsh-deliveries').replace(/\/+$/u, '')

  const dir = resolve(artifactDir)
  const files = await listDeliveryFiles(dir)
  const requireQiniu = createRequire(join(resolve(qiniuModuleDir), 'noop.js'))
  const qiniu = requireQiniu('qiniu')
  const mac = new qiniu.auth.digest.Mac(accessKey, secretKey)
  const conf = new qiniu.conf.Config({ useHttpsDomain: true, zone: qiniu.zone[zoneConst] })
  const formUploader = new qiniu.form_up.FormUploader(conf)
  const resumeUploader = new qiniu.resume_up.ResumeUploader(conf)

  async function putObject(key, localFile, mimeType, size) {
    if (size >= PARALLEL_THRESHOLD) {
      try {
        console.log(`publish-customer-delivery: parallel multipart upload ${key} (${size} bytes)`)
        await parallelPut({ file: localFile, key, bucket, zone: zoneName, mimeType, accessKey, secretKey })
        return
      } catch (error) {
        console.warn(`publish-customer-delivery: parallel upload failed (${String(error.message).slice(0, 200)}); falling back to SDK resumable uploader`)
      }
      const policy = new qiniu.rs.PutPolicy({ scope: `${bucket}:${key}`, expires: 3600 })
      const token = policy.uploadToken(mac)
      const extraResume = new qiniu.resume_up.PutExtra()
      extraResume.mimeType = mimeType
      const resultResume = await resumeUploader.putFile(token, key, localFile, extraResume)
      const statusResume = resultResume?.resp?.statusCode
      if (statusResume === undefined || statusResume >= 400) {
        throw new Error(`upload ${key} failed: HTTP ${statusResume} ${JSON.stringify(resultResume?.data ?? resultResume)}`)
      }
      return
    }
    const policy = new qiniu.rs.PutPolicy({ scope: `${bucket}:${key}`, expires: 3600 })
    const token = policy.uploadToken(mac)
    const extra = new qiniu.form_up.PutExtra()
    extra.mimeType = mimeType
    const result = await formUploader.putFile(token, key, localFile, extra)
    const status = result?.resp?.statusCode
    if (status === undefined || status >= 400) {
      throw new Error(`upload ${key} failed: HTTP ${status} ${JSON.stringify(result?.data ?? result)}`)
    }
  }

  const uploaded = []
  for (const filename of files) {
    const localFile = join(dir, filename)
    const fileStat = await stat(localFile)
    const sha256 = await sha256File(localFile)
    const key = buildDeliveryKey(customerCode, buildVersion, filename, prefix)
    await putObject(key, localFile, contentTypeFor(filename), fileStat.size)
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
  const [artifactDir, qiniuModuleDir, customerCode, buildVersion] = process.argv.slice(2)
  if ([artifactDir, qiniuModuleDir, customerCode, buildVersion].some(value => value === undefined || value === '')) {
    fail('usage: node publish-customer-delivery.mjs <artifact-dir> <qiniu-modules-dir> <customer-code> <build-version>')
  }
  try {
    const result = await publishCustomerDelivery({ artifactDir, qiniuModuleDir, customerCode, buildVersion })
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
