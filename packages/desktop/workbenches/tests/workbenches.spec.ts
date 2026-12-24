import { createHash } from 'node:crypto'
import { access, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { resolveRuntimeConfig } from '../index.js'
import { validatePublishedCatalog } from '../catalog.mjs'
import { resolveInstallTarget } from '../market-install.mjs'
import { resolveProfileDirectory } from '../install-evidence.mjs'

function tarHeader(name: string, size: number, type = '0'): Buffer {
  const header = Buffer.alloc(512)
  header.write(name, 0, 100, 'utf8')
  header.write('0000644\0', 100, 8, 'ascii')
  header.write('0000000\0', 108, 8, 'ascii')
  header.write('0000000\0', 116, 8, 'ascii')
  header.write(`${size.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii')
  header.write('00000000000\0', 136, 12, 'ascii')
  header.fill(' ', 148, 156)
  header.write(type, 156, 1, 'ascii')
  header.write('ustar\0', 257, 6, 'ascii')
  header.write('00', 263, 2, 'ascii')
  header.write('0000000\0', 329, 8, 'ascii')
  header.write('0000000\0', 337, 8, 'ascii')
  let checksum = 0
  for (const byte of header) checksum += byte
  header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii')
  return header
}

function packedTarball(manifest: Record<string, unknown>): Buffer {
  const data = Buffer.from(JSON.stringify(manifest), 'utf8')
  const headerChunk = tarHeader('package/package.json', data.length)
  const padding = data.length % 512 === 0 ? Buffer.alloc(0) : Buffer.alloc(512 - (data.length % 512))
  return gzipSync(Buffer.concat([headerChunk, data, padding, Buffer.alloc(1024)]))
}

function tarballFetch(tarball: Buffer) {
  const body = Uint8Array.from(tarball)
  return async () => new Response(body, {
    status: 200,
    headers: { 'content-length': String(tarball.length) },
  })
}

function catalogEntry(overrides: Record<string, unknown> = {}) {
  return {
    id: 'gaia/starter',
    owner: 'gaia',
    repository: 'starter',
    url: 'https://dsh.mldong.com/',
    source: 'internal',
    name: 'GAIA 快速开始',
    description: { zh: '示例工作台', en: 'Sample workbench' },
    category: 'efficiency',
    version: '1.0.0',
    license: 'MIT',
    distribution: {
      type: 'https-release',
      name: 'gaia-workbench-starter',
      version: '1.0.0',
      url: 'https://dsh.mldong.com/dsh-workbench-catalog/packages/gaia-workbench-starter-1.0.0.tgz',
      sha256: 'a'.repeat(64),
    },
    screenshots: [{
      url: 'https://dsh.mldong.com/dsh-workbench-catalog/assets/cover.png',
      alt: '封面',
      sha256: 'b'.repeat(64),
      width: 1200,
      height: 630,
      bytes: 1024,
    }],
    ...overrides,
  }
}

function catalog(workbenches: Array<Record<string, unknown>>) {
  return {
    schemaVersion: 2,
    kind: 'catalog',
    categories: [{ id: 'efficiency', name: { zh: '效率', en: 'Efficiency' } }],
    workbenches,
  }
}

const temporaryDirectories: string[] = []
afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

describe('workbench runtime config', () => {
  it('uses GAIA defaults when nothing is configured', () => {
    expect(resolveRuntimeConfig({}, {})).toEqual({
      catalogUrl: 'https://dsh.mldong.com/dsh-workbench-catalog/index.json',
      workbenchUrl: 'https://dsh.mldong.com/',
      enableSubmission: false,
    })
  })

  it('lets environment variables override config and supports submission opt-in', () => {
    expect(resolveRuntimeConfig({
      catalogUrl: 'https://config.example.test/catalog.json',
      workbenchUrl: 'https://config.example.test/',
      enableSubmission: false,
    }, {
      DSH_WORKBENCH_CATALOG_URL: ' https://env.example.test/catalog/index.json ',
      DSH_TENANT_WORKBENCH_URL: 'https://tenant.example.test/portal/',
      DSH_WORKBENCH_URL: 'https://ignored.example.test/',
      DSH_WORKBENCH_ENABLE_SUBMISSION: 'true',
    })).toEqual({
      catalogUrl: 'https://env.example.test/catalog/index.json',
      workbenchUrl: 'https://tenant.example.test/portal/',
      enableSubmission: true,
    })
  })

  it('prefers legacy env over config workbenchUrl and falls back to config when absent', () => {
    expect(resolveRuntimeConfig({ workbenchUrl: 'https://config.example.test/' }, {
      DSH_WORKBENCH_URL: 'https://legacy.example.test/',
    }).workbenchUrl).toBe('https://legacy.example.test/')
    expect(resolveRuntimeConfig({ workbenchUrl: 'https://config.example.test/' }, {})).toEqual({
      catalogUrl: 'https://dsh.mldong.com/dsh-workbench-catalog/index.json',
      workbenchUrl: 'https://config.example.test/',
      enableSubmission: false,
    })
  })

  it('treats an explicit false environment flag as disabled', () => {
    expect(resolveRuntimeConfig({ enableSubmission: true }, { DSH_WORKBENCH_ENABLE_SUBMISSION: 'false' }).enableSubmission).toBe(false)
  })

  it.each([
    ['http://dsh.example.test/catalog.json', 'HTTPS'],
    ['https://user:pass@dsh.example.test/catalog.json', 'credentials'],
    ['https://dsh.example.test:8443/catalog.json', 'custom port'],
  ])('rejects unsafe catalog URL %s', (url, message) => {
    expect(() => resolveRuntimeConfig({ catalogUrl: url }, {})).toThrow(message)
  })

  it('rejects unsafe workbench URLs and preserves trimming for empty strings', () => {
    expect(() => resolveRuntimeConfig({ workbenchUrl: 'http://dsh.example.test/' }, {})).toThrow('HTTPS')
    expect(resolveRuntimeConfig({ catalogUrl: '   ' }, {}).catalogUrl)
      .toBe('https://dsh.mldong.com/dsh-workbench-catalog/index.json')
  })
})

describe('published catalog validation', () => {
  it('accepts an internal HTTPS release entry and returns a cloned catalog', () => {
    const input = catalog([catalogEntry()])
    const value = validatePublishedCatalog(input)
    expect(value).toEqual(input)
    expect(value).not.toBe(input)
    expect(value.workbenches[0]).not.toBe(input.workbenches[0])
  })

  it('requires internal entries to keep owner/repository identity and HTTPS assets', () => {
    expect(() => validatePublishedCatalog(catalog([catalogEntry({ id: 'other/starter' })])))
      .toThrow('Invalid workbench catalog identity.')
    const entry = catalogEntry()
    entry.screenshots = [{ url: 'http://dsh.mldong.com/cover.png', alt: '封面', sha256: 'b'.repeat(64), width: 1200, height: 630, bytes: 1024 }]
    expect(() => validatePublishedCatalog(catalog([entry]))).toThrow('Invalid workbench catalog screenshot.')
  })

  it('requires HTTPS release name, URL, and sha256', () => {
    for (const override of [
      { name: undefined },
      { url: 'http://dsh.mldong.com/pkg.tgz' },
      { sha256: 'abc' },
    ]) {
      const entry = catalogEntry({
        distribution: {
          type: 'https-release',
          name: 'gaia-workbench-starter',
          version: '1.0.0',
          url: 'https://dsh.mldong.com/pkg.tgz',
          sha256: 'c'.repeat(64),
          ...override,
        },
      })
      expect(() => validatePublishedCatalog(catalog([entry]))).toThrow('Invalid workbench catalog entry.')
    }
  })

  it('still requires GitHub repository URLs for non-internal entries', () => {
    expect(() => validatePublishedCatalog(catalog([catalogEntry({ source: undefined })])))
      .toThrow('Invalid workbench catalog identity.')
    const entry = catalogEntry({ source: undefined, url: 'https://github.com/gaia/starter' })
    expect(validatePublishedCatalog(catalog([entry])).workbenches[0]?.id).toBe('gaia/starter')
  })
})

describe('https release install target', () => {
  it('downloads, verifies checksum and manifest, then stages a file spec', async () => {
    const tarball = packedTarball({ name: 'gaia-workbench-starter', version: '1.0.0' })
    const temporaryRoot = await mkdtemp(join(tmpdir(), 'dsh-workbench-target-'))
    temporaryDirectories.push(temporaryRoot)
    const distribution = {
      type: 'https-release',
      name: 'gaia-workbench-starter',
      version: '1.0.0',
      url: 'https://dsh.mldong.com/pkg.tgz',
      sha256: createHash('sha256').update(tarball).digest('hex'),
    }
    const fetchImpl = tarballFetch(tarball)
    const target = await resolveInstallTarget({ distribution }, { fetchImpl, temporaryRoot })
    expect(target.expectedPluginName).toBe('gaia-workbench-starter')
    expect(target.expectedVersion).toBe('1.0.0')
    expect(target.pluginSpec).toMatch(/^file:/)
    const stagedPath = target.pluginSpec.replace(/^file:/, '')
    await expect(access(stagedPath)).resolves.toBeUndefined()
    await target.cleanup()
    await expect(access(stagedPath)).rejects.toThrow()
  })

  it('rejects checksum, package name, and version mismatches', async () => {
    const tarball = packedTarball({ name: 'gaia-workbench-starter', version: '1.0.0' })
    const temporaryRoot = await mkdtemp(join(tmpdir(), 'dsh-workbench-target-'))
    temporaryDirectories.push(temporaryRoot)
    const fetchImpl = tarballFetch(tarball)
    const sha256 = createHash('sha256').update(tarball).digest('hex')
    await expect(resolveInstallTarget({
      distribution: { type: 'https-release', name: 'gaia-workbench-starter', version: '1.0.0', url: 'https://dsh.mldong.com/pkg.tgz', sha256: '0'.repeat(64) },
    }, { fetchImpl, temporaryRoot })).rejects.toThrow('SHA-256')
    await expect(resolveInstallTarget({
      distribution: { type: 'https-release', name: 'other-package', version: '1.0.0', url: 'https://dsh.mldong.com/pkg.tgz', sha256 },
    }, { fetchImpl, temporaryRoot })).rejects.toThrow('package name')
    await expect(resolveInstallTarget({
      distribution: { type: 'https-release', name: 'gaia-workbench-starter', version: '2.0.0', url: 'https://dsh.mldong.com/pkg.tgz', sha256 },
    }, { fetchImpl, temporaryRoot })).rejects.toThrow('version')
  })

  it('rejects insecure distribution URLs before downloading', async () => {
    let called = false
    const fetchImpl = async () => {
      called = true
      throw new Error('must not download')
    }
    await expect(resolveInstallTarget({
      distribution: { type: 'https-release', name: 'gaia-workbench-starter', version: '1.0.0', url: 'http://dsh.mldong.com/pkg.tgz', sha256: 'a'.repeat(64) },
    }, { fetchImpl })).rejects.toThrow('HTTPS')
    expect(called).toBe(false)
  })
})

describe('profile directory resolution', () => {
  it('prefers the desktop profile and falls back to the legacy web profile', async () => {
    const home = await mkdtemp(join(tmpdir(), 'dsh-workbench-home-'))
    temporaryDirectories.push(home)
    expect(await resolveProfileDirectory(home)).toBe(join(home, 'profiles', 'desktop'))
    await mkdir(join(home, 'profiles', 'web'), { recursive: true })
    expect(await resolveProfileDirectory(home)).toBe(join(home, 'profiles', 'web'))
    await mkdir(join(home, 'profiles', 'desktop'), { recursive: true })
    expect(await resolveProfileDirectory(home)).toBe(join(home, 'profiles', 'desktop'))
  })
})
