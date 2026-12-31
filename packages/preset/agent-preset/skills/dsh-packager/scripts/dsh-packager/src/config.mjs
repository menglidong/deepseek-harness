/**
 * ProjectConfig normalization/validation — byte-parity port of the platform's
 * Go implementation (mldong-goframe-dsh/internal/modules/dsh/utils/config.go).
 * Keep field order and omitempty semantics identical so configHash matches.
 */
import { isIP } from 'node:net'
import { goCompactJson, goPrettyJson, isPlainObject, runeLength, sha256Hex } from './util.mjs'

const SCHEME_RE = /^[a-z][a-z0-9+.-]*$/u
const FEED_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u
const CONTACT_URL_RE = /^https:\/\/[^/\s]+\//u
const CUSTOM_VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$/u
const DSH_VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z._+-]{0,63}$/u
const FORCE_VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/u
const TARGETS = new Set(['win-x64', 'mac-x64', 'mac-arm64', 'linux-x64'])

class ConfigParseError extends Error {}

function parseError(detail) {
  return new ConfigParseError(`配置 JSON 解析失败: ${detail}`)
}

function strField(value, path) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw parseError(`json: cannot unmarshal ${typeof value} into Go struct field ${path} of type string`)
  return value
}

function optStr(value, path) {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') throw parseError(`json: cannot unmarshal ${typeof value} into Go struct field ${path} of type string`)
  return value
}

function optBool(value, path) {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'boolean') throw parseError(`json: cannot unmarshal ${typeof value} into Go struct field ${path} of type bool`)
  return value
}

function boolValue(value, def) {
  return value === undefined ? def : value
}

function strArray(value, path) {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value)) throw parseError(`json: cannot unmarshal into Go struct field ${path} of type []string`)
  return value.map(item => {
    if (typeof item !== 'string') throw parseError(`json: cannot unmarshal into Go struct field ${path} of type string`)
    return item
  })
}

function objField(value, path) {
  if (value === undefined || value === null) return {}
  if (!isPlainObject(value)) throw parseError(`json: cannot unmarshal into Go struct field ${path} of type struct`)
  return value
}

function intField(value, path) {
  if (value === undefined || value === null) return 0
  if (typeof value !== 'number' || !Number.isInteger(value)) throw parseError(`json: cannot unmarshal into Go struct field ${path} of type int`)
  return value
}

