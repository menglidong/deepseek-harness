/**
 * Verify packaged customer artifacts against the build request:
 *   - resources/tenant-profile.json matches the request bundle bytes;
 *   - resources/tenant-public-keys.json contains the request keyId;
 *   - app.asar contains the embedded packager skill iff embed_packager=true;
 *   - optional tenant.modules.json payload parses and matches expected counts.
 *
 * Usage (run from the repo root with tsx):
 *   pnpm exec tsx apps/desktop/scripts/verify-customer-artifacts.ts \
 *     --unpacked <win-unpacked dir> --bundle <customer-bundle.json> --key-id <id> \
 *     --embed-packager true|false [--modules <tenant.modules.json>]
 */
import { createHash } from 'node:crypto'
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brandIdentityFromProfile, parseTenantProfileFromBundleText } from './desktop-brand-identity.mjs'

const PACKAGER_SKILL_FILES = [
  'dsh/node_modules/@deepseek-ai/dsh-agent-preset/skills/dsh-packager/SKILL.md',
  'dsh/node_modules/@deepseek-ai/dsh-agent-preset/skills/dsh-packager/scripts/dsh-packager/bin/dsh-packager.mjs',
]

interface AsarHeader {
  files?: Record<string, AsarHeader>
  size?: number | string
  offset?: number | string
  unpacked?: boolean
  link?: string
}

function asarNumber(value: number | string | undefined): number | undefined {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? value : undefined
  if (typeof value === 'string' && /^\d+$/u.test(value)) {
    const parsed = Number(value)
    return Number.isSafeInteger(parsed) ? parsed : undefined
  }
  return undefined
}

function readAsarHeader(asarPath: string): { header: AsarHeader; dataStart: number; size: number } {
  const size = statSync(asarPath).size
  if (size < 16) throw new Error(`app.asar is too small: ${asarPath}`)
  const fd = openSync(asarPath, 'r')
  try {
    const prefix = Buffer.alloc(16)
    if (readSync(fd, prefix, 0, 16, 0) !== 16) throw new Error(`app.asar header is truncated: ${asarPath}`)
    const headerStringSize = prefix.readUInt32LE(12)
    if (headerStringSize < 64 || 16 + headerStringSize > size) {
      throw new Error(`app.asar header size looks wrong: ${headerStringSize}`)
    }
    const headerBytes = Buffer.alloc(headerStringSize)
    if (readSync(fd, headerBytes, 0, headerStringSize, 16) !== headerStringSize) {
      throw new Error(`app.asar header is truncated: ${asarPath}`)
    }
    const header = JSON.parse(headerBytes.toString('utf8')) as AsarHeader
    const dataStart = 16 + headerStringSize + ((4 - ((16 + headerStringSize) % 4)) % 4)
    return { header, dataStart, size }
  } finally {
    closeSync(fd)
  }
}

function asarNode(header: AsarHeader, relPath: string): AsarHeader | undefined {
  let node: AsarHeader | undefined = header
  for (const segment of relPath.split('/')) {
    if (node === undefined || node.files === undefined || !(segment in node.files)) return undefined
    node = node.files[segment]
  }
  return node
}

function asarEntryExists(asarPath: string, unpackedRoot: string, relPath: string): boolean {
  const { header } = readAsarHeader(asarPath)
  const node = asarNode(header, relPath)
  if (node === undefined) return false
  if (node.unpacked === true) return existsSync(join(unpackedRoot, relPath))
  if (node.link !== undefined) return true
  return asarNumber(node.size) !== undefined
}

function readAsarEntryText(asarPath: string, unpackedRoot: string, relPath: string): string {
  const { header, dataStart, size } = readAsarHeader(asarPath)
  const node = asarNode(header, relPath)
  if (node === undefined) throw new Error(`app.asar is missing ${relPath}`)
  if (node.unpacked === true) return readFileSync(join(unpackedRoot, relPath), 'utf8')
  const entrySize = asarNumber(node.size)
  const entryOffset = asarNumber(node.offset)
  if (entrySize === undefined || entryOffset === undefined || dataStart + entryOffset + entrySize > size) {
    throw new Error(`app.asar entry ${relPath} has an invalid offset or size`)
  }
  const buffer = Buffer.alloc(entrySize)
  const fd = openSync(asarPath, 'r')
  try {
    if (readSync(fd, buffer, 0, entrySize, dataStart + entryOffset) !== entrySize) {
      throw new Error(`app.asar entry ${relPath} is truncated`)
    }
  } finally {
    closeSync(fd)
  }
  return buffer.toString('utf8')
}

