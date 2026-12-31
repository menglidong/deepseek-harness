/**
 * Bundle verification — mirrors apps/desktop/src/tenant-profile.ts (base.21)
 * validation rules so a bundle produced by `pack` passes the base unchanged.
 * Adds validation of the optional tenant.modules.json payload file.
 */
import { createHash, createPublicKey } from 'node:crypto'
import { MODULES_FILE } from './tenant-profile.mjs'
import { verifyEnvelope } from './signing.mjs'

const REQUIRED_FILES = ['tenant-profile.json', 'tenant.cordis.patch.yml']
const KEY_ID_RE = /^[A-Za-z0-9._-]{1,64}$/u
const PROJECT_KEY_RE = /^[a-z0-9][a-z0-9_-]{0,127}$/u
const FILE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/u
const SHA256_RE = /^[a-f0-9]{64}$/u

function record(value, label) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`desktop tenant: ${label} must be an object`)
  }
  return value
}

function onlyKeys(value, allowed, label) {
  const known = new Set(allowed)
  for (const key of Object.keys(value)) {
    if (!known.has(key)) throw new Error(`desktop tenant: unsupported ${label} field ${JSON.stringify(key)}`)
  }
}

function requiredString(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`desktop tenant: ${label} must be a non-empty string`)
  }
  return value
}

function optionalString(value, label) {
  if (value === undefined) return undefined
  if (typeof value !== 'string') throw new Error(`desktop tenant: ${label} must be a string`)
  return value
}

function parseWebOrigin(raw, label) {
  const value = requiredString(raw, label)
  let parsed
  try {
    parsed = new URL(value)
  } catch {
    throw new Error(`desktop tenant: ${label} must be an absolute URL`)
  }
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username !== '' || parsed.password !== ''
    || parsed.pathname !== '/' || parsed.search !== '' || parsed.hash !== '') {
    throw new Error(`desktop tenant: ${label} must be an HTTP(S) origin without credentials, path, query, or fragment`)
  }
  return parsed.origin
}

function validateOptionalHttpUrl(value, label) {
  if (value === undefined || value === '') return undefined
  const text = requiredString(value, label)
  let parsed
  try {
    parsed = new URL(text)
  } catch {
    throw new Error(`desktop tenant: ${label} must be an absolute URL`)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`desktop tenant: ${label} must use http or https`)
  }
  return parsed.href
}

function parseBrand(value) {
  const brand = record(value, 'brand')
  onlyKeys(brand, ['productName', 'companyName', 'appId', 'copyright', 'feedbackEnabled', 'protocol', 'dataDirs', 'links'], 'brand')
  requiredString(brand.productName, 'brand.productName')
  requiredString(brand.companyName, 'brand.companyName')
  optionalString(brand.appId, 'brand.appId')
  optionalString(brand.copyright, 'brand.copyright')
  if (brand.feedbackEnabled !== undefined && typeof brand.feedbackEnabled !== 'boolean') {
    throw new Error('desktop tenant: brand.feedbackEnabled must be a boolean')
  }
  if (brand.protocol !== undefined) {
    const map = record(brand.protocol, 'brand.protocol')
    onlyKeys(map, ['name', 'scheme'], 'brand.protocol')
    for (const key of Object.keys(map)) {
      if (map[key] !== undefined && typeof map[key] !== 'string') throw new Error(`desktop tenant: brand.protocol.${key} must be a string`)
    }
  }
  if (brand.links !== undefined) {
    const links = record(brand.links, 'brand.links')
    onlyKeys(links, ['website', 'docs', 'feedback', 'workbench'], 'brand.links')
    validateOptionalHttpUrl(links.website, 'brand.links.website')
    validateOptionalHttpUrl(links.docs, 'brand.links.docs')
    const feedback = validateOptionalHttpUrl(links.feedback, 'brand.links.feedback')
    if (feedback !== undefined && new URL(feedback).protocol !== 'https:') throw new Error('desktop tenant: brand.links.feedback must use https')
    const workbench = validateOptionalHttpUrl(links.workbench, 'brand.links.workbench')
    if (workbench !== undefined && new URL(workbench).protocol !== 'https:') throw new Error('desktop tenant: brand.links.workbench must use https')
  }
  if (brand.dataDirs !== undefined) {
    const dirs = record(brand.dataDirs, 'brand.dataDirs')
    onlyKeys(dirs, ['dshHomeDirName', 'agentsHomeDirName'], 'brand.dataDirs')
    for (const key of Object.keys(dirs)) {
      const name = optionalString(dirs[key], `brand.dataDirs.${key}`) ?? ''
      if (name === '') continue
      if (!/^\.[A-Za-z0-9._-]{1,63}$/u.test(name) || name === '.' || name === '..' || name.includes('/') || name.includes('\\')) {
        throw new Error(`desktop tenant: brand.dataDirs.${key} must be a single dot-prefixed directory name`)
      }
    }
    const home = optionalString(dirs.dshHomeDirName, 'brand.dataDirs.dshHomeDirName') ?? ''
    const agents = optionalString(dirs.agentsHomeDirName, 'brand.dataDirs.agentsHomeDirName') ?? ''
    if (home !== '' && home === agents) throw new Error('desktop tenant: brand.dataDirs directories must differ')
  }
}