/** Parse scheme://host[path][?query][#fragment] the way the Go url.Parse checks do. */
function parseURLish(raw) {
  if (!/^[A-Za-z][A-Za-z0-9+.-]*:\/\//u.test(raw)) return null
  const m = raw.match(/^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/u)
  if (!m) return null
  let scheme = m[1]
  let authority = m[2]
  let hasUser = false
  const at = authority.lastIndexOf('@')
  if (at >= 0) { hasUser = true; authority = authority.slice(at + 1) }
  if (!authority || /[\s]/u.test(authority)) return null
  const host = authority
  const path = m[3] || ''
  const hasQuery = Boolean(m[4])
  const hasFragment = Boolean(m[5])
  return { scheme, schemeLower: scheme.toLowerCase(), host, hostLower: host.toLowerCase(), path, hasQuery, hasFragment, hasUser }
}

function isLoopbackHost(host) {
  const h = host.toLowerCase()
  if (h === 'localhost') return true
  const ip = isIP(h)
  if (ip === 4) return h.split('.')[0] === '127'
  if (ip === 6) {
    if (h === '::1') return true
    if (/^(0{1,4}:){7}0{0,3}1$/u.test(h)) return true
    if (/^0*:0*:0*:0*:0*:0*:0*:0*1$/u.test(h)) return true
    if (h === '::ffff:127.0.0.1') return true
  }
  return false
}

function hostnameOf(host) {
  const lower = host.toLowerCase()
  if (lower.startsWith('[')) {
    const end = lower.indexOf(']')
    return end > 0 ? lower.slice(1, end) : lower
  }
  const colon = lower.lastIndexOf(':')
  return colon > 0 ? lower.slice(0, colon) : lower
}

function isHTTPOrHTTPS(parsed) {
  return parsed.schemeLower === 'http' || parsed.schemeLower === 'https'
}

function validateOptionalHTTPURL(field, raw) {
  if (raw.trim() === '') return
  const parsed = parseURLish(raw)
  if (!parsed) throw new Error(`${field} 不是合法URL`)
  if (!isHTTPOrHTTPS(parsed)) throw new Error(`${field} 仅支持 http/https`)
}

function validateOptionalContactURL(field, raw) {
  if (raw.trim() === '') return
  validateOptionalHTTPURL(field, raw)
  if (!CONTACT_URL_RE.test(raw)) {
    throw new Error(`${field} 必须为 https:// 开头且域名后带 / 的链接`)
  }
}

function normalizePureOrigin(field, raw) {
  const trimmed = raw.trim()
  if (trimmed === '') throw new Error(`${field} 不能为空`)
  const parsed = parseURLish(trimmed)
  if (!parsed) throw new Error(`${field} 不是合法URL`)
  if ((parsed.path !== '' && parsed.path !== '/') || parsed.hasQuery || parsed.hasFragment || parsed.hasUser) {
    throw new Error(`${field} 必须为纯 origin（不含路径/查询/片段）`)
  }
  if (!isHTTPOrHTTPS(parsed)) throw new Error(`${field} 必须为 HTTP 或 HTTPS`)
  return `${parsed.schemeLower}://${parsed.hostLower}`
}

function normalizeBaseURL(raw, origin) {
  const trimmed = raw.trim()
  if (trimmed === '') throw new Error('runtime.baseURL 不能为空')
  const parsed = parseURLish(trimmed)
  if (!parsed) throw new Error('runtime.baseURL 不是合法URL')
  if (`${parsed.schemeLower}://${parsed.hostLower}` !== origin) {
    throw new Error('runtime.baseURL 必须与 runtime.origin 同源')
  }
  if (parsed.path.replace(/\/$/u, '') !== '/anthropic' || parsed.hasQuery || parsed.hasFragment) {
    throw new Error('runtime.baseURL 路径必须为 /anthropic')
  }
  return `${origin}/anthropic`
}

function normalizeMobileRelayUrl(raw, origin) {
  const trimmed = raw.trim()
  if (trimmed === '') return `${origin}/relay`
  const parsed = parseURLish(trimmed)
  if (!parsed) throw new Error('mobile.relayUrl 不是合法URL')
  if (!isHTTPOrHTTPS(parsed)) throw new Error('mobile.relayUrl 仅支持 http/https')
  if (parsed.hasQuery || parsed.hasFragment || parsed.hasUser) {
    throw new Error('mobile.relayUrl 不能包含凭证/查询/片段')
  }
  if (parsed.path.replace(/\/$/u, '') !== '/relay') throw new Error('mobile.relayUrl 路径必须为 /relay')
  return `${parsed.schemeLower}://${parsed.hostLower}/relay`
}

function validChannel(channel) {
  return channel === 'stable' || channel === 'nightly' || channel === 'develop'
}

/** runtime.origin is a loopback http origin (drives allowLoopbackHttp in the overlay). */
export function runtimeIsLoopback(origin) {
  const parsed = parseURLish(origin)
  if (!parsed) return false
  return parsed.schemeLower === 'http' && isLoopbackHost(hostnameOf(parsed.host))
}

/** runtime.origin is plain http (drives allowInsecureHttp in the overlay). */
export function runtimeIsInsecureHttp(origin) {
  const parsed = parseURLish(origin)
  if (!parsed) return false
  return parsed.schemeLower === 'http'
}

/**
 * Normalize + validate a raw JSON object. Returns a NEW object matching the
 * Go ProjectConfig marshalling exactly (field order, omitempty, defaults).
 */
export function normalizeAndValidate(input) {
  if (!isPlainObject(input)) throw new Error('项目配置为空')
  const schemaVersion = intField(input.schemaVersion, 'ProjectConfig.schemaVersion')
  if (schemaVersion !== 1) throw new Error(`schemaVersion 仅支持 1（当前=${schemaVersion}）`)

  const brandIn = objField(input.brand, 'ProjectConfig.brand')
  const productName = strField(brandIn.productName, 'BrandConfig.productName')
  const companyName = strField(brandIn.companyName, 'BrandConfig.companyName')
  const appId = strField(brandIn.appId, 'BrandConfig.appId')
  const copyright = strField(brandIn.copyright, 'BrandConfig.copyright')
  const protocolIn = objField(brandIn.protocol, 'BrandConfig.protocol')
  const protoName = strField(protocolIn.name, 'ProtocolConfig.name')
  const protoScheme = strField(protocolIn.scheme, 'ProtocolConfig.scheme')
  const dataDirsIn = objField(brandIn.dataDirs, 'BrandConfig.dataDirs')
  const dshHomeDirName = strField(dataDirsIn.dshHomeDirName, 'DataDirsConfig.dshHomeDirName')
  const agentsHomeDirName = strField(dataDirsIn.agentsHomeDirName, 'DataDirsConfig.agentsHomeDirName')
  const feedbackEnabledIn = optBool(brandIn.feedbackEnabled, 'BrandConfig.feedbackEnabled')
  const linksIn = objField(brandIn.links, 'BrandConfig.links')
  const linkWebsite = strField(linksIn.website, 'LinksConfig.website')
  const linkDocs = strField(linksIn.docs, 'LinksConfig.docs')
  const linkFeedback = strField(linksIn.feedback, 'LinksConfig.feedback')
  const linkWorkbench = strField(linksIn.workbench, 'LinksConfig.workbench')

  // ---- brand validation ----
  if (productName.trim() === '') throw new Error('brand.productName 不能为空')
  if (runeLength(productName) > 200) throw new Error('brand.productName 过长(>200)')
  if (companyName.trim() === '') throw new Error('brand.companyName 不能为空')
  if (runeLength(companyName) > 200) throw new Error('brand.companyName 过长(>200)')
  if (runeLength(copyright) > 500) throw new Error('brand.copyright 过长(>500)')
  if (protoScheme !== '' && !SCHEME_RE.test(protoScheme)) throw new Error('brand.protocol.scheme 格式非法')
  if (dshHomeDirName !== '' || agentsHomeDirName !== '') {
    const checkDir = (field, name) => {
      if (name === '') return
      if (!name.startsWith('.') || name === '.' || name === '..' ||
          name.includes('/') || name.includes('\\') || Buffer.byteLength(name, 'utf8') > 64) {
        throw new Error(`${field} 必须为以 . 开头的单级目录名`)
      }
    }
    checkDir('brand.dataDirs.dshHomeDirName', dshHomeDirName)
    checkDir('brand.dataDirs.agentsHomeDirName', agentsHomeDirName)
    if (dshHomeDirName !== '' && dshHomeDirName === agentsHomeDirName) {
      throw new Error('brand.dataDirs 两个目录名不能相同')
    }
  }
  const feedbackEnabled = boolValue(feedbackEnabledIn, true)
  validateOptionalHTTPURL('brand.links.website', linkWebsite)
  validateOptionalHTTPURL('brand.links.docs', linkDocs)
  validateOptionalContactURL('brand.links.feedback', linkFeedback)
  validateOptionalContactURL('brand.links.workbench', linkWorkbench)

  const brand = { productName, companyName }
  if (appId !== '') brand.appId = appId
  if (copyright !== '') brand.copyright = copyright
  brand.protocol = {}
  if (protoName !== '') brand.protocol.name = protoName
  if (protoScheme !== '') brand.protocol.scheme = protoScheme
  brand.dataDirs = {}
  if (dshHomeDirName !== '') brand.dataDirs.dshHomeDirName = dshHomeDirName
  if (agentsHomeDirName !== '') brand.dataDirs.agentsHomeDirName = agentsHomeDirName
  brand.feedbackEnabled = feedbackEnabled
  brand.links = {}
  if (linkWebsite !== '') brand.links.website = linkWebsite
  if (linkDocs !== '') brand.links.docs = linkDocs
  if (linkFeedback !== '') brand.links.feedback = linkFeedback
  if (linkWorkbench !== '') brand.links.workbench = linkWorkbench

  // ---- runtime ----
  const runtimeIn = objField(input.runtime, 'ProjectConfig.runtime')
  const originRaw = strField(runtimeIn.origin, 'RuntimeConfig.origin')
  const baseURLRaw = strField(runtimeIn.baseURL, 'RuntimeConfig.baseURL')
  const apiKeyRouteIn = optBool(runtimeIn.apiKeyRoute, 'RuntimeConfig.apiKeyRoute')
  const apiKeyModelsRaw = strArray(runtimeIn.apiKeyModels, 'RuntimeConfig.apiKeyModels')
  const customProviderIn = optBool(runtimeIn.customProvider, 'RuntimeConfig.customProvider')
  const telemetryIn = objField(runtimeIn.telemetry, 'RuntimeConfig.telemetry')
  const telemetryDisabledIn = optBool(telemetryIn.disabled, 'TelemetryConfig.disabled')
  const telemetryEndpoint = strField(telemetryIn.endpoint, 'TelemetryConfig.endpoint')
  const webToolsIn = strField(runtimeIn.webTools, 'RuntimeConfig.webTools')

  const origin = normalizePureOrigin('runtime.origin', originRaw)
  const baseURL = normalizeBaseURL(baseURLRaw, origin)
  const apiKeyRoute = boolValue(apiKeyRouteIn, true)
  const customProvider = boolValue(customProviderIn, true)
  let apiKeyModels
  if (!apiKeyRoute) {
    if (apiKeyModelsRaw && apiKeyModelsRaw.length > 0) {
      throw new Error('runtime.apiKeyRoute=false 时 runtime.apiKeyModels 必须为空')
    }
    apiKeyModels = []
  } else {
    const seen = new Set()
    for (const id of apiKeyModelsRaw || []) {
      if (id.trim() === '') throw new Error('runtime.apiKeyModels 存在空模型 id')
      if (seen.has(id)) throw new Error(`runtime.apiKeyModels 模型 id 重复: ${id}`)
      seen.add(id)
    }
    apiKeyModels = [...(apiKeyModelsRaw || [])]
  }
  const telemetryDisabled = boolValue(telemetryDisabledIn, true)
  validateOptionalHTTPURL('runtime.telemetry.endpoint', telemetryEndpoint)
  let webTools = webToolsIn
  if (webTools === '') webTools = 'disabled'
  if (webTools !== 'disabled' && webTools !== 'gateway') throw new Error('runtime.webTools 仅支持 disabled|gateway')

  const telemetry = { disabled: telemetryDisabled }
  if (telemetryEndpoint !== '') telemetry.endpoint = telemetryEndpoint

  const runtime = {
    origin,
    baseURL,
    apiKeyRoute,
    apiKeyModels,
    customProvider,
    telemetry,
    webTools,
  }

  // ---- distribution ----
  const distIn = objField(input.distribution, 'ProjectConfig.distribution')
  const distMode = strField(distIn.mode, 'DistributionConfig.mode')
  let distChannel = strField(distIn.channel, 'DistributionConfig.channel')
  const feedProjectKey = strField(distIn.feedProjectKey, 'DistributionConfig.feedProjectKey')
  let feedOriginRaw = strField(distIn.feedOrigin, 'DistributionConfig.feedOrigin')
  const policyIn = objField(distIn.policy, 'DistributionConfig.policy')
  const forceVersion = optStr(policyIn.forceVersion, 'PolicyConfig.forceVersion')
  const policyTitle = strField(policyIn.title, 'PolicyConfig.title')
  const policyDetail = strField(policyIn.detail, 'PolicyConfig.detail')

  if (distMode !== 'offline' && distMode !== 'public-feed' && distMode !== 'self-hosted') {
    throw new Error('distribution.mode 仅支持 offline|public-feed|self-hosted')
  }
  if (distChannel === '') distChannel = 'stable'
  if (!validChannel(distChannel)) throw new Error('distribution.channel 仅支持 stable|nightly|develop')
  if (feedProjectKey !== '' && !FEED_KEY_RE.test(feedProjectKey)) {
    throw new Error('distribution.feedProjectKey 格式非法（仅允许字母数字_-,禁止路径分隔符）')
  }
  if (distMode === 'public-feed' && feedProjectKey === '') {
    throw new Error('distribution.mode=public-feed 时 distribution.feedProjectKey 必填')
  }
  let feedOrigin = feedOriginRaw
  if (feedOriginRaw.trim() !== '') {
    feedOrigin = normalizePureOrigin('distribution.feedOrigin', feedOriginRaw)
  }
  if (forceVersion !== undefined && forceVersion.trim() !== '') {
    if (!FORCE_VERSION_RE.test(forceVersion)) throw new Error('distribution.policy.forceVersion 格式非法')
  }
  if (runeLength(policyTitle) > 200) throw new Error('distribution.policy.title 过长(>200)')
  if (runeLength(policyDetail) > 1000) throw new Error('distribution.policy.detail 过长(>1000)')

  const policy = {}
  if (forceVersion !== undefined) policy.forceVersion = forceVersion
  if (policyTitle !== '') policy.title = policyTitle
  if (policyDetail !== '') policy.detail = policyDetail

  const distribution = { mode: distMode, channel: distChannel }
  if (feedProjectKey !== '') distribution.feedProjectKey = feedProjectKey
  if (feedOrigin !== '') distribution.feedOrigin = feedOrigin
  distribution.policy = policy

  // ---- mobile (optional desktop mobile-plugin relay bootstrap) ----
  let mobile
  if (input.mobile !== undefined && input.mobile !== null) {
    const mobileIn = objField(input.mobile, 'ProjectConfig.mobile')
    const relayUrlRaw = strField(mobileIn.relayUrl, 'MobileConfig.relayUrl')
    const registerSecret = strField(mobileIn.registerSecret, 'MobileConfig.registerSecret')
    const enabledIn = optBool(mobileIn.enabled, 'MobileConfig.enabled')
    const relayUrl = normalizeMobileRelayUrl(relayUrlRaw, origin)
    if (registerSecret !== '' && !/^[\x21-\x7e]{16,512}$/u.test(registerSecret)) {
      throw new Error('mobile.registerSecret 格式非法（16-512 位可见 ASCII 字符）')
    }
    mobile = { relayUrl }
    if (registerSecret !== '') mobile.registerSecret = registerSecret
    mobile.enabled = boolValue(enabledIn, false)
  }

  // ---- plugins ----
  const pluginsIn = objField(input.plugins, 'ProjectConfig.plugins')
  let pluginsMode = strField(pluginsIn.mode, 'PluginsConfig.mode')
  let marketBundle = strField(pluginsIn.marketBundle, 'PluginsConfig.marketBundle')
  let officialCatalog = strField(pluginsIn.officialCatalog, 'PluginsConfig.officialCatalog')
  if (pluginsMode === '') pluginsMode = 'builtin'
  if (pluginsMode !== 'builtin') throw new Error('plugins.mode 本期固定为 builtin')
  if (marketBundle === '') marketBundle = 'disabled'
  if (marketBundle !== 'disabled') throw new Error('plugins.marketBundle 本期固定为 disabled')
  if (officialCatalog === '') officialCatalog = 'keep'
  if (officialCatalog !== 'keep') throw new Error('plugins.officialCatalog 本期固定为 keep')
  const plugins = { mode: pluginsMode, marketBundle, officialCatalog }

  // ---- packaging ----
  const packagingIn = objField(input.packaging, 'ProjectConfig.packaging')
  let packagingMode = strField(packagingIn.mode, 'PackagingConfig.mode')
  if (packagingMode === '') packagingMode = 'shared-base'
  if (packagingMode !== 'shared-base' && packagingMode !== 'branded-repack') {
    throw new Error('packaging.mode 仅支持 shared-base|branded-repack')
  }
  const packaging = { mode: packagingMode }

  // ---- build ----
  const buildIn = objField(input.build, 'ProjectConfig.build')
  let pipeline = strField(buildIn.pipeline, 'BuildConfig.pipeline')
  const dshVersion = strField(buildIn.dshVersion, 'BuildConfig.dshVersion')
  const customVersion = strField(buildIn.customVersion, 'BuildConfig.customVersion')
  let buildChannel = strField(buildIn.channel, 'BuildConfig.channel')
  const targetsIn = strArray(buildIn.targets, 'BuildConfig.targets')
  const unsignedIn = optBool(buildIn.unsigned, 'BuildConfig.unsigned')
  const signingRaw = buildIn.signing

  if (pipeline === '') pipeline = 'github-actions'
  if (pipeline !== 'github-actions') throw new Error('build.pipeline 仅支持 github-actions')
  if (dshVersion === '' || !DSH_VERSION_RE.test(dshVersion)) throw new Error('build.dshVersion 必填且格式非法')
  if (customVersion === '' || !CUSTOM_VERSION_RE.test(customVersion)) throw new Error('build.customVersion 必填且格式非法')
  if (buildChannel === '') buildChannel = distChannel
  if (!validChannel(buildChannel)) throw new Error('build.channel 仅支持 stable|nightly|develop')
  let targets = targetsIn
  if (!targets || targets.length === 0) targets = ['win-x64']
  const seenTarget = new Set()
  for (const t of targets) {
    if (!TARGETS.has(t)) throw new Error(`build.targets 含不支持的目标平台: ${t}`)
    if (seenTarget.has(t)) throw new Error(`build.targets 目标平台重复: ${t}`)
    seenTarget.add(t)
  }
  const unsigned = boolValue(unsignedIn, true)

  const build = {
    pipeline,
    dshVersion,
    customVersion,
    channel: buildChannel,
    targets: [...targets],
    unsigned,
  }
  if (signingRaw !== undefined && signingRaw !== null) build.signing = signingRaw

  const normalized = {
    schemaVersion: 1,
    brand,
    runtime,
    distribution,
  }
  if (mobile !== undefined) normalized.mobile = mobile
  return {
    ...normalized,
    plugins,
    packaging,
    build,
  }
}

/** Parse raw JSON text, normalize, and return { cfg, prettyJson, configHash }. */
export function parseNormalizeConfig(raw) {
  const trimmed = typeof raw === 'string' ? raw.trim() : ''
  if (trimmed === '') throw new Error('项目配置不能为空')
  let parsed
  try {
    parsed = JSON.parse(trimmed)
  } catch (err) {
    throw new Error(`配置 JSON 解析失败: ${err.message}`)
  }
  try {
    const cfg = normalizeAndValidate(parsed)
    const configHash = sha256Hex(goCompactJson(cfg))
    const prettyJson = goPrettyJson(cfg)
    return { cfg, prettyJson, configHash }
  } catch (err) {
    if (err instanceof ConfigParseError) throw err
    throw err
  }
}
