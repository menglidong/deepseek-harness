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
  offset?: number
}

/** Build a minimal asar archive whose header contains the given relative file paths. */
function writeFakeAsar(path: string, filePaths: readonly string[]): void {
  const header: FakeAsarNode = { files: {} }
  for (const rel of filePaths) {
    const segments = rel.split('/')
    let node: FakeAsarNode = header
    for (const segment of segments) {
      node.files ??= {}
      if (!(segment in node.files)) node.files[segment] = { files: {} }
      node = node.files[segment] as FakeAsarNode
    }
    node.size = 1
    node.offset = 0
    delete node.files
  }
  let json = JSON.stringify(header)
  while (json.length < 64) json += ' '
  const headerBytes = Buffer.from(json, 'utf8')
  const raw = Buffer.alloc(16 + headerBytes.length)
  raw.writeUInt32LE(4, 0)
  raw.writeUInt32LE(headerBytes.length + 4, 4)
  raw.writeUInt32LE(4, 8)
  raw.writeUInt32LE(headerBytes.length, 12)
  headerBytes.copy(raw, 16)
  writeFileSync(path, raw)
}

function makeUnpacked(options: { bundleText: string; keyId?: string; skillPresent: boolean }): string {
  const dir = tempDir('dsh-customer-unpacked-')
  const resources = join(dir, 'resources')
  mkdirSync(resources, { recursive: true })
  writeFileSync(join(resources, 'tenant-profile.json'), options.bundleText, 'utf8')
  writeFileSync(join(resources, 'tenant-public-keys.json'), JSON.stringify({ [options.keyId ?? 'acme-key']: 'AAAA' }), 'utf8')
  const files: string[] = ['package.json', 'lib/main.js']
  if (options.skillPresent) {
    files.push('dsh/node_modules/@deepseek-ai/dsh-agent-preset/skills/dsh-packager/SKILL.md')
    files.push('dsh/node_modules/@deepseek-ai/dsh-agent-preset/skills/dsh-packager/scripts/dsh-packager/bin/dsh-packager.mjs')
  }
  writeFakeAsar(join(resources, 'app.asar'), files)
  return dir
}

describe('verify packaged customer artifacts', () => {
  const bundleText = '{"schemaVersion":1,"bundle":"acme"}'

  it('passes when profile bytes, key id and embedded skill match', () => {
    const unpacked = makeUnpacked({ bundleText, skillPresent: true })
    const result = verifyCustomerArtifacts({
      unpackedDir: unpacked,
      bundleText,
      keyId: 'acme-key',
      embedPackager: true,
      modulesJson: JSON.stringify({ schemaVersion: 1, enabledBundles: ['a'], disabledHostRows: [], modules: [] }),
    })
    expect(result.asarSkillPresent).toBe(true)
    expect(result.bundleSha256).toBe(result.tenantProfileSha256)
    expect(result.publicKeyIds).toEqual(['acme-key'])
    expect(result.modulesEnabledBundles).toBe(1)
  })

  it('fails when the skill presence contradicts embedPackager', () => {
    const withSkill = makeUnpacked({ bundleText, skillPresent: true })
    expect(() => verifyCustomerArtifacts({ unpackedDir: withSkill, bundleText, keyId: 'acme-key', embedPackager: false }))
      .toThrow(/still contains the packager skill/u)
    const withoutSkill = makeUnpacked({ bundleText, skillPresent: false })
    expect(() => verifyCustomerArtifacts({ unpackedDir: withoutSkill, bundleText, keyId: 'acme-key', embedPackager: true }))
      .toThrow(/missing the embedded packager skill/u)
    expect(verifyCustomerArtifacts({ unpackedDir: withoutSkill, bundleText, keyId: 'acme-key', embedPackager: false }).asarSkillPresent).toBe(false)
  })

  it('fails when profile bytes or key id do not match', () => {
    const unpacked = makeUnpacked({ bundleText, skillPresent: true })
    expect(() => verifyCustomerArtifacts({ unpackedDir: unpacked, bundleText: '{"tampered":true}', keyId: 'acme-key', embedPackager: true }))
      .toThrow(/does not match the request bundle/u)
    expect(() => verifyCustomerArtifacts({ unpackedDir: unpacked, bundleText, keyId: 'other-key', embedPackager: true }))
      .toThrow(/does not contain keyId/u)
  })

  it('rejects malformed modules json', () => {
    const unpacked = makeUnpacked({ bundleText, skillPresent: true })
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