function parseRuntime(value) {
  const runtime = record(value, 'runtime')
  onlyKeys(runtime, ['origin', 'baseURL', 'apiKeyRoute', 'apiKeyModels', 'customProvider', 'telemetry', 'webTools'], 'runtime')
  const origin = parseWebOrigin(runtime.origin, 'runtime.origin')
  const baseURLText = requiredString(runtime.baseURL, 'runtime.baseURL')
  let baseURL
  try {
    baseURL = new URL(baseURLText)
  } catch {
    throw new Error('desktop tenant: runtime.baseURL must be an absolute URL')
  }
  if (baseURL.origin !== origin || baseURL.pathname !== '/anthropic' || baseURL.search !== '' || baseURL.hash !== ''
    || baseURL.username !== '' || baseURL.password !== '') {
    throw new Error('desktop tenant: runtime.baseURL must be an HTTP(S) /anthropic URL on the runtime origin')
  }
  if (typeof runtime.apiKeyRoute !== 'boolean') throw new Error('desktop tenant: runtime.apiKeyRoute must be a boolean')
  if (typeof runtime.customProvider !== 'boolean') throw new Error('desktop tenant: runtime.customProvider must be a boolean')
  if (!Array.isArray(runtime.apiKeyModels) || runtime.apiKeyModels.some(item => typeof item !== 'string' || item.trim() === '')) {
    throw new Error('desktop tenant: runtime.apiKeyModels must be an array of non-empty strings')
  }
  const telemetry = record(runtime.telemetry, 'runtime.telemetry')
  onlyKeys(telemetry, ['disabled', 'endpoint'], 'runtime.telemetry')
  if (typeof telemetry.disabled !== 'boolean') throw new Error('desktop tenant: runtime.telemetry.disabled must be a boolean')
  validateOptionalHttpUrl(telemetry.endpoint, 'runtime.telemetry.endpoint')
  if (runtime.webTools !== 'disabled' && runtime.webTools !== 'gateway') {
    throw new Error('desktop tenant: runtime.webTools must be disabled or gateway')
  }
}

