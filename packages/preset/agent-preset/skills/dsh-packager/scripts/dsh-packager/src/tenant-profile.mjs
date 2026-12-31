/**
 * Tenant profile manifest/payload/bundle builder — byte-parity port of Go
 * BuildTenantProfile + BuildTenantProfileBundle. The payload map is marshalled
 * with sorted keys (Go map behaviour) and its text is hashed byte-for-byte.
 */
import { goPrettyJson, sha256Hex, sortObjectKeys } from './util.mjs'

export const REQUIRED_FILES = ['tenant-profile.json', 'tenant.cordis.patch.yml']
export const MODULES_FILE = 'tenant.modules.json'

/**
 * @param {object} opts
 * @param {object} opts.cfg normalized ProjectConfig
 * @param {string} opts.overlay rendered tenant.cordis.patch.yml
 * @param {object} [opts.modulesManifest] tenant.modules.json object (optional)
 */
export function buildTenantProfile({
  projectKey,
  tenantId = '',
  projectNo = '',
  configVersion = 1,
  cfg,
  configHash,
  baseCompatRange = '*',
  overlay,
  modulesManifest,
}) {
  const key = String(projectKey || '').trim()
  if (key === '') throw new Error('projectKey 不能为空')
  if (!cfg) throw new Error('项目配置为空')
  const compat = String(baseCompatRange || '').trim() || '*'

  const files = [...REQUIRED_FILES]
  if (modulesManifest) files.push(MODULES_FILE)

  const manifest = {
    schemaVersion: 1,
    projectKey: key,
    tenantId,
    projectNo,
    configVersion,
    configHash,
    baseCompatRange: compat,
    brand: cfg.brand,
    runtime: cfg.runtime,
    distribution: cfg.distribution,
    ...(cfg.mobile === undefined ? {} : { mobile: cfg.mobile }),
    plugins: cfg.plugins,
    files,
  }
  const profileJson = goPrettyJson(manifest)

  const payloadMap = {
    'tenant-profile.json': profileJson,
    'tenant.cordis.patch.yml': overlay,
  }
  if (modulesManifest) payloadMap[MODULES_FILE] = goPrettyJson(modulesManifest)
  const payloadJson = goPrettyJson(sortObjectKeys(payloadMap))
  const sha256 = sha256Hex(payloadJson)

  return {
    schemaVersion: 1,
    filename: `tenant-profile-${key}-v${configVersion}.json`,
    sha256,
    payloadJson,
    overlayYaml: overlay,
    profileJson,
    manifest,
  }
}

/** Wrap payload text + signature into the runtime bundle envelope. */
export function buildTenantProfileBundle(payloadJson, sha256HexIn, signatureIn) {
  if (typeof payloadJson !== 'string' || payloadJson.trim() === '') {
    throw new Error('租户配置包载荷为空')
  }
  const digest = String(sha256HexIn || '').trim().toLowerCase()
  if (!/^[0-9a-f]{64}$/u.test(digest)) throw new Error('租户配置包摘要非法')
  const signature = String(signatureIn || '').trim()
  if (!signature.startsWith('ed25519:')) throw new Error('租户配置包未签名')
  return goPrettyJson({
    schemaVersion: 1,
    algorithm: 'ed25519',
    sha256: digest,
    signature,
    payloadJson,
  })
}

/** Parse bundle JSON text and return its envelope fields; throws with a clear message. */
export function parseBundleText(text) {
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    throw new Error(`bundle 不是合法 JSON: ${err.message}`)
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('bundle 顶层必须为对象')
  }
  return parsed
}
