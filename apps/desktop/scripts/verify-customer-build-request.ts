/**
 * Verify the customer build request downloaded from Qiniu before packaging.
 *
 * Input: request.json produced by dsh-packager `cloud-build` (signed tenant bundle,
 * public keys, version/customer identifiers). Validates the request hash, Ed25519
 * signature, base compatibility, module manifest and version naming, then exports
 * derived build values to $GITHUB_ENV / $GITHUB_OUTPUT.
 *
 * Usage (run from the repo root with tsx):
 *   pnpm exec tsx apps/desktop/scripts/verify-customer-build-request.ts \
 *     --request <request.json> [--expected-sha256 <hex>] --bundle-out <bundle.json> \
 *     [--github-env <file>] [--github-output <file>] [--repo-root <dir>]
 */
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseTenantPublicKeys, verifyTenantProfileBundle } from '../src/tenant-profile.ts'
import { brandIdentityFromProfile } from './desktop-brand-identity.mjs'

const KEY_ID_RE = /^[A-Za-z0-9._-]{1,64}$/u
const REQUEST_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u
const CUSTOMER_CODE_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/u
const BUILD_VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z._+-]{0,127}$/u
const SHA256_RE = /^[a-f0-9]{64}$/u
const HOST_RE = /^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?$/u
const MAX_REQUEST_BYTES = 256 * 1024

/** Parsed customer build request manifest fields. */
export interface CustomerBuildRequest {
  readonly schemaVersion: 1
  readonly requestId: string
  readonly customerCode: string
  readonly projectKey: string
  readonly buildVersion: string
  readonly dshVersion: string
  readonly embedPackager: boolean
  readonly keyId: string
  readonly publicKeys: Readonly<Record<string, string>>
  readonly configHash: string
  readonly bundleJson: string
  readonly createdAt: string
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`customer request: ${label} must be an object`)
  }
  return value as Record<string, unknown>
}

function onlyKeys(value: Record<string, unknown>, allowed: readonly string[], label: string): void {
  const known = new Set(allowed)
  for (const key of Object.keys(value)) {
    if (!known.has(key)) throw new Error(`customer request: unsupported ${label} field ${JSON.stringify(key)}`)
  }
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`customer request: ${label} must be a non-empty string`)
  }
  return value
}

/** Validate the request manifest JSON structure (no signature check yet). */
export function parseCustomerBuildRequest(value: unknown): CustomerBuildRequest {
  const root = record(value, 'request.json')
  onlyKeys(root, [
    'schemaVersion', 'requestId', 'customerCode', 'projectKey', 'buildVersion', 'dshVersion',
    'embedPackager', 'keyId', 'publicKeys', 'configHash', 'bundleJson', 'createdAt',
  ], 'request.json')
  if (root.schemaVersion !== 1) throw new Error('customer request: schemaVersion must be 1')
  const requestId = requireString(root.requestId, 'requestId')
  if (!REQUEST_ID_RE.test(requestId)) throw new Error('customer request: requestId is invalid')
  const customerCode = requireString(root.customerCode, 'customerCode')
  if (!CUSTOMER_CODE_RE.test(customerCode)) throw new Error('customer request: customerCode is invalid')
  const projectKey = requireString(root.projectKey, 'projectKey')
  const buildVersion = requireString(root.buildVersion, 'buildVersion')
  if (!BUILD_VERSION_RE.test(buildVersion)) throw new Error('customer request: buildVersion is invalid')
  const dshVersion = requireString(root.dshVersion, 'dshVersion')
  if (typeof root.embedPackager !== 'boolean') throw new Error('customer request: embedPackager must be a boolean')
  const keyId = requireString(root.keyId, 'keyId')
  if (!KEY_ID_RE.test(keyId)) throw new Error('customer request: keyId is invalid')
  const keysRoot = record(root.publicKeys, 'publicKeys')
  const keys = Object.keys(keysRoot)
  if (keys.length === 0) throw new Error('customer request: publicKeys must not be empty')
  const publicKeys: Record<string, string> = {}
  for (const id of keys) {
    if (!KEY_ID_RE.test(id)) throw new Error(`customer request: invalid publicKeys id ${JSON.stringify(id)}`)
    publicKeys[id] = requireString(keysRoot[id], `publicKeys.${id}`)
  }
  const configHash = requireString(root.configHash, 'configHash').toLowerCase()
  if (!SHA256_RE.test(configHash)) throw new Error('customer request: configHash must be a sha256 hex digest')
  const bundleJson = requireString(root.bundleJson, 'bundleJson')
  const createdAt = requireString(root.createdAt, 'createdAt')
  return {
    schemaVersion: 1,
    requestId,
    customerCode,
    projectKey,
    buildVersion,
    dshVersion,
    embedPackager: root.embedPackager,
    keyId,
    publicKeys,
    configHash,
    bundleJson,
    createdAt,
  }
}

