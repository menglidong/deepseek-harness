/** Signed tenant profile loading, verification, and runtime update selection. */

import { createHash, createPublicKey, verify, type KeyObject } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { satisfies, valid, validRange } from 'semver'
import type { DesktopUpdateChannel } from './update-channel.ts'

const REQUIRED_FILES = ['tenant-profile.json', 'tenant.cordis.patch.yml'] as const
const MODULES_FILENAME = 'tenant.modules.json'
const BUNDLE_PACKAGE_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/u
const HOST_ROW_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u
const TENANT_PROFILE_DIR_NAME = 'gaia-dsh'
const TENANT_PROFILE_DIR_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u
const TENANT_PROFILE_FILENAME = 'tenant-profile.json'
const KEY_ID_RE = /^[A-Za-z0-9._-]{1,64}$/u
const PROJECT_KEY_RE = /^[a-z0-9][a-z0-9_-]{0,127}$/u
const PROTOCOL_SCHEME_RE = /^[a-z][a-z0-9+.-]*$/u
const FILE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/u
const SHA256_RE = /^[a-f0-9]{64}$/u
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')
const OBSOLETE_BUNDLED_PROFILE_SHA256: readonly string[] = [
  'dc920546227bc0809b2451bac810914036bf22923c734c5642f208ca4b9a63e9',
  'a300551b929f06d5bcc1badebb183e12ad23f4afb9bc2e4e4dbd528a73795a7e',
  '6d4523cdb654153d52b57f9a7b14b37f8677297f604c3f1cf56b71b755f4cc74',
  '3bc077eb969698a6eb574b7ce65da015b690bec46be26f98eb760071cd014465',
]

/** Validated declarative fields the Desktop base consumes at runtime. */
export interface DesktopTenantProfileManifest {
  readonly schemaVersion: 1
  readonly projectKey: string
  readonly tenantId: string
  readonly projectNo: string
  readonly configVersion: number
  readonly configHash: string
  readonly baseCompatRange: string
  readonly brand: {
    readonly productName: string
    readonly companyName: string
    readonly appId?: string
    readonly copyright?: string
    readonly feedbackEnabled?: boolean
    readonly protocol?: {
      readonly name?: string
      readonly scheme?: string
    }
    readonly dataDirs?: {
      readonly dshHomeDirName?: string
      readonly agentsHomeDirName?: string
    }
    readonly links?: {
      readonly website?: string
      readonly docs?: string
      readonly feedback?: string
      readonly workbench?: string
    }
  }
  readonly runtime: {
    readonly origin: string
    readonly baseURL: string
    readonly apiKeyRoute: boolean
    readonly apiKeyModels: readonly string[]
    readonly customProvider: boolean
    readonly telemetry: { readonly disabled: boolean; readonly endpoint?: string }
    readonly webTools: 'disabled' | 'gateway'
  }
  readonly distribution: {
    readonly mode: 'offline' | 'public-feed' | 'self-hosted'
    readonly channel: DesktopUpdateChannel
    readonly feedProjectKey?: string
    readonly feedOrigin?: string
  }
  readonly mobile?: {
    readonly relayUrl: string
    readonly registerSecret?: string
    readonly enabled: boolean
  }
  readonly files: readonly string[]
}

/** Runtime update policy derived from the verified tenant profile. */
export interface DesktopTenantUpdate {
  readonly enabled: boolean
  readonly feedUrl?: string
  readonly channel: DesktopUpdateChannel
  readonly policyOrigin?: string
  readonly projectKey?: string
}

/** Verified runtime tenant profile and the materialized overlay path for the Host. */
export interface LoadedDesktopTenantProfile {
  readonly manifest: DesktopTenantProfileManifest
  readonly overlayPath: string
  readonly profilePath: string
  /** Verified module selection, when the bundle carried tenant.modules.json. */
  readonly modules?: TenantModulesManifest
  /** Materialized tenant.modules.json path for the Host, when present. */
  readonly modulesPath?: string
  readonly update: DesktopTenantUpdate
}

/** Verified contents of a signed tenant profile bundle. */
export interface VerifiedTenantProfileBundle {
  readonly manifest: DesktopTenantProfileManifest
  readonly overlayYaml: string
  readonly modulesManifest?: TenantModulesManifest
  readonly modulesText?: string
  readonly sha256: string
  readonly signature: string
}

/** Signed module selection carried as the optional third bundle payload file. */
export interface TenantModulesManifest {
  readonly schemaVersion: 1
  /** Optional bundles enabled by the tenant (installation-shipped, resolved offline). */
  readonly enabledBundles: readonly string[]
  /** Desktop host plugin row ids disabled by the tenant overlay (audit copy). */
  readonly disabledHostRows: readonly string[]
  /** Selection state of host plugins and optional bundles. */
  readonly modules: readonly { readonly id: string; readonly enabled: boolean }[]
}

/** Inputs used to locate and verify the installed tenant profile. */
export interface LoadDesktopTenantProfileOptions {
  readonly env: NodeJS.ProcessEnv
  readonly resourcesPath: string
  readonly userDataPath: string
  readonly appVersion: string
  readonly packaged: boolean
  readonly platform?: NodeJS.Platform
  readonly arch?: string
  /** Brand-specific bootstrap directory under appData; defaults to the GAIA "gaia-dsh" directory. */
  readonly profileDirName?: string
  /** Overrides the shipped obsolete bundled hashes replaced during upgrade. */
  readonly obsoleteBundledProfileHashes?: readonly string[]
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`desktop tenant: ${label} must be an object`)
  }
  return value as Record<string, unknown>
}