function parseDistribution(value) {
  const distribution = record(value, 'distribution')
  onlyKeys(distribution, ['mode', 'channel', 'feedProjectKey', 'feedOrigin', 'policy'], 'distribution')
  if (distribution.mode !== 'offline' && distribution.mode !== 'public-feed' && distribution.mode !== 'self-hosted') {
    throw new Error('desktop tenant: distribution.mode must be offline, public-feed, or self-hosted')
  }
  if (distribution.channel !== 'stable' && distribution.channel !== 'nightly' && distribution.channel !== 'develop') {
    throw new Error('desktop tenant: distribution.channel must be stable, nightly, or develop')
  }
  const feedProjectKey = optionalString(distribution.feedProjectKey, 'distribution.feedProjectKey')
  if (feedProjectKey !== undefined && feedProjectKey !== '' && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u.test(feedProjectKey)) {
    throw new Error('desktop tenant: distribution.feedProjectKey is invalid')
  }
  if (distribution.feedOrigin !== undefined && distribution.feedOrigin !== '') {
    parseWebOrigin(distribution.feedOrigin, 'distribution.feedOrigin')
  }
  if (distribution.policy !== undefined) {
    const policy = record(distribution.policy, 'distribution.policy')
    onlyKeys(policy, ['forceVersion', 'title', 'detail'], 'distribution.policy')
    if (policy.forceVersion !== undefined && policy.forceVersion !== null) {
      requiredString(policy.forceVersion, 'distribution.policy.forceVersion')
    }
    optionalString(policy.title, 'distribution.policy.title')
    optionalString(policy.detail, 'distribution.policy.detail')
  }
}

function parseMobile(value) {
  if (value === undefined) return
  const mobile = record(value, 'mobile')
  onlyKeys(mobile, ['relayUrl', 'registerSecret', 'enabled'], 'mobile')
  const relayUrl = requiredString(mobile.relayUrl, 'mobile.relayUrl')
  let parsed
  try { parsed = new URL(relayUrl) } catch { throw new Error('desktop tenant: mobile.relayUrl must be an absolute URL') }
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username !== '' || parsed.password !== ''
    || parsed.pathname.replace(/\/$/u, '') !== '/relay' || parsed.search !== '' || parsed.hash !== '') {
    throw new Error('desktop tenant: mobile.relayUrl must be an HTTP(S) /relay URL without credentials, query, or fragment')
  }
  const secret = optionalString(mobile.registerSecret, 'mobile.registerSecret')
  if (secret !== undefined && secret !== '' && !/^[\x21-\x7e]{16,512}$/u.test(secret)) {
    throw new Error('desktop tenant: mobile.registerSecret must be 16-512 visible ASCII characters')
  }
  if (mobile.enabled !== undefined && typeof mobile.enabled !== 'boolean') {
    throw new Error('desktop tenant: mobile.enabled must be a boolean')
  }
}

function parsePlugins(value) {
  if (value === undefined) return
  const plugins = record(value, 'plugins')
  onlyKeys(plugins, ['mode', 'marketBundle', 'officialCatalog'], 'plugins')
  const mode = optionalString(plugins.mode, 'plugins.mode')
  if (mode !== undefined && mode !== 'builtin') throw new Error('desktop tenant: plugins.mode must be builtin')
  const market = optionalString(plugins.marketBundle, 'plugins.marketBundle')
  if (market !== undefined && market !== 'disabled') throw new Error('desktop tenant: plugins.marketBundle must be disabled')
  const catalog = optionalString(plugins.officialCatalog, 'plugins.officialCatalog')
  if (catalog !== undefined && catalog !== 'keep') throw new Error('desktop tenant: plugins.officialCatalog must be keep')
}

function parseFiles(value) {
  if (!Array.isArray(value) || value.length === 0) throw new Error('desktop tenant: files must be a non-empty array')
  const files = []
  for (const item of value) {
    if (typeof item !== 'string' || !FILE_NAME_RE.test(item) || item.includes('..') || item.startsWith('/') || item.includes('\\')) {
      throw new Error('desktop tenant: files contains an invalid file name')
    }
    if (files.includes(item)) throw new Error(`desktop tenant: files contains duplicate ${JSON.stringify(item)}`)
    files.push(item)
  }
  for (const required of REQUIRED_FILES) {
    if (!files.includes(required)) throw new Error(`desktop tenant: files must include ${required}`)
  }
  return files
}

