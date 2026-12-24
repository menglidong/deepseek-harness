import { createHash } from 'node:crypto'
import { access, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { createAppSessionResolver, resolveRuntimeConfig } from '../index.js'
import { validatePublishedCatalog } from '../catalog.mjs'
import { compareVersions, createDeclarativeReader, isShellCompatible, validateDeclarativeUi, validatePublishedManifest } from '../declarative.mjs'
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
  it('uses GAIA app center defaults when nothing is configured', () => {
    expect(resolveRuntimeConfig({}, {})).toEqual({
      catalogUrl: 'https://dsh.mldong.com/api/dsh/portal/appCenter/catalog',
      workbenchUrl: 'https://dsh.mldong.com/',
      appCenterApiBase: 'https://dsh.mldong.com/api',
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
      appCenterApiBase: 'https://dsh.mldong.com/api',
      enableSubmission: true,
    })
  })

  it('appends tenantId to the app center catalog and derives the API base', () => {
    const resolved = resolveRuntimeConfig({}, {
      DSH_TENANT_ID: ' 123456 ',
      DSH_TENANT_PROJECT_KEY: 'acme',
    })
    expect(resolved.catalogUrl).toBe('https://dsh.mldong.com/api/dsh/portal/appCenter/catalog?tenantId=123456')
    expect(resolved.appCenterApiBase).toBe('https://dsh.mldong.com/api')
    expect(resolved.tenantId).toBe('123456')
    expect(resolved.projectKey).toBe('acme')
  })

  it('prefers legacy env over config workbenchUrl and falls back to config when absent', () => {
    expect(resolveRuntimeConfig({ workbenchUrl: 'https://config.example.test/' }, {
      DSH_WORKBENCH_URL: 'https://legacy.example.test/',
    }).workbenchUrl).toBe('https://legacy.example.test/')
    expect(resolveRuntimeConfig({ workbenchUrl: 'https://config.example.test/' }, {})).toEqual({
      catalogUrl: 'https://dsh.mldong.com/api/dsh/portal/appCenter/catalog',
      workbenchUrl: 'https://config.example.test/',
      appCenterApiBase: 'https://dsh.mldong.com/api',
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
      .toBe('https://dsh.mldong.com/api/dsh/portal/appCenter/catalog')
  })
})

describe('app session resolver', () => {
  it('reports missing tenant, account and sign-in states without calling the platform', async () => {
    let calls = 0
    const fetchImpl = async () => { calls++; return new Response('{}') }
    expect(await createAppSessionResolver({ fetchImpl, apiBase: 'https://dsh.example.test/api' })('gaia/starter'))
      .toEqual({ authenticated: false, reason: 'tenant-not-configured' })
    expect(await createAppSessionResolver({ fetchImpl, apiBase: 'https://dsh.example.test/api', tenantId: 't1' })('gaia/starter'))
      .toEqual({ authenticated: false, reason: 'account-unavailable' })
    const resolver = createAppSessionResolver({
      fetchImpl,
      apiBase: 'https://dsh.example.test/api',
      tenantId: 't1',
      account: { getPlatformSession: async () => null },
    })
    expect(await resolver('gaia/starter')).toEqual({ authenticated: false, reason: 'not-signed-in' })
    expect(calls).toBe(0)
  })

  it('exchanges the gateway grant, caches the token privately and refreshes on force', async () => {
    let now = 1_000_000
    const calls: Array<{ url: string; headers: Record<string, string>; body: unknown }> = []
    const fetchImpl = async (url: string, init: RequestInit) => {
      calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) })
      return Response.json({
        code: 0,
        data: {
          appToken: 'signed-app-token',
          expiresAt: new Date(now + 600_000).toISOString(),
          appId: 'gaia/starter',
          tenantId: 't1',
          gatewayUserId: '7',
          user: { id: 'u1', username: 'alice', displayName: 'Alice', email: 'alice@example.com' },
        },
      })
    }
    const resolver = createAppSessionResolver({
      fetchImpl: fetchImpl as typeof fetch,
      apiBase: 'https://dsh.example.test/api',
      tenantId: 't1',
      projectKey: 'acme',
      now: () => now,
      account: { getPlatformSession: async () => ({ token: 'gateway-grant' }) },
    })
    const first = await resolver('gaia/starter')
    expect(first).toEqual({
      authenticated: true,
      user: { id: 'u1', username: 'alice', displayName: 'Alice', email: 'alice@example.com' },
      tenantId: 't1',
      appId: 'gaia/starter',
      expiresAt: new Date(now + 600_000).toISOString(),
    })
    expect('appToken' in first).toBe(false)
    expect(resolver.getToken?.('gaia/starter')).toBe('signed-app-token')
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('https://dsh.example.test/api/dsh/appAuth/exchange')
    expect(calls[0]!.headers['x-dsh-auth-token']).toBe('gateway-grant')
    expect(calls[0]!.body).toEqual({ appId: 'gaia/starter', tenantId: 't1', projectKey: 'acme' })

    now += 60_000
    await resolver('gaia/starter')
    expect(calls).toHaveLength(1)
    await resolver('gaia/starter', { force: true })
    expect(calls).toHaveLength(2)
  })

  it('surfaces platform exchange errors without leaking details', async () => {
    const resolver = createAppSessionResolver({
      fetchImpl: (async () => Response.json({ code: 10700029, msg: '网关会话无效或已停用' })) as typeof fetch,
      apiBase: 'https://dsh.example.test/api',
      tenantId: 't1',
      account: { getPlatformSession: async () => ({ token: 'gateway-grant' }) },
    })
    expect(await resolver('gaia/starter')).toEqual({
      authenticated: false,
      reason: 'exchange-failed',
      message: '网关会话无效或已停用',
    })
  })
})

