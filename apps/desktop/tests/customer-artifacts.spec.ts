import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildDeliveryKey,
  contentTypeFor,
  deliveryKeyPrefix,
  listDeliveryFiles,
} from '../scripts/publish-customer-delivery.mjs'
import { verifyCustomerArtifacts } from '../scripts/verify-customer-artifacts.ts'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  roots.push(dir)
  return dir
}

interface FakeAsarNode {
  files?: Record<string, FakeAsarNode>
  size?: number
  offset?: number | string
}

/** Build a minimal asar archive with real entry contents. */
function writeFakeAsar(path: string, entries: Record<string, string>, options: { stringOffsets?: boolean } = {}): void {
  const header: FakeAsarNode = { files: {} }
  const contents: Buffer[] = []
  let offset = 0
  for (const [rel, text] of Object.entries(entries)) {
    const segments = rel.split('/')
    let node: FakeAsarNode = header
    for (const segment of segments.slice(0, -1)) {
      node.files ??= {}
      if (!(segment in node.files)) node.files[segment] = { files: {} }
      node = node.files[segment] as FakeAsarNode
    }
    const last = segments[segments.length - 1] as string
    const bytes = Buffer.from(text, 'utf8')
    node.files ??= {}
    node.files[last] = options.stringOffsets ? { size: bytes.length, offset: String(offset) } : { size: bytes.length, offset }
    offset += bytes.length
    contents.push(bytes)
  }
  let json = JSON.stringify(header)
  while (json.length < 64) json += ' '
  const headerBytes = Buffer.from(json, 'utf8')
  const padding = (4 - ((16 + headerBytes.length) % 4)) % 4
  const raw = Buffer.alloc(16 + headerBytes.length + padding + offset)
  raw.writeUInt32LE(4, 0)
  raw.writeUInt32LE(headerBytes.length + 4, 4)
  raw.writeUInt32LE(4, 8)
  raw.writeUInt32LE(headerBytes.length, 12)
  headerBytes.copy(raw, 16)
  let position = 16 + headerBytes.length + padding
  for (const bytes of contents) {
    bytes.copy(raw, position)
    position += bytes.length
  }
  writeFileSync(path, raw)
}

function sampleBundle(overrides: { manifest?: Record<string, unknown> } = {}): string {
  const manifest = {
    schemaVersion: 1,
    projectKey: 'acme',
    brand: {
      productName: 'Acme 助手',
      companyName: 'Acme 公司',
      appId: 'com.acme.harness',
      protocol: { name: 'Acme', scheme: 'acme' },
    },
    ...overrides.manifest,
  }
  const payloadJson = JSON.stringify({ 'tenant-profile.json': JSON.stringify(manifest, null, 2) })
  return JSON.stringify({
    schemaVersion: 1,
    algorithm: 'ed25519',
    sha256: '0'.repeat(64),
    signature: 'ed25519:acme-key:AAAA',
    payloadJson,
  }, null, 2)
}

function makeUnpacked(options: {
  bundleText: string
  keyId?: string
  skillPresent: boolean
  packageName?: string
  appId?: string
  profileDirName?: string
  executableName?: string
  stringOffsets?: boolean
}): string {
  const dir = tempDir('dsh-customer-unpacked-')
  const resources = join(dir, 'resources')
  mkdirSync(resources, { recursive: true })
  writeFileSync(join(resources, 'tenant-profile.json'), options.bundleText, 'utf8')
  writeFileSync(join(resources, 'tenant-public-keys.json'), JSON.stringify({ [options.keyId ?? 'acme-key']: 'AAAA' }), 'utf8')
  writeFileSync(join(dir, `${options.executableName ?? 'acme'}.exe`), '')
  const entries: Record<string, string> = {
    'package.json': JSON.stringify({
      name: options.packageName ?? 'acme-dsh-desktop',
      dshDesktopAppId: options.appId ?? 'com.acme.harness',
      dshTenantProfileDir: options.profileDirName ?? 'acme-dsh',
      version: '0.4.0-alpha.1-acme.2',
    }),
    'lib/main.js': '// main\n',
  }
  if (options.skillPresent) {
    entries['dsh/node_modules/@deepseek-ai/dsh-agent-preset/skills/dsh-packager/SKILL.md'] = '# skill\n'
    entries['dsh/node_modules/@deepseek-ai/dsh-agent-preset/skills/dsh-packager/scripts/dsh-packager/bin/dsh-packager.mjs'] = '//\n'
  }
  writeFakeAsar(join(resources, 'app.asar'), entries, options.stringOffsets ? { stringOffsets: true } : {})
  return dir
}