function sha256File(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

export interface VerifyCustomerArtifactsOptions {
  readonly unpackedDir: string
  readonly bundleText: string
  readonly keyId: string
  readonly embedPackager: boolean
  readonly modulesJson?: string | undefined
}

export interface VerifyCustomerArtifactsResult {
  readonly tenantProfileSha256: string
  readonly bundleSha256: string
  readonly asarSkillPresent: boolean
  readonly publicKeyIds: string[]
  readonly modulesEnabledBundles: number | undefined
  readonly productName: string
  readonly appId: string
  readonly protocolScheme: string
  readonly userDataName: string
  readonly profileDirName: string
  readonly executableName: string
}

/** Run all post-packaging checks; throws on the first violation. */
export function verifyCustomerArtifacts(options: VerifyCustomerArtifactsOptions): VerifyCustomerArtifactsResult {
  const resources = join(options.unpackedDir, 'resources')
  const profilePath = join(resources, 'tenant-profile.json')
  const keysPath = join(resources, 'tenant-public-keys.json')
  const asarPath = join(resources, 'app.asar')
  if (!existsSync(profilePath)) throw new Error(`tenant-profile.json missing from packaged resources: ${profilePath}`)
  if (!existsSync(keysPath)) throw new Error(`tenant-public-keys.json missing from packaged resources: ${keysPath}`)
  if (!existsSync(asarPath)) throw new Error(`app.asar missing: ${asarPath}`)

  const profileBytes = readFileSync(profilePath)
  const bundleBytes = Buffer.from(options.bundleText, 'utf8')
  if (!profileBytes.equals(bundleBytes)) {
    throw new Error(`packaged tenant-profile.json does not match the request bundle (packaged sha256=${sha256File(profilePath)})`)
  }
  const keys = JSON.parse(readFileSync(keysPath, 'utf8')) as unknown
  if (typeof keys !== 'object' || keys === null || Array.isArray(keys)) {
    throw new Error('packaged tenant-public-keys.json must be a JSON object')
  }
  const keyMap = keys as Record<string, unknown>
  if (typeof keyMap[options.keyId] !== 'string' || (keyMap[options.keyId] as string).trim() === '') {
    throw new Error(`packaged tenant-public-keys.json does not contain keyId ${JSON.stringify(options.keyId)}`)
  }

  const unpackedRoot = join(resources, 'app.asar.unpacked')
  const skillPresent = PACKAGER_SKILL_FILES.every(rel => asarEntryExists(asarPath, unpackedRoot, rel))
  if (options.embedPackager && !skillPresent) {
    throw new Error('packaged app.asar is missing the embedded packager skill but embed_packager=true')
  }
  if (!options.embedPackager && skillPresent) {
    throw new Error('packaged app.asar still contains the packager skill but embed_packager=false')
  }

  const identity = brandIdentityFromProfile(parseTenantProfileFromBundleText(options.bundleText))
  const packageText = readAsarEntryText(asarPath, unpackedRoot, 'package.json')
  let packagedManifest: unknown
  try {
    packagedManifest = JSON.parse(packageText)
  } catch {
    throw new Error('packaged app.asar package.json is not valid JSON')
  }
  if (typeof packagedManifest !== 'object' || packagedManifest === null || Array.isArray(packagedManifest)) {
    throw new Error('packaged app.asar package.json must be a JSON object')
  }
  const manifestRecord = packagedManifest as Record<string, unknown>
  if (manifestRecord.name !== identity.userDataName) {
    throw new Error(`packaged app.asar package name is ${JSON.stringify(manifestRecord.name)}; expected ${identity.userDataName}`)
  }
  if (manifestRecord.dshDesktopAppId !== identity.appId) {
    throw new Error(`packaged app.asar appId is ${JSON.stringify(manifestRecord.dshDesktopAppId)}; expected ${identity.appId}`)
  }
  if (manifestRecord.dshTenantProfileDir !== identity.profileDirName) {
    throw new Error(`packaged app.asar tenant profile dir is ${JSON.stringify(manifestRecord.dshTenantProfileDir)}; expected ${identity.profileDirName}`)
  }
  const executablePath = join(options.unpackedDir, `${identity.executableName}.exe`)
  if (!existsSync(executablePath)) {
    throw new Error(`packaged executable missing: ${executablePath}`)
  }

  let modulesEnabledBundles: number | undefined
  if (options.modulesJson !== undefined && options.modulesJson.trim() !== '') {
    const parsed = JSON.parse(options.modulesJson) as { schemaVersion?: unknown; enabledBundles?: unknown }
    if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.enabledBundles)) {
      throw new Error('tenant.modules.json payload is invalid')
    }
    modulesEnabledBundles = parsed.enabledBundles.length
  }

  return {
    tenantProfileSha256: createHash('sha256').update(profileBytes).digest('hex'),
    bundleSha256: createHash('sha256').update(bundleBytes).digest('hex'),
    asarSkillPresent: skillPresent,
    publicKeyIds: Object.keys(keyMap),
    modulesEnabledBundles,
    productName: identity.productName,
    appId: identity.appId,
    protocolScheme: identity.protocolScheme,
    userDataName: identity.userDataName,
    profileDirName: identity.profileDirName,
    executableName: identity.executableName,
  }
}