describe('published catalog validation', () => {
  it('accepts an internal HTTPS release entry and returns a cloned catalog', () => {
    const input = catalog([catalogEntry()])
    const value = validatePublishedCatalog(input)
    expect(value).toEqual(input)
    expect(value).not.toBe(input)
    expect('workbenches' in value).toBe(true)
    if (!('workbenches' in value)) throw new Error('expected a v2 catalog')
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
    const validated = validatePublishedCatalog(catalog([entry]))
    if (!('workbenches' in validated)) throw new Error('expected a v2 catalog')
    expect(validated.workbenches[0]?.id).toBe('gaia/starter')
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


function v3CatalogEntry(overrides: Record<string, unknown> = {}) {
  return {
    id: 'gaia/starter',
    name: { zh: 'GAIA 快速开始', en: 'GAIA Starter' },
    description: { zh: '示例声明式应用', en: 'Sample declarative app' },
    kind: 'declarative',
    version: '1.0.0',
    shell: { minVersion: '0.1.0' },
    entry: { manifestUrl: 'https://dsh.mldong.com/dsh-app-center/apps/gaia-starter/1.0.0/manifest.json' },
    assets: {
      icon: 'https://dsh.mldong.com/dsh-app-center/assets/icon.png',
      cover: 'https://dsh.mldong.com/dsh-app-center/assets/cover.png',
    },
    channels: ['stable'],
    category: 'efficiency',
    license: 'MIT',
    publisher: { name: 'GAIA', url: 'https://dsh.mldong.com/' },
    ...overrides,
  }
}

function v3Catalog(apps: Array<Record<string, unknown>>) {
  return {
    schemaVersion: 3,
    kind: 'catalog',
    categories: [{ id: 'efficiency', name: { zh: '效率', en: 'Efficiency' } }],
    apps,
  }
}

function uiSpec(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    page: {
      type: 'dashboard',
      title: 'GAIA 快速开始',
      subtitle: '示例声明式页面',
      sections: [
        { type: 'text', text: '欢迎使用 GAIA 智能体。' },
        {
          type: 'checklist',
          id: 'starter-checklist',
          title: '常用入口检查清单',
          storageKey: 'gaia-starter-checklist.v2',
          items: [
            { id: 'explore', title: '浏览应用中心', detail: '查看目录与详情。' },
            { id: 'session', title: '开始一段会话', detail: '向智能体描述任务。' },
          ],
        },
        { type: 'link', label: '打开 GAIA 门户', url: 'https://dsh.mldong.com/' },
      ],
    },
    ...overrides,
  }
}

function manifestFor(ui: unknown, overrides: Record<string, unknown> = {}) {
  const bytes = Buffer.from(JSON.stringify(ui), 'utf8')
  return {
    schemaVersion: 3,
    id: 'gaia/starter',
    version: '1.0.0',
    kind: 'declarative',
    shell: { minVersion: '0.1.0' },
    ui: {
      specUrl: 'https://dsh.mldong.com/dsh-app-center/apps/gaia-starter/1.0.0/ui.json',
      specSha256: createHash('sha256').update(bytes).digest('hex'),
    },
    permissions: [{ id: 'tenant:current', scope: 'tenant' }],
    capabilities: [],
    aiTools: [],
    channels: ['stable'],
    ...overrides,
  }
}

describe('schema v3 app catalog and declarative spec', () => {
  it('accepts a v3 declarative app and rejects invalid entries', () => {
    const input = v3Catalog([v3CatalogEntry()])
    const value = validatePublishedCatalog(input)
    expect(value).toEqual(input)
    expect(value).not.toBe(input)
    for (const override of [
      { id: 'Bad/Starter' },
      { kind: 'unknown' },
      { version: 'not-a-version' },
      { shell: { minVersion: '2.0.0', maxVersion: '1.0.0' } },
      { entry: { manifestUrl: 'http://dsh.mldong.com/manifest.json' } },
      { assets: { icon: 'http://dsh.mldong.com/icon.png' } },
      { category: 'missing' },
    ]) {
      expect(() => validatePublishedCatalog(v3Catalog([v3CatalogEntry(override)]))).toThrow()
    }
    expect(() => validatePublishedCatalog(v3Catalog([v3CatalogEntry(), v3CatalogEntry()]))).toThrow()
  })

  it('compares shell versions including prereleases', () => {
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('1.0.0', '1.0.0-beta.1')).toBe(1)
    expect(compareVersions('1.0.0-beta.2', '1.0.0-beta.1')).toBe(1)
    expect(isShellCompatible({ minVersion: '0.1.0' }, '0.1.0')).toBe(true)
    expect(isShellCompatible({ minVersion: '0.2.0' }, '0.1.0')).toBe(false)
    expect(isShellCompatible({ maxVersion: '0.0.9' }, '0.1.0')).toBe(false)
    expect(isShellCompatible({ minVersion: '0.1.0' }, 'invalid')).toBe(false)
  })

  it('validates manifest identity, tool naming, and shell compatibility', () => {
    const ui = uiSpec()
    const manifest = manifestFor(ui)
    expect(validatePublishedManifest(manifest, { entry: v3CatalogEntry(), shellVersion: '0.1.0' })).toEqual(manifest)
    expect(() => validatePublishedManifest(manifestFor(ui, { version: '2.0.0' }), { entry: v3CatalogEntry() })).toThrow('does not match')
    expect(() => validatePublishedManifest(manifestFor(ui, { shell: { minVersion: '0.2.0' } }), { entry: v3CatalogEntry(), shellVersion: '0.1.0' })).toThrow('版本过低')
    expect(() => validatePublishedManifest(manifestFor(ui, {
      aiTools: [{ id: 'getProgress', name: 'wrong.tool', description: '读取进度', inputSchema: {}, outputSchema: {}, sideEffect: 'read', approval: 'none' }],
    }), { entry: v3CatalogEntry() })).toThrow('appId.toolId')
    expect(validatePublishedManifest(manifestFor(ui, {
      aiTools: [{ id: 'getProgress', name: 'gaia.starter.getProgress', description: '读取进度', inputSchema: {}, outputSchema: {}, sideEffect: 'read', approval: 'none' }],
    }), { entry: v3CatalogEntry() }).aiTools).toHaveLength(1)
  })

  it('validates dashboard, list, and form declarative pages', () => {
    expect(validateDeclarativeUi(uiSpec())).toEqual(uiSpec())
    expect(validateDeclarativeUi({
      schemaVersion: 1,
      page: { type: 'list', columns: [{ key: 'name', label: '名称' }], items: [{ name: '项目 A' }] },
    }).page.type).toBe('list')
    expect(validateDeclarativeUi({
      schemaVersion: 1,
      page: {
        type: 'form',
        storageKey: 'gaia-starter-form.v1',
        fields: [
          { name: 'name', label: '名称', type: 'text' },
          { name: 'level', label: '级别', type: 'select', options: [{ label: '高', value: 'high' }] },
          { name: 'done', label: '完成', type: 'checkbox' },
        ],
      },
    }).page.type).toBe('form')
    expect(() => validateDeclarativeUi({ schemaVersion: 1, page: { type: 'dashboard', sections: [{ type: 'iframe', url: 'https://example.test/' }] } })).toThrow('Unsupported declarative component')
    expect(() => validateDeclarativeUi({ schemaVersion: 1, page: { type: 'dashboard', sections: [{ type: 'actions', items: [{ type: 'callBridge', label: 'x', key: 'k' }] }] } })).toThrow('Unsupported declarative action')
    expect(() => validateDeclarativeUi({ schemaVersion: 1, page: { type: 'dashboard', sections: [{ type: 'checklist', id: 'c', storageKey: 'bad key', items: [{ id: 'a', title: 'A' }] }] } })).toThrow('Invalid declarative checklist')
  })

  it('fetches, verifies, caches and falls back for declarative bundles', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-declarative-'))
    temporaryDirectories.push(root)
    const ui = uiSpec()
    const manifest = manifestFor(ui)
    const responses = new Map<string, Response>([
      [v3CatalogEntry().entry.manifestUrl, Response.json(manifest)],
      [manifest.ui.specUrl, new Response(JSON.stringify(ui), { status: 200, headers: { 'content-type': 'application/json' } })],
    ])
    let calls = 0
    const fetchImpl = async (url: string) => {
      calls++
      const response = responses.get(url)
      if (!response) throw new Error('unexpected url')
      return response.clone()
    }
    const reader = createDeclarativeReader({
      fetch: fetchImpl,
      cacheRoot: root,
      getCatalog: async () => v3Catalog([v3CatalogEntry()]),
      shellVersion: '0.1.0',
    })
    const bundle = await reader.readBundle('gaia/starter')
    expect(bundle.manifest.id).toBe('gaia/starter')
    expect(bundle.ui.page.type).toBe('dashboard')
    expect(calls).toBe(2)
    await reader.readBundle('gaia/starter')
    expect(calls).toBe(2)

    const cachedReader = createDeclarativeReader({
      fetch: async () => { throw new Error('offline') },
      cacheRoot: root,
      getCatalog: async () => v3Catalog([v3CatalogEntry()]),
      shellVersion: '0.1.0',
    })
    expect((await cachedReader.readBundle('gaia/starter')).manifest.version).toBe('1.0.0')

    const tamperedUi = uiSpec()
    const tamperedManifest = manifestFor(tamperedUi)
    tamperedManifest.ui.specSha256 = '0'.repeat(64)
    const tamperedReader = createDeclarativeReader({
      fetch: async url => url.endsWith('manifest.json') ? Response.json(tamperedManifest) : Response.json(tamperedUi),
      getCatalog: async () => v3Catalog([v3CatalogEntry()]),
      shellVersion: '0.1.0',
    })
    await expect(tamperedReader.readBundle('gaia/starter')).rejects.toThrow('integrity')
  })

  it('rejects incompatible shells and unsupported app kinds before fetching', async () => {
    let fetched = false
    const reader = createDeclarativeReader({
      fetch: async () => { fetched = true; return Response.json({}) },
      getCatalog: async () => v3Catalog([
        v3CatalogEntry({ shell: { minVersion: '0.2.0' } }),
        v3CatalogEntry({ id: 'gaia/remote', kind: 'remote-web', entry: { manifestUrl: 'https://dsh.mldong.com/manifest.json' } }),
      ]),
      shellVersion: '0.1.0',
    })
    await expect(reader.readBundle('gaia/starter')).rejects.toMatchObject({ status: 409 })
    await expect(reader.readBundle('gaia/remote')).rejects.toMatchObject({ status: 400 })
    expect(fetched).toBe(false)
  })
})