/** Validate parsed tenant.modules.json; throws on schema violations. */
export function validateModulesManifest(value) {
  const root = record(value, MODULES_FILE)
  onlyKeys(root, ['schemaVersion', 'enabledBundles', 'disabledHostRows', 'modules'], MODULES_FILE)
  if (root.schemaVersion !== 1) throw new Error(`desktop tenant: ${MODULES_FILE} schemaVersion must be 1`)
  if (!Array.isArray(root.enabledBundles) || root.enabledBundles.some(v => typeof v !== 'string' || v.trim() === '')) {
    throw new Error(`desktop tenant: ${MODULES_FILE} enabledBundles must be an array of non-empty strings`)
  }
  if (!Array.isArray(root.disabledHostRows) || root.disabledHostRows.some(v => typeof v !== 'string' || v.trim() === '')) {
    throw new Error(`desktop tenant: ${MODULES_FILE} disabledHostRows must be an array of non-empty strings`)
  }
  if (!Array.isArray(root.modules)) throw new Error(`desktop tenant: ${MODULES_FILE} modules must be an array`)
  for (const item of root.modules) {
    const entry = record(item, `${MODULES_FILE} module entry`)
    onlyKeys(entry, ['id', 'enabled'], `${MODULES_FILE} module entry`)
    if (typeof entry.id !== 'string' || entry.id === '') throw new Error(`desktop tenant: ${MODULES_FILE} module id must be a non-empty string`)
    if (typeof entry.enabled !== 'boolean') throw new Error(`desktop tenant: ${MODULES_FILE} module enabled must be a boolean`)
  }
  return {
    schemaVersion: 1,
    enabledBundles: [...root.enabledBundles],
    disabledHostRows: [...root.disabledHostRows],
    modules: root.modules.map(item => ({ id: item.id, enabled: item.enabled })),
  }
}

/** Minimal semver range check covering `*`, exact versions, comparisons, ^ and ~. */
export function satisfiesRange(version, range) {
  const v = parseVersion(version)
  if (!v) throw new Error(`desktop tenant: installed version ${version} is not semver`)
  const alternatives = String(range).split('||').map(s => s.trim()).filter(Boolean)
  if (alternatives.length === 0) throw new Error('desktop tenant: baseCompatRange is not a valid semver range')
  for (const alt of alternatives) {
    if (alt === '*' || alt === 'x' || alt === '') return true
    const tokens = alt.split(/\s+/u)
    let ok = true
    for (const token of tokens) {
      if (!matchComparator(v, token)) { ok = false; break }
    }
    if (ok) return true
  }
  return false
}

function parseVersion(text) {
  const m = String(text).trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/u)
  if (!m) return null
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre: m[4] || '' }
}