interface CliArgs {
  unpacked: string
  bundle: string
  keyId: string
  embedPackager: boolean
  modules?: string | undefined
}

function parseCli(argv: readonly string[]): CliArgs {
  const values: Record<string, string> = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === undefined) throw new Error('unexpected end of arguments')
    if (!arg.startsWith('--')) throw new Error(`unexpected argument: ${arg}`)
    const name = arg.slice(2)
    const next = argv[++i]
    if (next === undefined || next.startsWith('--')) throw new Error(`missing value for --${name}`)
    values[name] = next
  }
  const unpacked = values.unpacked
  const bundle = values.bundle
  const keyId = values['key-id']
  const embedPackager = values['embed-packager']
  const usage = 'usage: verify-customer-artifacts.ts --unpacked <dir> --bundle <file> --key-id <id> '
    + '--embed-packager true|false [--modules <file>]'
  if (unpacked === undefined || bundle === undefined || keyId === undefined || embedPackager === undefined) {
    throw new Error(usage)
  }
  if (embedPackager !== 'true' && embedPackager !== 'false') {
    throw new Error('--embed-packager must be true or false')
  }
  return {
    unpacked,
    bundle,
    keyId,
    embedPackager: embedPackager === 'true',
    modules: values.modules,
  }
}

export function main(argv: readonly string[] = process.argv.slice(2)): VerifyCustomerArtifactsResult {
  const args = parseCli(argv)
  const bundlePath = resolve(args.bundle)
  if (!existsSync(bundlePath)) throw new Error(`bundle file not found: ${bundlePath}`)
  const result = verifyCustomerArtifacts({
    unpackedDir: resolve(args.unpacked),
    bundleText: readFileSync(bundlePath, 'utf8'),
    keyId: args.keyId,
    embedPackager: args.embedPackager,
    modulesJson: args.modules === undefined ? undefined : readFileSync(resolve(args.modules), 'utf8'),
  })
  console.log(JSON.stringify({
    ok: true,
    tenantProfileSha256: result.tenantProfileSha256,
    bundleSha256: result.bundleSha256,
    asarSkillPresent: result.asarSkillPresent,
    publicKeyIds: result.publicKeyIds,
    productName: result.productName,
    appId: result.appId,
    protocolScheme: result.protocolScheme,
    userDataName: result.userDataName,
    executableName: result.executableName,
  }, null, 2))
  return result
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(`verify-customer-artifacts: ERROR: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
}