/** Derived values consumed by the workflow steps. */
export interface CustomerBuildOutputs {
  readonly customerCode: string
  readonly buildVersion: string
  readonly productVersion: string
  readonly appId: string
  readonly productName: string
  readonly protocolName: string
  readonly protocolScheme: string
  readonly userDataName: string
  readonly profileDirName: string
  readonly artifactPrefix: string
  readonly cdnHost: string
  readonly updateChannel: string
  readonly configHash: string
  readonly payloadSha256: string
  readonly bundleSha256: string
  readonly keyId: string
  readonly embedPackager: boolean
  readonly publicKeysJson: string
  readonly enabledBundles: readonly string[]
  readonly disabledHostRows: readonly string[]
  readonly projectKey: string
  readonly requestId: string
}

function sha256Text(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/**
 * Verify the signed bundle inside the request and derive workflow outputs.
 * @param request - Parsed request manifest.
 * @param productVersion - Product version from apps/desktop/package.json in this checkout.
 */
export function evaluateCustomerBuildRequest(request: CustomerBuildRequest, productVersion: string): CustomerBuildOutputs {
  const keys = parseTenantPublicKeys(JSON.stringify(request.publicKeys))
  const verified = verifyTenantProfileBundle(request.bundleJson, keys, productVersion)
  const manifest = verified.manifest

  if (manifest.projectKey !== request.projectKey) {
    throw new Error(`customer request: projectKey mismatch (request=${request.projectKey}, manifest=${manifest.projectKey})`)
  }
  if (manifest.configHash.toLowerCase() !== request.configHash) {
    throw new Error('customer request: configHash does not match manifest')
  }
  const signatureParts = verified.signature.split(':')
  if (signatureParts.length !== 3 || signatureParts[1] !== request.keyId) {
    throw new Error('customer request: keyId does not match bundle signature')
  }
  if (request.dshVersion !== productVersion) {
    throw new Error(`customer request: dshVersion ${request.dshVersion} does not match current product version ${productVersion}; update the project dshVersion`)
  }
  const expectedPrefix = `${productVersion}-`
  if (!request.buildVersion.startsWith(expectedPrefix)) {
    throw new Error(`customer request: buildVersion must start with ${expectedPrefix}`)
  }
  const suffix = request.buildVersion.slice(expectedPrefix.length)
  const expectedSuffix = new RegExp(`^${request.customerCode.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}\\.[0-9]+$`, 'u')
  if (!expectedSuffix.test(suffix)) {
    throw new Error(`customer request: buildVersion suffix must be "${request.customerCode}.<configVersion>", got ${JSON.stringify(suffix)}`)
  }

  const identity = brandIdentityFromProfile(manifest)
  const originValue = manifest.distribution.feedOrigin ?? manifest.runtime.origin
  let cdnHost: string
  try {
    cdnHost = new URL(originValue).host
  } catch {
    throw new Error(`customer request: invalid origin ${JSON.stringify(originValue)}`)
  }
  if (!HOST_RE.test(cdnHost)) throw new Error(`customer request: derived cdn host is invalid: ${cdnHost}`)

  const modules = verified.modulesManifest
  return {
    customerCode: request.customerCode,
    buildVersion: request.buildVersion,
    productVersion,
    appId: identity.appId,
    productName: identity.productName,
    protocolName: identity.protocolName,
    protocolScheme: identity.protocolScheme,
    userDataName: identity.userDataName,
    profileDirName: identity.profileDirName,
    artifactPrefix: identity.artifactPrefix,
    cdnHost,
    updateChannel: manifest.distribution.channel,
    configHash: manifest.configHash,
    payloadSha256: verified.sha256,
    bundleSha256: sha256Text(request.bundleJson),
    keyId: request.keyId,
    embedPackager: request.embedPackager,
    publicKeysJson: JSON.stringify(request.publicKeys),
    enabledBundles: modules?.enabledBundles ?? [],
    disabledHostRows: modules?.disabledHostRows ?? [],
    projectKey: manifest.projectKey,
    requestId: request.requestId,
  }
}

function repoRootFromScript(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
}

function readProductVersion(repoRoot: string): string {
  const pkg = JSON.parse(readFileSync(join(repoRoot, 'apps', 'desktop', 'package.json'), 'utf8'))
  if (typeof pkg.version !== 'string' || pkg.version.trim() === '') {
    throw new Error('customer request: apps/desktop/package.json has no version')
  }
  return pkg.version
}

const ENV_KEYS: readonly [keyof CustomerBuildOutputs, string][] = [
  ['customerCode', 'CUSTOMER_CODE'],
  ['buildVersion', 'BUILD_VERSION'],
  ['productVersion', 'PRODUCT_VERSION'],
  ['appId', 'APP_ID'],
  ['productName', 'PRODUCT_NAME'],
  ['protocolName', 'PROTOCOL_NAME'],
  ['protocolScheme', 'PROTOCOL_SCHEME'],
  ['userDataName', 'USER_DATA_NAME'],
  ['profileDirName', 'PROFILE_DIR_NAME'],
  ['artifactPrefix', 'ARTIFACT_PREFIX'],
  ['cdnHost', 'CDN_HOST'],
  ['updateChannel', 'UPDATE_CHANNEL'],
  ['configHash', 'CONFIG_HASH'],
  ['payloadSha256', 'PAYLOAD_SHA256'],
  ['bundleSha256', 'BUNDLE_SHA256'],
  ['keyId', 'KEY_ID'],
  ['embedPackager', 'EMBED_PACKAGER'],
  ['publicKeysJson', 'PUBLIC_KEYS_JSON'],
  ['requestId', 'REQUEST_ID'],
]

function toEnvLines(outputs: CustomerBuildOutputs): string[] {
  const lines = ENV_KEYS.map(([field, name]) => `${name}=${String(outputs[field])}`)
  lines.push(`ENABLED_BUNDLES_JSON=${JSON.stringify(outputs.enabledBundles)}`)
  lines.push(`DISABLED_HOST_ROWS_JSON=${JSON.stringify(outputs.disabledHostRows)}`)
  return lines
}

interface CliArgs {
  request: string
  expectedSha256?: string | undefined
  bundleOut?: string | undefined
  githubEnv?: string | undefined
  githubOutput?: string | undefined
  repoRoot: string
  skipSkillCheck: boolean
}

function parseCli(argv: readonly string[]): CliArgs {
  const values: Record<string, string> = {}
  const booleans = new Set(['skip-skill-check'])
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === undefined) throw new Error('unexpected end of arguments')
    if (!arg.startsWith('--')) throw new Error(`unexpected argument: ${arg}`)
    const name = arg.slice(2)
    if (booleans.has(name)) { values[name] = '1'; continue }
    const next = argv[++i]
    if (next === undefined || next.startsWith('--')) throw new Error(`missing value for --${name}`)
    values[name] = next
  }
  if (values.request === undefined) throw new Error('usage: verify-customer-build-request.ts --request <request.json> [--bundle-out <file>]')
  return {
    request: values.request,
    expectedSha256: values['expected-sha256'],
    bundleOut: values['bundle-out'],
    githubEnv: values['github-env'],
    githubOutput: values['github-output'],
    repoRoot: values['repo-root'] ? resolve(values['repo-root']) : repoRootFromScript(),
    skipSkillCheck: values['skip-skill-check'] === '1',
  }
}