describe('verify packaged customer artifacts', () => {
  const bundleText = sampleBundle()

  it('passes when profile bytes, key id and identity match and retired skill is absent', () => {
    const unpacked = makeUnpacked({ bundleText, skillPresent: false })
    const result = verifyCustomerArtifacts({
      unpackedDir: unpacked,
      bundleText,
      keyId: 'acme-key',
      embedPackager: true,
      modulesJson: JSON.stringify({ schemaVersion: 1, enabledBundles: ['a'], disabledHostRows: [], modules: [] }),
    })
    expect(result.asarSkillPresent).toBe(false)
    expect(result.bundleSha256).toBe(result.tenantProfileSha256)
    expect(result.publicKeyIds).toEqual(['acme-key'])
    expect(result.modulesEnabledBundles).toBe(1)
    expect(result).toMatchObject({
      productName: 'Acme 助手',
      appId: 'com.acme.harness',
      protocolScheme: 'acme',
      userDataName: 'acme-dsh-desktop',
      profileDirName: 'acme-dsh',
      executableName: 'acme',
    })
  })

  it('passes when real packaged asar stores entry offsets as numeric strings', () => {
    const unpacked = makeUnpacked({ bundleText, skillPresent: false, stringOffsets: true })
    const result = verifyCustomerArtifacts({
      unpackedDir: unpacked,
      bundleText,
      keyId: 'acme-key',
      embedPackager: true,
    })
    expect(result.asarSkillPresent).toBe(false)
    expect(result.appId).toBe('com.acme.harness')
  })

  it('fails when the packaged identity does not match the signed profile', () => {
    const keepGaiaName = makeUnpacked({ bundleText, skillPresent: false, packageName: 'gaia-dsh-desktop' })
    expect(() => verifyCustomerArtifacts({ unpackedDir: keepGaiaName, bundleText, keyId: 'acme-key', embedPackager: true }))
      .toThrow(/package name is "gaia-dsh-desktop"; expected acme-dsh-desktop/u)
    const keepGaiaId = makeUnpacked({ bundleText, skillPresent: false, appId: 'com.gaia.dsh' })
    expect(() => verifyCustomerArtifacts({ unpackedDir: keepGaiaId, bundleText, keyId: 'acme-key', embedPackager: true }))
      .toThrow(/appId is "com\.gaia\.dsh"; expected com\.acme\.harness/u)
    const wrongExecutable = makeUnpacked({ bundleText, skillPresent: false, executableName: 'gaia' })
    expect(() => verifyCustomerArtifacts({ unpackedDir: wrongExecutable, bundleText, keyId: 'acme-key', embedPackager: true }))
      .toThrow(/packaged executable missing/u)
    const sharedProfileDir = makeUnpacked({ bundleText, skillPresent: false, profileDirName: 'gaia-dsh' })
    expect(() => verifyCustomerArtifacts({ unpackedDir: sharedProfileDir, bundleText, keyId: 'acme-key', embedPackager: true }))
      .toThrow(/tenant profile dir is "gaia-dsh"; expected acme-dsh/u)
  })

  it('fails whenever the retired packager skill is present in app.asar', () => {
    const withSkill = makeUnpacked({ bundleText, skillPresent: true })
    expect(() => verifyCustomerArtifacts({ unpackedDir: withSkill, bundleText, keyId: 'acme-key', embedPackager: false }))
      .toThrow(/must not contain the retired packager skill/u)
    expect(() => verifyCustomerArtifacts({ unpackedDir: withSkill, bundleText, keyId: 'acme-key', embedPackager: true }))
      .toThrow(/must not contain the retired packager skill/u)
    const withoutSkill = makeUnpacked({ bundleText, skillPresent: false })
    expect(verifyCustomerArtifacts({ unpackedDir: withoutSkill, bundleText, keyId: 'acme-key' }).asarSkillPresent).toBe(false)
  })

  it('fails when profile bytes or key id do not match', () => {
    const unpacked = makeUnpacked({ bundleText, skillPresent: false })
    expect(() => verifyCustomerArtifacts({ unpackedDir: unpacked, bundleText: '{"tampered":true}', keyId: 'acme-key', embedPackager: true }))
      .toThrow(/does not match the request bundle/u)
    expect(() => verifyCustomerArtifacts({ unpackedDir: unpacked, bundleText, keyId: 'other-key', embedPackager: true }))
      .toThrow(/does not contain keyId/u)
  })

  it('rejects malformed modules json', () => {
    const unpacked = makeUnpacked({ bundleText, skillPresent: false })
    expect(() => verifyCustomerArtifacts({
      unpackedDir: unpacked, bundleText, keyId: 'acme-key', embedPackager: true, modulesJson: '{"schemaVersion":2}',
    })).toThrow(/tenant\.modules\.json payload is invalid/u)
  })
})

describe('customer delivery object keys', () => {
  it('builds keys under dsh-deliveries/<customer>/<version>/', () => {
    expect(deliveryKeyPrefix('acme', '0.4.0-alpha.1-acme.2')).toBe('dsh-deliveries/acme/0.4.0-alpha.1-acme.2')
    expect(buildDeliveryKey('acme', '0.4.0-alpha.1-acme.2', 'gaia-0.4.0-alpha.1-acme.2-win-x64.exe'))
      .toBe('dsh-deliveries/acme/0.4.0-alpha.1-acme.2/gaia-0.4.0-alpha.1-acme.2-win-x64.exe')
    expect(contentTypeFor('checksums.txt')).toBe('text/plain; charset=utf-8')
    expect(contentTypeFor('dsh-customer-build-report.json')).toBe('application/json')
    expect(() => deliveryKeyPrefix('Bad/Code', '0.4.0-alpha.1-acme.1')).toThrow(/invalid customer code/u)
    expect(() => buildDeliveryKey('acme', '0.4.0-alpha.1-acme.1', '../evil.exe')).toThrow(/invalid artifact filename/u)
  })

  it('lists staged delivery files and rejects invalid names', async () => {
    const dir = tempDir('dsh-customer-delivery-')
    writeFileSync(join(dir, 'checksums.txt'), 'x')
    writeFileSync(join(dir, 'dsh-customer-build-report.json'), '{}')
    mkdirSync(join(dir, 'nested'))
    expect(await listDeliveryFiles(dir)).toEqual(['checksums.txt', 'dsh-customer-build-report.json'])
    writeFileSync(join(dir, 'bad name.txt'), 'x')
    await expect(listDeliveryFiles(dir)).rejects.toThrow(/invalid artifact filename/u)
  })
})