function compareVersions(a, b) {
  for (const key of ['major', 'minor', 'patch']) {
    if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1
  }
  if (a.pre === b.pre) return 0
  if (a.pre === '') return 1
  if (b.pre === '') return -1
  const ap = a.pre.split('.')
  const bp = b.pre.split('.')
  for (let i = 0; i < Math.max(ap.length, bp.length); i++) {
    const x = ap[i]
    const y = bp[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    const nx = /^\d+$/u.test(x)
    const ny = /^\d+$/u.test(y)
    if (nx && ny) { if (Number(x) !== Number(y)) return Number(x) < Number(y) ? -1 : 1; continue }
    if (nx !== ny) return nx ? -1 : 1
    if (x !== y) return x < y ? -1 : 1
  }
  return 0
}

function matchComparator(v, token) {
  const m = token.match(/^(\^|~|>=|<=|>|<|=)?(.+)$/u)
  if (!m) throw new Error(`desktop tenant: baseCompatRange is not a valid semver range (${token})`)
  const op = m[1] || '='
  const target = parseVersion(m[2])
  if (!target) throw new Error(`desktop tenant: baseCompatRange is not a valid semver range (${token})`)
  const cmp = compareVersions(v, target)
  if (op === '=') return cmp === 0
  if (op === '>=') return cmp >= 0
  if (op === '<=') return cmp <= 0
  if (op === '>') return cmp > 0
  if (op === '<') return cmp < 0
  if (cmp < 0) return false
  if (op === '^') {
    if (target.major > 0) return v.major === target.major
    if (target.minor > 0) return v.major === 0 && v.minor === target.minor
    return v.major === 0 && v.minor === 0 && v.patch === target.patch
  }
  return v.major === target.major && v.minor === target.minor
}

/** Parse a JSON map keyId -> base64 raw 32-byte public key. */
export function parsePublicKeys(rawOrMap) {
  const map = typeof rawOrMap === 'string' ? JSON.parse(rawOrMap) : rawOrMap
  const entries = Object.entries(map || {})
  if (entries.length === 0) throw new Error('公钥配置为空')
  const out = new Map()
  for (const [keyId, value] of entries) {
    if (!KEY_ID_RE.test(keyId)) throw new Error(`invalid public key id ${JSON.stringify(keyId)}`)
    if (typeof value !== 'string' || value.trim() === '') throw new Error(`public key ${keyId} must be a non-empty string`)
    let b64 = value.trim()
    if (b64.includes('-----BEGIN PUBLIC KEY-----')) {
      const spki = createPublicKey(b64).export({ format: 'der', type: 'spki' })
      b64 = spki.subarray(spki.length - 32).toString('base64')
    }
    const bytes = Buffer.from(b64, 'base64')
    if (bytes.length !== 32) throw new Error(`public key ${keyId} must be 32-byte raw Ed25519 key`)
    out.set(keyId, b64)
  }
  return out
}

/**
 * Verify a bundle like the Desktop base does.
 * @param {string} raw bundle JSON text
 * @param {Map<string,string>} keys keyId -> base64 raw public key
 * @param {string} [baseVersion] installed base version for baseCompatRange check
 */
export function verifyBundle(raw, keys, baseVersion) {
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('desktop tenant: tenant profile bundle is not valid JSON')
  }
  const root = record(parsed, 'tenant profile bundle')
  onlyKeys(root, ['schemaVersion', 'algorithm', 'sha256', 'signature', 'payloadJson'], 'tenant profile bundle')
  if (root.schemaVersion !== 1) throw new Error('desktop tenant: bundle schemaVersion must be 1')
  if (root.algorithm !== 'ed25519') throw new Error('desktop tenant: bundle algorithm must be ed25519')
  const sha256 = requiredString(root.sha256, 'sha256').toLowerCase()
  if (!SHA256_RE.test(sha256)) throw new Error('desktop tenant: bundle sha256 is invalid')
  const signature = requiredString(root.signature, 'signature')
  if (typeof root.payloadJson !== 'string' || root.payloadJson === '') throw new Error('desktop tenant: bundle payloadJson is empty')
  const digestHex = sha256HexUtf8(root.payloadJson)
  if (digestHex !== sha256) throw new Error('desktop tenant: bundle payload digest does not match sha256')

  const parts = signature.split(':')
  if (parts.length !== 3 || parts[0] !== 'ed25519' || parts[1] === undefined || !KEY_ID_RE.test(parts[1])) {
    throw new Error('desktop tenant: signature must use ed25519:<keyId>:<base64>')
  }
  const keyId = parts[1]
  const publicKeyB64 = keys.get(keyId)
  if (publicKeyB64 === undefined) throw new Error(`desktop tenant: no trusted public key for ${keyId}`)
  const envResult = verifyEnvelope(root.payloadJson, signature, publicKeyB64)
  if (!envResult.ok) throw new Error('desktop tenant: tenant profile signature verification failed')

  let payload
  try {
    payload = JSON.parse(root.payloadJson)
  } catch {
    throw new Error('desktop tenant: bundle payloadJson does not contain valid JSON')
  }
  const payloadRecord = record(payload, 'bundle payload')
  const files = new Map()
  for (const [name, content] of Object.entries(payloadRecord)) {
    if (!FILE_NAME_RE.test(name) || name.includes('..') || name.startsWith('/') || name.includes('\\')) {
      throw new Error('desktop tenant: bundle payload contains an invalid file name')
    }
    if (typeof content !== 'string') throw new Error(`desktop tenant: bundle payload file ${name} must be a string`)
    files.set(name, content)
  }
  for (const required of REQUIRED_FILES) {
    if (!files.has(required)) throw new Error(`desktop tenant: bundle payload is missing ${required}`)
  }
  const manifestText = files.get('tenant-profile.json') ?? ''
  const overlayYaml = files.get('tenant.cordis.patch.yml') ?? ''
  if (overlayYaml.trim() === '' || overlayYaml.includes('\0')) throw new Error('desktop tenant: tenant overlay is empty or invalid')
  let manifestValue
  try {
    manifestValue = JSON.parse(manifestText)
  } catch {
    throw new Error('desktop tenant: tenant-profile.json inside bundle is not valid JSON')
  }
  const manifest = parseManifest(manifestValue, baseVersion)
  const declared = new Set(manifest.files)
  if (declared.size !== files.size || [...files.keys()].some(name => !declared.has(name))) {
    throw new Error('desktop tenant: manifest files do not match bundle payload files')
  }

  let modulesManifest
  if (files.has(MODULES_FILE)) {
    let modulesValue
    try {
      modulesValue = JSON.parse(files.get(MODULES_FILE))
    } catch {
      throw new Error(`desktop tenant: ${MODULES_FILE} inside bundle is not valid JSON`)
    }
    modulesManifest = validateModulesManifest(modulesValue)
  }

  return {
    manifest,
    overlayYaml,
    files,
    modulesManifest,
    sha256,
    signature,
    keyId,
  }
}