function onlyKeys(value: Record<string, unknown>, allowed: readonly string[], label: string): void {
  const known = new Set(allowed)
  for (const key of Object.keys(value)) {
    if (!known.has(key)) throw new Error(`desktop tenant: unsupported ${label} field ${JSON.stringify(key)}`)
  }
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`desktop tenant: ${label} must be a non-empty string`)
  }
  return value
}

function optionalString(value: unknown, label: string): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string') throw new Error(`desktop tenant: ${label} must be a string`)
  return value
}

function requiredBoolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`desktop tenant: ${label} must be a boolean`)
  return value
}

function parseWebOrigin(raw: unknown, label: string): string {
  const value = requiredString(raw, label)
  let parsed: URL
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

function validateOptionalHttpUrl(value: unknown, label: string): string | undefined {
  if (value === undefined || value === '') return undefined
  const text = requiredString(value, label)
  let parsed: URL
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

function parseProtocol(value: unknown): DesktopTenantProfileManifest['brand']['protocol'] {
  if (value === undefined) return undefined
  const protocol = record(value, 'brand.protocol')
  onlyKeys(protocol, ['name', 'scheme'], 'brand.protocol')
  const name = optionalString(protocol.name, 'brand.protocol.name')?.trim()
  const scheme = optionalString(protocol.scheme, 'brand.protocol.scheme')?.trim()
  if (name !== undefined && /[\u0000-\u001f\u007f]/u.test(name)) {
    throw new Error('desktop tenant: brand.protocol.name must be a single line')
  }
  if (scheme !== undefined && scheme !== '' && !PROTOCOL_SCHEME_RE.test(scheme)) {
    throw new Error('desktop tenant: brand.protocol.scheme must be a lowercase URI scheme')
  }
  const parsed = {
    ...(name === undefined || name === '' ? {} : { name }),
    ...(scheme === undefined || scheme === '' ? {} : { scheme }),
  }
  return Object.keys(parsed).length === 0 ? undefined : parsed
}

function parseBrand(value: unknown): DesktopTenantProfileManifest['brand'] {
  const brand = record(value, 'brand')
  onlyKeys(brand, ['productName', 'companyName', 'appId', 'copyright', 'feedbackEnabled', 'protocol', 'dataDirs', 'links'], 'brand')
  const productName = requiredString(brand.productName, 'brand.productName')
  const companyName = requiredString(brand.companyName, 'brand.companyName')
  const appId = optionalString(brand.appId, 'brand.appId')
  const copyright = optionalString(brand.copyright, 'brand.copyright')
  if (brand.feedbackEnabled !== undefined && typeof brand.feedbackEnabled !== 'boolean') {
    throw new Error('desktop tenant: brand.feedbackEnabled must be a boolean')
  }
  const feedbackEnabled = brand.feedbackEnabled
  const protocol = parseProtocol(brand.protocol)
  let links: DesktopTenantProfileManifest['brand']['links']
  if (brand.links !== undefined) {
    const rawLinks = record(brand.links, 'brand.links')
    onlyKeys(rawLinks, ['website', 'docs', 'feedback', 'workbench'], 'brand.links')
    const website = validateOptionalHttpUrl(rawLinks.website, 'brand.links.website')
    const docs = validateOptionalHttpUrl(rawLinks.docs, 'brand.links.docs')
    const feedback = validateOptionalHttpUrl(rawLinks.feedback, 'brand.links.feedback')
    if (feedback !== undefined && new URL(feedback).protocol !== 'https:') {
      throw new Error('desktop tenant: brand.links.feedback must use https')
    }
    const workbench = validateOptionalHttpUrl(rawLinks.workbench, 'brand.links.workbench')
    if (workbench !== undefined && new URL(workbench).protocol !== 'https:') {
      throw new Error('desktop tenant: brand.links.workbench must use https')
    }
    const parsedLinks = {
      ...(website === undefined ? {} : { website }),
      ...(docs === undefined ? {} : { docs }),
      ...(feedback === undefined ? {} : { feedback }),
      ...(workbench === undefined ? {} : { workbench }),
    }
    if (Object.keys(parsedLinks).length > 0) links = parsedLinks
  }
  let dataDirs: { readonly dshHomeDirName?: string; readonly agentsHomeDirName?: string } | undefined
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
    if (home !== '' || agents !== '') {
      dataDirs = {
        ...(home === '' ? {} : { dshHomeDirName: home }),
        ...(agents === '' ? {} : { agentsHomeDirName: agents }),
      }
    }
  }
  return {
    productName,
    companyName,
    ...(appId === undefined ? {} : { appId }),
    ...(copyright === undefined ? {} : { copyright }),
    ...(feedbackEnabled === undefined ? {} : { feedbackEnabled }),
    ...(protocol === undefined ? {} : { protocol }),
    ...(dataDirs === undefined ? {} : { dataDirs }),
    ...(links === undefined ? {} : { links }),
  }
}

function parseRuntime(value: unknown): DesktopTenantProfileManifest['runtime'] {
  const runtime = record(value, 'runtime')
  onlyKeys(runtime, ['origin', 'baseURL', 'apiKeyRoute', 'apiKeyModels', 'customProvider', 'telemetry', 'webTools'], 'runtime')
  const origin = parseWebOrigin(runtime.origin, 'runtime.origin')
  const baseURLText = requiredString(runtime.baseURL, 'runtime.baseURL')
  let baseURL: URL
  try {
    baseURL = new URL(baseURLText)
  } catch {
    throw new Error('desktop tenant: runtime.baseURL must be an absolute URL')
  }
  if (baseURL.origin !== origin || baseURL.pathname !== '/anthropic' || baseURL.search !== '' || baseURL.hash !== ''
    || baseURL.username !== '' || baseURL.password !== '') {
    throw new Error('desktop tenant: runtime.baseURL must be an HTTP(S) /anthropic URL on the runtime origin')
  }
  const apiKeyRoute = requiredBoolean(runtime.apiKeyRoute, 'runtime.apiKeyRoute')
  const customProvider = requiredBoolean(runtime.customProvider, 'runtime.customProvider')
  if (!Array.isArray(runtime.apiKeyModels) || runtime.apiKeyModels.some(item => typeof item !== 'string' || item.trim() === '')) {
    throw new Error('desktop tenant: runtime.apiKeyModels must be an array of non-empty strings')
  }
  const apiKeyModels = runtime.apiKeyModels as string[]
  const telemetry = record(runtime.telemetry, 'runtime.telemetry')
  onlyKeys(telemetry, ['disabled', 'endpoint'], 'runtime.telemetry')
  const telemetryDisabled = requiredBoolean(telemetry.disabled, 'runtime.telemetry.disabled')
  const telemetryEndpoint = validateOptionalHttpUrl(telemetry.endpoint, 'runtime.telemetry.endpoint')
  if (runtime.webTools !== 'disabled' && runtime.webTools !== 'gateway') {
    throw new Error('desktop tenant: runtime.webTools must be disabled or gateway')
  }
  return {
    origin,
    baseURL: `${baseURL.origin}/anthropic`,
    apiKeyRoute,
    apiKeyModels,
    customProvider,
    telemetry: {
      disabled: telemetryDisabled,
      ...(telemetryEndpoint === undefined ? {} : { endpoint: telemetryEndpoint }),
    },
    webTools: runtime.webTools,
  }
}

function parseDistribution(value: unknown): DesktopTenantProfileManifest['distribution'] {
  const distribution = record(value, 'distribution')
  onlyKeys(distribution, ['mode', 'channel', 'feedProjectKey', 'feedOrigin', 'policy'], 'distribution')
  const mode = distribution.mode
  if (mode !== 'offline' && mode !== 'public-feed' && mode !== 'self-hosted') {
    throw new Error('desktop tenant: distribution.mode must be offline, public-feed, or self-hosted')
  }
  const channel = distribution.channel
  if (channel !== 'stable' && channel !== 'nightly' && channel !== 'develop') {
    throw new Error('desktop tenant: distribution.channel must be stable, nightly, or develop')
  }
  const feedProjectKey = optionalString(distribution.feedProjectKey, 'distribution.feedProjectKey')
  if (feedProjectKey !== undefined && feedProjectKey !== '' && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u.test(feedProjectKey)) {
    throw new Error('desktop tenant: distribution.feedProjectKey is invalid')
  }
  let feedOrigin: string | undefined
  if (distribution.feedOrigin !== undefined && distribution.feedOrigin !== '') {
    feedOrigin = parseWebOrigin(distribution.feedOrigin, 'distribution.feedOrigin')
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
  return {
    mode,
    channel,
    ...(feedProjectKey === undefined || feedProjectKey === '' ? {} : { feedProjectKey }),
    ...(feedOrigin === undefined ? {} : { feedOrigin }),
  }
}

function parseMobile(value: unknown): DesktopTenantProfileManifest['mobile'] {
  if (value === undefined) return undefined
  const mobile = record(value, 'mobile')
  onlyKeys(mobile, ['relayUrl', 'registerSecret', 'enabled'], 'mobile')
  const relayUrlText = requiredString(mobile.relayUrl, 'mobile.relayUrl')
  let parsed: URL
  try {
    parsed = new URL(relayUrlText)
  } catch {
    throw new Error('desktop tenant: mobile.relayUrl must be an absolute URL')
  }
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username !== '' || parsed.password !== ''
    || parsed.pathname.replace(/\/$/u, '') !== '/relay' || parsed.search !== '' || parsed.hash !== '') {
    throw new Error('desktop tenant: mobile.relayUrl must be an HTTP(S) /relay URL without credentials, query, or fragment')
  }
  const registerSecret = optionalString(mobile.registerSecret, 'mobile.registerSecret')
  if (registerSecret !== undefined && registerSecret !== '' && !/^[\x21-\x7e]{16,512}$/u.test(registerSecret)) {
    throw new Error('desktop tenant: mobile.registerSecret must be 16-512 visible ASCII characters')
  }
  const enabled = mobile.enabled === undefined ? false : requiredBoolean(mobile.enabled, 'mobile.enabled')
  return {
    relayUrl: `${parsed.origin}/relay`,
    ...(registerSecret === undefined || registerSecret === '' ? {} : { registerSecret }),
    enabled,
  }
}

function parsePlugins(value: unknown): void {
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

function parseFiles(value: unknown): readonly string[] {
  if (!Array.isArray(value) || value.length === 0) throw new Error('desktop tenant: files must be a non-empty array')
  const files: string[] = []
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

function parseBundleNameList(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) throw new Error(`desktop tenant: ${label} must be an array`)
  const names: string[] = []
  for (const item of value) {
    if (typeof item !== 'string' || !BUNDLE_PACKAGE_RE.test(item)) {
      throw new Error(`desktop tenant: ${label} contains an invalid bundle name`)
    }
    if (names.includes(item)) throw new Error(`desktop tenant: ${label} contains duplicate ${JSON.stringify(item)}`)
    names.push(item)
  }
  return names
}

/**
 * Validate the optional signed module selection (`tenant.modules.json`).
 * @param value - Parsed tenant.modules.json value.
 * @returns Validated module selection.
 */
export function parseTenantModulesManifest(value: unknown): TenantModulesManifest {
  const root = record(value, MODULES_FILENAME)
  onlyKeys(root, ['schemaVersion', 'enabledBundles', 'disabledHostRows', 'modules'], MODULES_FILENAME)
  if (root.schemaVersion !== 1) throw new Error(`desktop tenant: ${MODULES_FILENAME} schemaVersion must be 1`)
  const enabledBundles = parseBundleNameList(root.enabledBundles, `${MODULES_FILENAME} enabledBundles`)
  if (!Array.isArray(root.disabledHostRows)) {
    throw new Error(`desktop tenant: ${MODULES_FILENAME} disabledHostRows must be an array`)
  }
  const disabledHostRows: string[] = []
  for (const item of root.disabledHostRows) {
    if (typeof item !== 'string' || !HOST_ROW_ID_RE.test(item)) {
      throw new Error(`desktop tenant: ${MODULES_FILENAME} disabledHostRows contains an invalid row id`)
    }
    disabledHostRows.push(item)
  }
  if (!Array.isArray(root.modules)) throw new Error(`desktop tenant: ${MODULES_FILENAME} modules must be an array`)
  const modules: { id: string; enabled: boolean }[] = []
  for (const item of root.modules) {
    const entry = record(item, `${MODULES_FILENAME} module entry`)
    onlyKeys(entry, ['id', 'enabled'], `${MODULES_FILENAME} module entry`)
    if (typeof entry.id !== 'string' || entry.id.trim() === '') {
      throw new Error(`desktop tenant: ${MODULES_FILENAME} module id must be a non-empty string`)
    }
    if (typeof entry.enabled !== 'boolean') {
      throw new Error(`desktop tenant: ${MODULES_FILENAME} module enabled must be a boolean`)
    }
    modules.push({ id: entry.id, enabled: entry.enabled })
  }
  return { schemaVersion: 1, enabledBundles, disabledHostRows, modules }
}

/**
 * Validate the declarative manifest and base-version compatibility.
 * @param value - Parsed `tenant-profile.json` manifest.
 * @param appVersion - Installed base application version.
 * @returns Validated manifest fields consumed by the Desktop shell.
 */
export function parseTenantProfileManifest(value: unknown, appVersion: string): DesktopTenantProfileManifest {
  const root = record(value, 'tenant-profile.json')
  onlyKeys(root, ['schemaVersion', 'projectKey', 'tenantId', 'projectNo', 'configVersion', 'configHash', 'baseCompatRange', 'brand', 'runtime', 'distribution', 'mobile', 'plugins', 'files'], 'tenant-profile.json')
  if (root.schemaVersion !== 1) throw new Error('desktop tenant: schemaVersion must be 1')
  const projectKey = requiredString(root.projectKey, 'projectKey')
  if (!PROJECT_KEY_RE.test(projectKey)) throw new Error('desktop tenant: projectKey is invalid')
  const tenantId = requiredString(root.tenantId, 'tenantId')
  const projectNo = requiredString(root.projectNo, 'projectNo')
  if (typeof root.configVersion !== 'number' || !Number.isSafeInteger(root.configVersion) || root.configVersion < 0) {
    throw new Error('desktop tenant: configVersion must be a non-negative integer')
  }
  const configHash = requiredString(root.configHash, 'configHash').toLowerCase()
  if (!SHA256_RE.test(configHash)) throw new Error('desktop tenant: configHash must be a sha256 hex digest')
  const baseCompatRange = requiredString(root.baseCompatRange, 'baseCompatRange')
  if (validRange(baseCompatRange) === null) throw new Error('desktop tenant: baseCompatRange is not a valid semver range')
  if (valid(appVersion) === null) throw new Error(`desktop tenant: installed version ${appVersion} is not semver`)
  if (!satisfies(appVersion, baseCompatRange, { includePrerelease: true })) {
    throw new Error(`desktop tenant: tenant profile requires base version ${baseCompatRange}, installed ${appVersion}`)
  }
  const brand = parseBrand(root.brand)
  const runtime = parseRuntime(root.runtime)
  const distribution = parseDistribution(root.distribution)
  const mobile = parseMobile(root.mobile)
  parsePlugins(root.plugins)
  const files = parseFiles(root.files)
  return {
    schemaVersion: 1,
    projectKey,
    tenantId,
    projectNo,
    configVersion: root.configVersion,
    configHash,
    baseCompatRange,
    brand,
    runtime,
    distribution,
    ...(mobile === undefined ? {} : { mobile }),
    files,
  }
}

function parseEd25519PublicKey(raw: string): KeyObject {
  const value = raw.trim()
  let key: KeyObject
  try {
    if (value.includes('-----BEGIN PUBLIC KEY-----')) {
      key = createPublicKey(value)
    } else {
      const decoded = Buffer.from(value, 'base64')
      if (decoded.length !== 32) throw new Error('raw Ed25519 public key must be 32 bytes')
      key = createPublicKey({
        key: Buffer.concat([ED25519_SPKI_PREFIX, decoded]),
        format: 'der',
        type: 'spki',
      })
    }
  } catch (error) {
    throw new Error(`desktop tenant: invalid Ed25519 public key: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('desktop tenant: public key must be Ed25519')
  return key
}

/**
 * Parse the build-time trusted Ed25519 public key map.
 * @param raw - JSON object mapping key ids to base64 raw keys or PEM public keys.
 * @returns Trusted public keys indexed by key id.
 */
export function parseTenantPublicKeys(raw: string): ReadonlyMap<string, KeyObject> {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('desktop tenant: public keys configuration is not valid JSON')
  }
  const keysObject = record(parsed, 'public keys configuration')
  const entries = Object.entries(keysObject)
  if (entries.length === 0) throw new Error('desktop tenant: public keys configuration is empty')
  const keys = new Map<string, KeyObject>()
  for (const [keyId, value] of entries) {
    if (!KEY_ID_RE.test(keyId)) throw new Error(`desktop tenant: invalid public key id ${JSON.stringify(keyId)}`)
    if (typeof value !== 'string' || value.trim() === '') {
      throw new Error(`desktop tenant: public key ${keyId} must be a non-empty string`)
    }
    keys.set(keyId, parseEd25519PublicKey(value))
  }
  return keys
}

function parseSignatureEnvelope(raw: string): { readonly keyId: string; readonly bytes: Buffer } {
  const parts = raw.split(':')
  if (parts.length !== 3 || parts[0] !== 'ed25519' || parts[1] === undefined || !KEY_ID_RE.test(parts[1])) {
    throw new Error('desktop tenant: signature must use ed25519:<keyId>:<base64>')
  }
  const encoded = parts[2] ?? ''
  const bytes = Buffer.from(encoded, 'base64')
  if (bytes.length !== 64 || bytes.toString('base64') !== encoded) {
    throw new Error('desktop tenant: Ed25519 signature must be 64 base64-encoded bytes')
  }
  return { keyId: parts[1], bytes }
}

/**
 * Verify a signed runtime bundle and parse its manifest and overlay.
 * @param raw - Bundle JSON containing `payloadJson`, digest, and Ed25519 signature.
 * @param keys - Trusted public keys indexed by key id.
 * @param appVersion - Installed base application version.
 * @returns Verified manifest and overlay content.
 */
export function verifyTenantProfileBundle(
  raw: string,
  keys: ReadonlyMap<string, KeyObject>,
  appVersion: string,
): VerifiedTenantProfileBundle {
  let parsed: unknown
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
  const digestHex = createHash('sha256').update(root.payloadJson, 'utf8').digest('hex')
  if (digestHex !== sha256) throw new Error('desktop tenant: bundle payload digest does not match sha256')
  const parsedSignature = parseSignatureEnvelope(signature)
  const publicKey = keys.get(parsedSignature.keyId)
  if (publicKey === undefined) throw new Error(`desktop tenant: no trusted public key for ${parsedSignature.keyId}`)
  if (!verify(null, Buffer.from(sha256, 'hex'), publicKey, parsedSignature.bytes)) {
    throw new Error('desktop tenant: tenant profile signature verification failed')
  }
  let payload: unknown
  try {
    payload = JSON.parse(root.payloadJson)
  } catch {
    throw new Error('desktop tenant: bundle payloadJson does not contain valid JSON')
  }
  const payloadRecord = record(payload, 'bundle payload')
  const files = new Map<string, string>()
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
  let manifestValue: unknown
  try {
    manifestValue = JSON.parse(manifestText)
  } catch {
    throw new Error('desktop tenant: tenant-profile.json inside bundle is not valid JSON')
  }
  const manifest = parseTenantProfileManifest(manifestValue, appVersion)
  const declared = new Set(manifest.files)
  if (declared.size !== files.size || [...files.keys()].some(name => !declared.has(name))) {
    throw new Error('desktop tenant: manifest files do not match bundle payload files')
  }
  let modulesManifest: TenantModulesManifest | undefined
  const modulesText = files.get(MODULES_FILENAME)
  if (modulesText !== undefined) {
    let modulesValue: unknown
    try {
      modulesValue = JSON.parse(modulesText)
    } catch {
      throw new Error(`desktop tenant: ${MODULES_FILENAME} inside bundle is not valid JSON`)
    }
    modulesManifest = parseTenantModulesManifest(modulesValue)
  }
  return {
    manifest,
    overlayYaml,
    ...(modulesManifest === undefined ? {} : { modulesManifest }),
    ...(modulesText === undefined ? {} : { modulesText }),
    sha256,
    signature,
  }
}

/**
 * Resolve the Desktop target identifier used in update feed paths.
 * @param platform - Node platform identifier.
 * @param arch - Node architecture identifier.
 * @returns Desktop target name such as `win-x64`.
 */
export function resolveTenantUpdateTarget(platform: NodeJS.Platform, arch: string): string {
  const os = platform === 'darwin' ? 'mac' : platform === 'win32' ? 'win' : platform
  const target = `${os}-${arch}`
  if (target !== 'win-x64' && target !== 'mac-x64' && target !== 'mac-arm64' && target !== 'linux-x64') {
    throw new Error(`desktop tenant: unsupported target ${target}`)
  }
  return target
}

/**
 * Derive updater feed and mandatory policy endpoints from the verified manifest.
 * @param manifest - Verified tenant manifest.
 * @param platform - Node platform identifier.
 * @param arch - Node architecture identifier.
 * @returns Update policy for the Desktop shell.
 */
export function resolveTenantUpdate(
  manifest: DesktopTenantProfileManifest,
  platform: NodeJS.Platform,
  arch: string,
): DesktopTenantUpdate {
  const distribution = manifest.distribution
  if (distribution.mode === 'offline') return { enabled: false, channel: distribution.channel }
  const target = resolveTenantUpdateTarget(platform, arch)
  const feedOrigin = distribution.feedOrigin ?? manifest.runtime.origin
  const feedProjectKey = distribution.feedProjectKey
  const feedPath = feedProjectKey === undefined
    ? target
    : `${feedProjectKey}/${target}`
  return {
    enabled: true,
    feedUrl: `${feedOrigin}/dsh-desk/feeds/${feedPath}/`,
    channel: distribution.channel,
    policyOrigin: manifest.runtime.origin,
    ...(feedProjectKey === undefined ? {} : { projectKey: feedProjectKey }),
  }
}

function userTenantProfilePath(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
  directoryName: string = TENANT_PROFILE_DIR_NAME,
): string {
  const home = env.HOME ?? env.USERPROFILE ?? homedir()
  if (platform === 'win32') {
    const appData = env.APPDATA ?? join(home, 'AppData', 'Roaming')
    return join(appData, directoryName, TENANT_PROFILE_FILENAME)
  }
  if (platform === 'darwin') {
    return join(home, 'Library', 'Application Support', directoryName, TENANT_PROFILE_FILENAME)
  }
  const configHome = env.XDG_CONFIG_HOME ?? join(home, '.config')
  return join(configHome, directoryName, TENANT_PROFILE_FILENAME)
}

/**
 * Validate the bootstrap profile directory name. Branded builds inject a customer-specific
 * directory so an installed GAIA profile cannot shadow the embedded bundle.
 * @param value - Packaged directory name, or undefined for the GAIA default.
 * @returns Safe single-segment directory name.
 */
export function resolveTenantProfileDirectoryName(value: string | undefined): string {
  const name = value?.trim() ?? ''
  if (name === '') return TENANT_PROFILE_DIR_NAME
  if (!TENANT_PROFILE_DIR_RE.test(name)) {
    throw new Error(`desktop tenant: profile directory name is invalid: ${JSON.stringify(name)}`)
  }
  return name
}

/**
 * Stable profile locations outside the installation directory, per platform.
 * @param env - Process environment for platform data directories.
 * @param platform - Node platform identifier.
 * @param directoryName - Bootstrap directory name (branded builds isolate this from GAIA).
 * @returns Candidate bundle paths in lookup order.
 */
export function defaultTenantProfilePaths(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  directoryName: string = TENANT_PROFILE_DIR_NAME,
): string[] {
  const dir = resolveTenantProfileDirectoryName(directoryName)
  if (platform === 'win32') {
    const programData = env.ProgramData ?? env.PROGRAMDATA ?? 'C:\\ProgramData'
    return [
      join(programData, dir, TENANT_PROFILE_FILENAME),
      userTenantProfilePath(env, platform, dir),
    ]
  }
  if (platform === 'darwin') {
    return [
      `/Library/Application Support/${dir}/${TENANT_PROFILE_FILENAME}`,
      userTenantProfilePath(env, platform, dir),
    ]
  }
  return [
    `/etc/${dir}/${TENANT_PROFILE_FILENAME}`,
    userTenantProfilePath(env, platform, dir),
  ]
}

function resolvePublicKeysRaw(options: LoadDesktopTenantProfileOptions): string | undefined {
  if (!options.packaged) {
    const fromEnv = options.env.DSH_TENANT_PUBLIC_KEYS?.trim()
    if (fromEnv !== undefined && fromEnv !== '') return fromEnv
  }
  const resource = join(options.resourcesPath, 'tenant-public-keys.json')
  if (!existsSync(resource)) return undefined
  return readFileSync(resource, 'utf8')
}

interface LocatedTenantProfile {
  readonly path: string
  readonly bundled: boolean
}

function writeProfileFile(targetPath: string, bundleText: string): void {
  mkdirSync(dirname(targetPath), { recursive: true })
  const temporary = `${targetPath}.${String(process.pid)}.tmp`
  writeFileSync(temporary, bundleText, { encoding: 'utf8', mode: 0o600 })
  try {
    renameSync(temporary, targetPath)
  } catch (error) {
    rmSync(temporary, { force: true })
    if (!existsSync(targetPath)) throw error
  }
}

function seedBundledProfile(targetPath: string, bundleText: string): void {
  if (existsSync(targetPath)) return
  writeProfileFile(targetPath, bundleText)
}

function sameProfilePath(left: string, right: string): boolean {
  const normalizedLeft = resolve(left)
  const normalizedRight = resolve(right)
  return process.platform === 'win32'
    ? normalizedLeft.toLowerCase() === normalizedRight.toLowerCase()
    : normalizedLeft === normalizedRight
}

function migrateObsoleteBundledProfile(
  options: LoadDesktopTenantProfileOptions,
  keys: ReadonlyMap<string, KeyObject>,
  located: LocatedTenantProfile,
  profileDirName: string,
): LocatedTenantProfile {
  const explicit = options.env.DSH_TENANT_PROFILE?.trim()
  if ((explicit !== undefined && explicit !== '') || located.bundled) return located
  const userPath = userTenantProfilePath(options.env, options.platform ?? process.platform, profileDirName)
  if (!sameProfilePath(located.path, userPath)) return located
  const bundledPath = join(options.resourcesPath, TENANT_PROFILE_FILENAME)
  if (!existsSync(bundledPath)) return located
  const stableText = readFileSync(located.path, 'utf8')
  const bundledText = readFileSync(bundledPath, 'utf8')
  if (bundledText === stableText) return located
  const obsolete = options.obsoleteBundledProfileHashes ?? OBSOLETE_BUNDLED_PROFILE_SHA256
  const stableHash = createHash('sha256').update(stableText, 'utf8').digest('hex')
  if (obsolete.includes(stableHash)) {
    verifyTenantProfileBundle(bundledText, keys, options.appVersion)
    writeProfileFile(located.path, bundledText)
    return located
  }
  // Branded builds own their bootstrap copy; a newer signed bundle replaces a stale seeded profile.
  if (profileDirName === TENANT_PROFILE_DIR_NAME) return located
  let stableManifest
  let bundledManifest
  try {
    stableManifest = verifyTenantProfileBundle(stableText, keys, options.appVersion).manifest
    bundledManifest = verifyTenantProfileBundle(bundledText, keys, options.appVersion).manifest
  } catch {
    return located
  }
  if (bundledManifest.projectKey === stableManifest.projectKey
    && bundledManifest.configVersion > stableManifest.configVersion) {
    writeProfileFile(located.path, bundledText)
  }
  return located
}

function locateProfileFile(options: LoadDesktopTenantProfileOptions, profileDirName: string): LocatedTenantProfile {
  const explicit = options.env.DSH_TENANT_PROFILE?.trim()
  if (explicit !== undefined && explicit !== '') {
    const resolved = resolve(explicit)
    const candidate = existsSync(resolved) && statSync(resolved).isDirectory()
      ? join(resolved, TENANT_PROFILE_FILENAME)
      : resolved
    if (!existsSync(candidate)) throw new Error(`desktop tenant: tenant profile was not found at ${candidate}`)
    return { path: candidate, bundled: false }
  }
  for (const candidate of defaultTenantProfilePaths(options.env, options.platform ?? process.platform, profileDirName)) {
    if (existsSync(candidate)) return { path: candidate, bundled: false }
  }
  const bundled = join(options.resourcesPath, TENANT_PROFILE_FILENAME)
  if (existsSync(bundled)) return { path: bundled, bundled: true }
  throw new Error('desktop tenant: a signed tenant profile is required but tenant-profile.json was not found')
}

function materializeOverlay(userDataPath: string, overlayYaml: string): string {
  const directory = join(userDataPath, 'tenant')
  mkdirSync(directory, { recursive: true })
  const target = join(directory, 'tenant.cordis.patch.yml')
  const temporary = `${target}.${String(process.pid)}.tmp`
  writeFileSync(temporary, overlayYaml, { encoding: 'utf8', mode: 0o600 })
  renameSync(temporary, target)
  return target
}

function materializeModules(userDataPath: string, modulesText: string): string {
  const directory = join(userDataPath, 'tenant')
  mkdirSync(directory, { recursive: true })
  const target = join(directory, MODULES_FILENAME)
  const temporary = `${target}.${String(process.pid)}.tmp`
  writeFileSync(temporary, modulesText, { encoding: 'utf8', mode: 0o600 })
  renameSync(temporary, target)
  return target
}

/** Host environment overrides for the tenant's feedback menu entry and custom link. */
export function tenantFeedbackEnvironment(
  profile: LoadedDesktopTenantProfile | undefined,
): Record<string, string> {
  if (profile === undefined) return {}
  const brand = profile.manifest.brand
  const feedback = brand.feedbackEnabled === false ? 'false' : 'true'
  const url = brand.links?.feedback
  return {
    DSH_TENANT_FEEDBACK_ENABLED: feedback,
    ...(url === undefined || url === '' ? {} : { DSH_TENANT_FEEDBACK_URL: url }),
  }
}

/** Host environment override for the tenant's workbench creation entry URL. */
export function tenantWorkbenchEnvironment(
  profile: LoadedDesktopTenantProfile | undefined,
): Record<string, string> {
  const url = profile?.manifest.brand.links?.workbench
  return url === undefined || url === '' ? {} : { DSH_TENANT_WORKBENCH_URL: url }
}

/** Host environment override for the tenant's product display name. */
export function tenantProductNameEnvironment(
  profile: LoadedDesktopTenantProfile | undefined,
): Record<string, string> {
  const productName = profile?.manifest.brand.productName.trim()
  return productName === undefined || productName === '' ? {} : { DSH_TENANT_PRODUCT_NAME: productName }
}

/** Host environment overrides for tenant identity used by app center authorization and SSO. */
export function tenantIdentityEnvironment(
  profile: LoadedDesktopTenantProfile | undefined,
): Record<string, string> {
  if (profile === undefined) return {}
  const tenantId = profile.manifest.tenantId.trim()
  const projectKey = profile.manifest.projectKey.trim()
  return {
    ...(tenantId === '' ? {} : { DSH_TENANT_ID: tenantId }),
    ...(projectKey === '' ? {} : { DSH_TENANT_PROJECT_KEY: projectKey }),
  }
}

/** Host environment bootstrap for the mobile plugin relay configured by the tenant profile. */
export function tenantMobileRelayEnvironment(
  profile: LoadedDesktopTenantProfile | undefined,
): Record<string, string> {
  const mobile = profile?.manifest.mobile
  if (mobile === undefined) return {}
  return {
    DSH_TENANT_MOBILE_RELAY_URL: mobile.relayUrl,
    DSH_TENANT_MOBILE_RELAY_ENABLED: mobile.enabled ? '1' : '0',
    ...(mobile.registerSecret === undefined ? {} : { DSH_TENANT_MOBILE_RELAY_SECRET: mobile.registerSecret }),
  }
}

export function applyTenantDataDirEnvironment(
  profile: LoadedDesktopTenantProfile | undefined,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const dataDirs = profile?.manifest.brand.dataDirs
  if (dataDirs === undefined) return
  const assignIfUnset = (name: 'DSH_HOME' | 'DSH_AGENTS_HOME', dirName: string | undefined): void => {
    if (dirName === undefined) return
    const existing = env[name]
    if (existing !== undefined && existing.trim() !== '') return
    env[name] = join(homedir(), dirName)
  }
  assignIfUnset('DSH_HOME', dataDirs.dshHomeDirName)
  assignIfUnset('DSH_AGENTS_HOME', dataDirs.agentsHomeDirName)
}

/**
 * Resolve the URL protocol scheme registered by the installed Desktop shell.
 * @param profile - Verified tenant profile, or undefined for the base build.
 * @returns Validated tenant scheme, or "gaia" when the profile does not override it.
 */
export function resolveDesktopProtocolScheme(profile: LoadedDesktopTenantProfile | undefined): string {
  const scheme = profile?.manifest.brand.protocol?.scheme?.trim()
  return scheme === undefined || scheme === '' ? 'gaia' : scheme
}

/**
 * Whether the verified tenant profile explicitly selects plain HTTP for its runtime origin.
 * Only signed tenant profiles can widen Desktop's default HTTPS-only transport checks.
 * @param profile - Verified tenant profile, or undefined outside the signed-tenant flow.
 * @returns true when the signed runtime origin uses HTTP.
 */
export function tenantUsesInsecureHttp(profile: LoadedDesktopTenantProfile | undefined): boolean {
  return profile !== undefined && new URL(profile.manifest.runtime.origin).protocol === 'http:'
}

/**
 * Load, verify, and materialize the installed tenant profile when the base embeds tenant keys.
 * @param options - Paths, environment, and installed version context.
 * @returns Verified tenant profile, or undefined for a legacy base without embedded tenant keys.
 */
export function loadDesktopTenantProfile(
  options: LoadDesktopTenantProfileOptions,
): LoadedDesktopTenantProfile | undefined {
  const keysRaw = resolvePublicKeysRaw(options)
  if (keysRaw === undefined) return undefined
  const keys = parseTenantPublicKeys(keysRaw)
  const profileDirName = resolveTenantProfileDirectoryName(options.profileDirName)
  const located = migrateObsoleteBundledProfile(options, keys, locateProfileFile(options, profileDirName), profileDirName)
  let profilePath = located.path
  let bundleText = readFileSync(profilePath, 'utf8')
  if (located.bundled) {
    // Validate before persisting, then leave the stable copy as the source for future launches.
    verifyTenantProfileBundle(bundleText, keys, options.appVersion)
    const stablePath = userTenantProfilePath(options.env, options.platform ?? process.platform, profileDirName)
    if (!existsSync(stablePath)) seedBundledProfile(stablePath, bundleText)
    profilePath = stablePath
    bundleText = readFileSync(profilePath, 'utf8')
  }
  const verified = verifyTenantProfileBundle(bundleText, keys, options.appVersion)
  const overlayPath = materializeOverlay(options.userDataPath, verified.overlayYaml)
  const modulesPath = verified.modulesText === undefined
    ? undefined
    : materializeModules(options.userDataPath, verified.modulesText)
  const update = resolveTenantUpdate(
    verified.manifest,
    options.platform ?? process.platform,
    options.arch ?? process.arch,
  )
  return {
    manifest: verified.manifest,
    overlayPath,
    profilePath,
    ...(verified.modulesManifest === undefined ? {} : { modules: verified.modulesManifest }),
    ...(modulesPath === undefined ? {} : { modulesPath }),
    update,
  }
}