export function main(argv: readonly string[] = process.argv.slice(2)): CustomerBuildOutputs {
  const args = parseCli(argv)
  const requestPath = resolve(args.request)
  if (!existsSync(requestPath)) throw new Error(`customer request file not found: ${requestPath}`)
  const rawBuffer = readFileSync(requestPath)
  if (rawBuffer.length > MAX_REQUEST_BYTES) {
    throw new Error(`customer request: request.json exceeds ${MAX_REQUEST_BYTES} bytes (${rawBuffer.length})`)
  }
  const rawText = rawBuffer.toString('utf8')
  const actualSha256 = sha256Text(rawText)
  if (args.expectedSha256 !== undefined) {
    const expected = args.expectedSha256.trim().toLowerCase()
    if (!SHA256_RE.test(expected)) throw new Error('customer request: --expected-sha256 must be a sha256 hex digest')
    if (actualSha256 !== expected) {
      throw new Error(`customer request: request.json sha256 mismatch (expected=${expected}, actual=${actualSha256})`)
    }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    throw new Error('customer request: request.json is not valid JSON')
  }
  const request = parseCustomerBuildRequest(parsed)
  const productVersion = readProductVersion(args.repoRoot)
  const outputs = evaluateCustomerBuildRequest(request, productVersion)

  if (!args.skipSkillCheck) {
    const skillDir = join(args.repoRoot, 'packages', 'preset', 'agent-preset', 'skills', 'dsh-packager')
    for (const rel of ['SKILL.md', 'scripts/dsh-packager/bin/dsh-packager.mjs']) {
      if (!existsSync(join(skillDir, rel))) {
        throw new Error(`customer request: packager skill file missing from checkout: ${join(skillDir, rel)}`)
      }
    }
  }

  if (args.bundleOut !== undefined) writeFileSync(resolve(args.bundleOut), request.bundleJson, 'utf8')
  const envLines = toEnvLines(outputs)
  if (args.githubEnv !== undefined) appendFileSync(resolve(args.githubEnv), `${envLines.join('\n')}\n`, 'utf8')
  if (args.githubOutput !== undefined) appendFileSync(resolve(args.githubOutput), `request_id=${outputs.requestId}\nbuild_version=${outputs.buildVersion}\n`, 'utf8')

  console.log(JSON.stringify({
    requestId: outputs.requestId,
    customerCode: outputs.customerCode,
    projectKey: outputs.projectKey,
    buildVersion: outputs.buildVersion,
    appId: outputs.appId,
    productName: outputs.productName,
    protocolScheme: outputs.protocolScheme,
    userDataName: outputs.userDataName,
    artifactPrefix: outputs.artifactPrefix,
    cdnHost: outputs.cdnHost,
    updateChannel: outputs.updateChannel,
    embedPackager: outputs.embedPackager,
    keyId: outputs.keyId,
    configHash: outputs.configHash,
    payloadSha256: outputs.payloadSha256,
    bundleSha256: outputs.bundleSha256,
    enabledBundles: outputs.enabledBundles,
    disabledHostRows: outputs.disabledHostRows,
  }, null, 2))
  return outputs
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(`verify-customer-build-request: ERROR: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
}