function sha256HexUtf8(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

function parseManifest(root, baseVersion) {
  record(root, 'tenant-profile.json')
  onlyKeys(root, ['schemaVersion', 'projectKey', 'tenantId', 'projectNo', 'configVersion', 'configHash', 'baseCompatRange', 'brand', 'runtime', 'distribution', 'mobile', 'plugins', 'files'], 'tenant-profile.json')
  if (root.schemaVersion !== 1) throw new Error('desktop tenant: schemaVersion must be 1')
  const projectKey = requiredString(root.projectKey, 'projectKey')
  if (!PROJECT_KEY_RE.test(projectKey)) throw new Error('desktop tenant: projectKey is invalid')
  requiredString(root.tenantId, 'tenantId')
  requiredString(root.projectNo, 'projectNo')
  if (typeof root.configVersion !== 'number' || !Number.isSafeInteger(root.configVersion) || root.configVersion < 0) {
    throw new Error('desktop tenant: configVersion must be a non-negative integer')
  }
  const configHash = requiredString(root.configHash, 'configHash').toLowerCase()
  if (!SHA256_RE.test(configHash)) throw new Error('desktop tenant: configHash must be a sha256 hex digest')
  const baseCompatRange = requiredString(root.baseCompatRange, 'baseCompatRange')
  if (baseVersion !== undefined && baseVersion !== '') {
    if (!satisfiesRange(baseVersion, baseCompatRange)) {
      throw new Error(`desktop tenant: tenant profile requires base version ${baseCompatRange}, installed ${baseVersion}`)
    }
  }
  parseBrand(root.brand)
  parseRuntime(root.runtime)
  parseDistribution(root.distribution)
  parseMobile(root.mobile)
  parsePlugins(root.plugins)
  const files = parseFiles(root.files)
  return {
    schemaVersion: 1,
    projectKey,
    tenantId: root.tenantId,
    projectNo: root.projectNo,
    configVersion: root.configVersion,
    configHash,
    baseCompatRange,
    files,
  }
}
