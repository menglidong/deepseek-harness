import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  applyTenantDataDirEnvironment,
  defaultTenantProfilePaths,
  loadDesktopTenantProfile,
  parseTenantPublicKeys,
  resolveDesktopProtocolScheme,
  resolveTenantProfileDirectoryName,
  resolveTenantUpdateTarget,
  tenantFeedbackEnvironment,
  tenantIdentityEnvironment,
  tenantMobileRelayEnvironment,
  tenantProductNameEnvironment,
  tenantUsesInsecureHttp,
  tenantWorkbenchEnvironment,
  verifyTenantProfileBundle,
} from '../src/tenant-profile.ts'

const BASE_VERSION = '0.3.0-rc.4-base.2'
const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function tempDir(prefix: string): string {
  const root = mkdtempSync(join(tmpdir(), prefix))
  roots.push(root)
  return root
}

function keyPair(): { privateKey: KeyObject; publicBase64: string } {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const jwk = publicKey.export({ format: 'jwk' }) as { x?: string }
  const raw = Buffer.from(jwk.x ?? '', 'base64url')
  if (raw.length !== 32) throw new Error('unexpected Ed25519 public key length')
  return { privateKey, publicBase64: raw.toString('base64') }
}

function manifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    projectKey: 'acme',
    tenantId: '1001',
    projectNo: 'ACME',
    configVersion: 2,
    configHash: 'a'.repeat(64),
    baseCompatRange: '*',
    brand: {
      productName: 'Acme 助手',
      companyName: 'Acme 公司',
      appId: 'com.acme.harness',
      copyright: 'Copyright © 2026 Acme',
      protocol: { name: 'Acme', scheme: 'dsh' },
      dataDirs: { dshHomeDirName: '.acme', agentsHomeDirName: '.acme-agents' },
      links: { website: 'https://www.acme.com', docs: '', feedback: '', workbench: '' },
    },
    runtime: {
      origin: 'https://dsh.acme.com',
      baseURL: 'https://dsh.acme.com/anthropic',
      apiKeyRoute: true,
      apiKeyModels: ['deepseek-flash'],
      customProvider: false,
      telemetry: { disabled: true, endpoint: '' },
      webTools: 'disabled',
    },
    distribution: {
      mode: 'self-hosted',
      channel: 'stable',
      feedProjectKey: 'acme',
      policy: { forceVersion: null, title: '', detail: '' },
    },
    plugins: { mode: 'builtin', marketBundle: 'disabled', officialCatalog: 'keep' },
    files: ['tenant-profile.json', 'tenant.cordis.patch.yml'],
    ...overrides,
  }
}

function signedBundle(
  privateKey: KeyObject,
  manifestValue: unknown = manifest(),
  options: { keyId?: string; overlay?: string; extraFiles?: Record<string, string> } = {},
): { bundle: string; payloadJson: string; signature: string; sha256: string } {
  const payload: Record<string, string> = {
    'tenant-profile.json': JSON.stringify(manifestValue, null, 2),
    'tenant.cordis.patch.yml': options.overlay ?? '# generated overlay\n- id: llm-deepseek\n  disabled: true\n',
    ...options.extraFiles,
  }
  const payloadJson = JSON.stringify(payload, null, 2)
  const digest = createHash('sha256').update(payloadJson, 'utf8').digest()
  const sha256 = digest.toString('hex')
  const signature = `ed25519:${options.keyId ?? 'test-key'}:${sign(null, digest, privateKey).toString('base64')}`
  return {
    bundle: JSON.stringify({ schemaVersion: 1, algorithm: 'ed25519', sha256, signature, payloadJson }, null, 2),
    payloadJson,
    signature,
    sha256,
  }
}

describe('desktop tenant profile', () => {
  it('loads a signed profile from the packaged resource key map and derives update endpoints', () => {
    const { privateKey, publicBase64 } = keyPair()
    const profileDir = tempDir('dsh-tenant-profile-')
    const resources = tempDir('dsh-tenant-resources-')
    const userData = tempDir('dsh-tenant-userdata-')
    writeFileSync(join(profileDir, 'acme.json'), signedBundle(privateKey).bundle)
    writeFileSync(join(resources, 'tenant-public-keys.json'), JSON.stringify({ 'test-key': publicBase64 }))
    const loaded = loadDesktopTenantProfile({
      env: { DSH_TENANT_PROFILE: join(profileDir, 'acme.json') },
      resourcesPath: resources,
      userDataPath: userData,
      appVersion: BASE_VERSION,
      packaged: true,
      platform: 'win32',
      arch: 'x64',
    })
    expect(loaded).toBeDefined()
    expect(loaded?.manifest.projectKey).toBe('acme')
    expect(loaded?.manifest.brand.protocol).toEqual({ name: 'Acme', scheme: 'dsh' })
    expect(resolveDesktopProtocolScheme(loaded)).toBe('dsh')
    expect(resolveDesktopProtocolScheme(undefined)).toBe('gaia')
    expect(loaded?.manifest.runtime.origin).toBe('https://dsh.acme.com')
    expect(tenantUsesInsecureHttp(loaded)).toBe(false)
    expect(loaded?.update).toEqual({
      enabled: true,
      feedUrl: 'https://dsh.acme.com/dsh-desk/feeds/acme/win-x64/',
      channel: 'stable',
      policyOrigin: 'https://dsh.acme.com',
      projectKey: 'acme',
    })
    expect(loaded?.profilePath).toBe(join(profileDir, 'acme.json'))
    expect(readFileSync(loaded!.overlayPath, 'utf8')).toContain('- id: llm-deepseek')
    expect(tenantFeedbackEnvironment(loaded)).toEqual({ DSH_TENANT_FEEDBACK_ENABLED: 'true' })
    expect(tenantWorkbenchEnvironment(loaded)).toEqual({})
    expect(tenantProductNameEnvironment(loaded)).toEqual({ DSH_TENANT_PRODUCT_NAME: 'Acme 助手' })
    expect(tenantIdentityEnvironment(loaded)).toEqual({ DSH_TENANT_ID: '1001', DSH_TENANT_PROJECT_KEY: 'acme' })
  })

  it('loads and materializes the optional signed tenant.modules.json selection', () => {
    const { privateKey, publicBase64 } = keyPair()
    const profileDir = tempDir('dsh-tenant-profile-')
    const resources = tempDir('dsh-tenant-resources-')
    const userData = tempDir('dsh-tenant-userdata-')
    const modules = {
      schemaVersion: 1,
      enabledBundles: ['@deepseek-ai/dsh-timeline', '@deepseek-ai/dsh-session-auto-resume'],
      disabledHostRows: ['remote-config', 'token-usage'],
      modules: [
        { id: 'host:remote-config', enabled: false },
        { id: 'bundle:@deepseek-ai/dsh-timeline', enabled: true },
      ],
    }
    const bundle = signedBundle(privateKey, manifest({
      files: ['tenant-profile.json', 'tenant.cordis.patch.yml', 'tenant.modules.json'],
    }), { extraFiles: { 'tenant.modules.json': JSON.stringify(modules, null, 2) } })
    writeFileSync(join(profileDir, 'acme.json'), bundle.bundle)
    writeFileSync(join(resources, 'tenant-public-keys.json'), JSON.stringify({ 'test-key': publicBase64 }))
    const loaded = loadDesktopTenantProfile({
      env: { DSH_TENANT_PROFILE: join(profileDir, 'acme.json') },
      resourcesPath: resources,
      userDataPath: userData,
      appVersion: BASE_VERSION,
      packaged: true,
      platform: 'win32',
      arch: 'x64',
    })
    expect(loaded?.modules).toEqual(modules)
    expect(loaded?.modulesPath).toBe(join(userData, 'tenant', 'tenant.modules.json'))
    expect(JSON.parse(readFileSync(loaded!.modulesPath!, 'utf8'))).toEqual(modules)
  })

  it('rejects malformed tenant.modules.json inside a signed bundle', () => {
    const { privateKey, publicBase64 } = keyPair()
    const keys = new Map([['test-key', parseTenantPublicKeys(JSON.stringify({ 'test-key': publicBase64 })).get('test-key')!]])
    const files = ['tenant-profile.json', 'tenant.cordis.patch.yml', 'tenant.modules.json']
    const badSchemas: Record<string, unknown>[] = [
      { schemaVersion: 2, enabledBundles: [], disabledHostRows: [], modules: [] },
      { schemaVersion: 1, enabledBundles: ['../evil'], disabledHostRows: [], modules: [] },
      { schemaVersion: 1, enabledBundles: ['@deepseek-ai/dsh-timeline', '@deepseek-ai/dsh-timeline'], disabledHostRows: [], modules: [] },
      { schemaVersion: 1, enabledBundles: [], disabledHostRows: ['bad/row'], modules: [] },
      { schemaVersion: 1, enabledBundles: [], disabledHostRows: [], modules: [{ id: 'host:x', enabled: 'yes' }] },
      { schemaVersion: 1, enabledBundles: [], disabledHostRows: [], modules: [], extra: true },
    ]
    for (const value of badSchemas) {
      const bundle = signedBundle(privateKey, manifest({ files }), {
        extraFiles: { 'tenant.modules.json': JSON.stringify(value) },
      })
      expect(() => verifyTenantProfileBundle(bundle.bundle, keys, BASE_VERSION)).toThrow(/tenant\.modules\.json/u)
    }
    const notJson = signedBundle(privateKey, manifest({ files }), { extraFiles: { 'tenant.modules.json': '{oops' } })
    expect(() => verifyTenantProfileBundle(notJson.bundle, keys, BASE_VERSION))
      .toThrow(/tenant\.modules\.json inside bundle is not valid JSON/u)
  })

  it('leaves modulesPath undefined for two-file bundles', () => {
    const { privateKey, publicBase64 } = keyPair()
    const profileDir = tempDir('dsh-tenant-profile-')
    const resources = tempDir('dsh-tenant-resources-')
    const userData = tempDir('dsh-tenant-userdata-')
    writeFileSync(join(profileDir, 'acme.json'), signedBundle(privateKey).bundle)
    writeFileSync(join(resources, 'tenant-public-keys.json'), JSON.stringify({ 'test-key': publicBase64 }))
    const loaded = loadDesktopTenantProfile({
      env: { DSH_TENANT_PROFILE: join(profileDir, 'acme.json') },
      resourcesPath: resources,
      userDataPath: userData,
      appVersion: BASE_VERSION,
      packaged: true,
      platform: 'win32',
      arch: 'x64',
    })
    expect(loaded?.modules).toBeUndefined()
    expect(loaded?.modulesPath).toBeUndefined()
  })

  it('loads a signed profile with a plain HTTP intranet gateway and HTTP update feed', () => {
    const { privateKey, publicBase64 } = keyPair()
    const profileDir = tempDir('dsh-tenant-profile-')
    const resources = tempDir('dsh-tenant-resources-')
    const userData = tempDir('dsh-tenant-userdata-')
    const base = manifest()
    const origin = 'http://192.168.1.160:18120'
    const bundle = signedBundle(privateKey, {
      ...base,
      runtime: { ...(base.runtime as Record<string, unknown>), origin, baseURL: `${origin}/anthropic` },
      distribution: { ...(base.distribution as Record<string, unknown>), feedOrigin: origin },
    })
    writeFileSync(join(profileDir, 'acme.json'), bundle.bundle)
    writeFileSync(join(resources, 'tenant-public-keys.json'), JSON.stringify({ 'test-key': publicBase64 }))
    const loaded = loadDesktopTenantProfile({
      env: { DSH_TENANT_PROFILE: join(profileDir, 'acme.json') },
      resourcesPath: resources,
      userDataPath: userData,
      appVersion: BASE_VERSION,
      packaged: true,
      platform: 'win32',
      arch: 'x64',
    })
    expect(loaded?.manifest.runtime).toMatchObject({ origin, baseURL: `${origin}/anthropic` })
    expect(loaded?.update).toEqual({
      enabled: true,
      feedUrl: `${origin}/dsh-desk/feeds/acme/win-x64/`,
      channel: 'stable',
      policyOrigin: origin,
      projectKey: 'acme',
    })
    expect(tenantUsesInsecureHttp(loaded)).toBe(true)
    expect(tenantUsesInsecureHttp(undefined)).toBe(false)
  })

  it.each(['ftp://dsh.acme.com', 'http://user:pass@dsh.acme.com', 'http://dsh.acme.com/path'])(
    'rejects a signed tenant origin that is not a pure HTTP(S) origin: %s',
    (origin) => {
      const { privateKey, publicBase64 } = keyPair()
      const keys = new Map([['test-key', parseTenantPublicKeys(JSON.stringify({ 'test-key': publicBase64 })).get('test-key')!]])
      const base = manifest()
      const bundle = signedBundle(privateKey, {
        ...base,
        runtime: { ...(base.runtime as Record<string, unknown>), origin },
      })
      expect(() => verifyTenantProfileBundle(bundle.bundle, keys, BASE_VERSION)).toThrow(/HTTP\(S\) origin/u)
    },
  )

  it('exposes tenant feedback settings as host environment overrides', () => {
    const { privateKey, publicBase64 } = keyPair()
    const profileDir = tempDir('dsh-tenant-profile-')
    const resources = tempDir('dsh-tenant-resources-')
    const userData = tempDir('dsh-tenant-userdata-')
    const base = manifest()
    const brand = base.brand as Record<string, unknown>
    const custom = {
      ...base,
      brand: {
        ...brand,
        feedbackEnabled: false,
        links: { website: '', docs: '', feedback: 'https://dsh.acme.com/feedback', workbench: 'https://dsh.mldong.com/' },
      },
    }
    writeFileSync(join(profileDir, 'acme.json'), signedBundle(privateKey, custom).bundle)
    writeFileSync(join(resources, 'tenant-public-keys.json'), JSON.stringify({ 'test-key': publicBase64 }))
    const loaded = loadDesktopTenantProfile({
      env: { DSH_TENANT_PROFILE: join(profileDir, 'acme.json') },
      resourcesPath: resources,
      userDataPath: userData,
      appVersion: BASE_VERSION,
      packaged: true,
      platform: 'win32',
      arch: 'x64',
    })
    expect(loaded?.manifest.brand.feedbackEnabled).toBe(false)
    expect(loaded?.manifest.brand.links?.feedback).toBe('https://dsh.acme.com/feedback')
    expect(tenantFeedbackEnvironment(loaded)).toEqual({
      DSH_TENANT_FEEDBACK_ENABLED: 'false',
      DSH_TENANT_FEEDBACK_URL: 'https://dsh.acme.com/feedback',
    })
    expect(tenantWorkbenchEnvironment(loaded)).toEqual({ DSH_TENANT_WORKBENCH_URL: 'https://dsh.mldong.com/' })
    expect(tenantFeedbackEnvironment(undefined)).toEqual({})
    expect(tenantWorkbenchEnvironment(undefined)).toEqual({})
    expect(tenantProductNameEnvironment(loaded)).toEqual({ DSH_TENANT_PRODUCT_NAME: 'Acme 助手' })
    expect(tenantProductNameEnvironment(undefined)).toEqual({})
    expect(tenantIdentityEnvironment(loaded)).toEqual({ DSH_TENANT_ID: '1001', DSH_TENANT_PROJECT_KEY: 'acme' })
    expect(tenantIdentityEnvironment(undefined)).toEqual({})
  })

  it('parses tenant mobile relay bootstrap and passes it to the Host environment', () => {
    const { privateKey, publicBase64 } = keyPair()
    const profileDir = tempDir('dsh-tenant-profile-')
    const resources = tempDir('dsh-tenant-resources-')
    const userData = tempDir('dsh-tenant-userdata-')
    const custom = manifest({
      mobile: {
        relayUrl: 'https://dsh-gateway.mldong.com/relay',
        registerSecret: '0123456789abcdef0123456789abcdef',
        enabled: false,
      },
    })
    writeFileSync(join(profileDir, 'acme.json'), signedBundle(privateKey, custom).bundle)
    writeFileSync(join(resources, 'tenant-public-keys.json'), JSON.stringify({ 'test-key': publicBase64 }))
    const loaded = loadDesktopTenantProfile({
      env: { DSH_TENANT_PROFILE: join(profileDir, 'acme.json') },
      resourcesPath: resources,
      userDataPath: userData,
      appVersion: BASE_VERSION,
      packaged: true,
      platform: 'win32',
      arch: 'x64',
    })
    expect(loaded?.manifest.mobile).toEqual({
      relayUrl: 'https://dsh-gateway.mldong.com/relay',
      registerSecret: '0123456789abcdef0123456789abcdef',
      enabled: false,
    })
    expect(tenantMobileRelayEnvironment(loaded)).toEqual({
      DSH_TENANT_MOBILE_RELAY_URL: 'https://dsh-gateway.mldong.com/relay',
      DSH_TENANT_MOBILE_RELAY_SECRET: '0123456789abcdef0123456789abcdef',
      DSH_TENANT_MOBILE_RELAY_ENABLED: '0',
    })
    expect(tenantMobileRelayEnvironment(undefined)).toEqual({})
  })

  it('applies tenant data directory names only when DSH paths are unset', () => {
    const { privateKey, publicBase64 } = keyPair()
    const profileDir = tempDir('dsh-tenant-profile-')
    const resources = tempDir('dsh-tenant-resources-')
    const userData = tempDir('dsh-tenant-userdata-')
    writeFileSync(join(profileDir, 'acme.json'), signedBundle(privateKey).bundle)
    writeFileSync(join(resources, 'tenant-public-keys.json'), JSON.stringify({ 'test-key': publicBase64 }))
    const loaded = loadDesktopTenantProfile({
      env: { DSH_TENANT_PROFILE: join(profileDir, 'acme.json') },
      resourcesPath: resources,
      userDataPath: userData,
      appVersion: BASE_VERSION,
      packaged: true,
      platform: 'win32',
      arch: 'x64',
    })
    expect(loaded?.manifest.brand.dataDirs).toEqual({ dshHomeDirName: '.acme', agentsHomeDirName: '.acme-agents' })
    const env: NodeJS.ProcessEnv = { DSH_HOME: '  ', DSH_AGENTS_HOME: 'C:\\custom-agents' }
    applyTenantDataDirEnvironment(loaded, env)
    expect(env.DSH_HOME).toBe(join(homedir(), '.acme'))
    expect(env.DSH_AGENTS_HOME).toBe('C:\\custom-agents')
    const fresh: NodeJS.ProcessEnv = {}
    applyTenantDataDirEnvironment(loaded, fresh)
    expect(fresh.DSH_HOME).toBe(join(homedir(), '.acme'))
    expect(fresh.DSH_AGENTS_HOME).toBe(join(homedir(), '.acme-agents'))
  })

  it('uses distribution.feedOrigin for the feed while keeping policy on the runtime origin', () => {
    const { privateKey, publicBase64 } = keyPair()
    const profileDir = tempDir('dsh-tenant-profile-')
    const resources = tempDir('dsh-tenant-resources-')
    const userData = tempDir('dsh-tenant-userdata-')
    const bundle = signedBundle(privateKey, manifest({
      distribution: {
        mode: 'public-feed',
        channel: 'nightly',
        feedProjectKey: 'acme',
        feedOrigin: 'https://cdn.acme.com',
        policy: { forceVersion: null, title: '', detail: '' },
      },
    }))
    writeFileSync(join(profileDir, 'tenant-profile.json'), bundle.bundle)
    writeFileSync(join(resources, 'tenant-public-keys.json'), JSON.stringify({ 'test-key': publicBase64 }))
    const loaded = loadDesktopTenantProfile({
      env: { DSH_TENANT_PROFILE: profileDir },
      resourcesPath: resources,
      userDataPath: userData,
      appVersion: BASE_VERSION,
      packaged: true,
      platform: 'darwin',
      arch: 'arm64',
    })
    expect(loaded?.update).toEqual({
      enabled: true,
      feedUrl: 'https://cdn.acme.com/dsh-desk/feeds/acme/mac-arm64/',
      channel: 'nightly',
      policyOrigin: 'https://dsh.acme.com',
      projectKey: 'acme',
    })
  })

  it('keeps legacy GAIA feed and policy paths when feedProjectKey is absent', () => {
    const { privateKey, publicBase64 } = keyPair()
    const profileDir = tempDir('dsh-tenant-profile-')
    const resources = tempDir('dsh-tenant-resources-')
    const userData = tempDir('dsh-tenant-userdata-')
    const legacyDistribution = { mode: 'self-hosted', channel: 'stable' }
    const bundle = signedBundle(privateKey, manifest({ distribution: legacyDistribution }))
    writeFileSync(join(profileDir, 'tenant-profile.json'), bundle.bundle)
    writeFileSync(join(resources, 'tenant-public-keys.json'), JSON.stringify({ 'test-key': publicBase64 }))
    const loaded = loadDesktopTenantProfile({
      env: { DSH_TENANT_PROFILE: profileDir },
      resourcesPath: resources,
      userDataPath: userData,
      appVersion: BASE_VERSION,
      packaged: true,
      platform: 'win32',
      arch: 'x64',
    })
    expect(loaded?.update).toEqual({
      enabled: true,
      feedUrl: 'https://dsh.acme.com/dsh-desk/feeds/win-x64/',
      channel: 'stable',
      policyOrigin: 'https://dsh.acme.com',
    })
  })

  it('disables updates for offline distribution profiles', () => {
    const { privateKey, publicBase64 } = keyPair()
    const profileDir = tempDir('dsh-tenant-profile-')
    const resources = tempDir('dsh-tenant-resources-')
    const userData = tempDir('dsh-tenant-userdata-')
    const bundle = signedBundle(privateKey, manifest({
      distribution: { mode: 'offline', channel: 'stable', policy: { forceVersion: null, title: '', detail: '' } },
    }))
    writeFileSync(join(profileDir, 'tenant-profile.json'), bundle.bundle)
    writeFileSync(join(resources, 'tenant-public-keys.json'), JSON.stringify({ 'test-key': publicBase64 }))
    const loaded = loadDesktopTenantProfile({
      env: { DSH_TENANT_PROFILE: profileDir },
      resourcesPath: resources,
      userDataPath: userData,
      appVersion: BASE_VERSION,
      packaged: true,
      platform: 'win32',
      arch: 'x64',
    })
    expect(loaded?.update).toEqual({ enabled: false, channel: 'stable' })
  })

  it('keeps legacy bases without embedded tenant keys running', () => {
    const resources = tempDir('dsh-tenant-resources-')
    const userData = tempDir('dsh-tenant-userdata-')
    expect(loadDesktopTenantProfile({
      env: {}, resourcesPath: resources, userDataPath: userData, appVersion: BASE_VERSION, packaged: true, platform: 'win32', arch: 'x64',
    })).toBeUndefined()
  })

  it('refuses a missing profile when tenant verification keys are embedded', () => {
    const { publicBase64 } = keyPair()
    const resources = tempDir('dsh-tenant-resources-')
    const userData = tempDir('dsh-tenant-userdata-')
    const programData = tempDir('dsh-tenant-programdata-')
    const appData = tempDir('dsh-tenant-appdata-')
    writeFileSync(join(resources, 'tenant-public-keys.json'), JSON.stringify({ 'test-key': publicBase64 }))
    expect(() => loadDesktopTenantProfile({
      env: { ProgramData: programData, APPDATA: appData },
      resourcesPath: resources,
      userDataPath: userData,
      appVersion: BASE_VERSION,
      packaged: true,
      platform: 'win32',
      arch: 'x64',
    })).toThrow(/required/u)
  })

  it('seeds a clean install from the bundled signed profile into the stable user directory', () => {
    const { privateKey, publicBase64 } = keyPair()
    const resources = tempDir('dsh-tenant-resources-')
    const userData = tempDir('dsh-tenant-userdata-')
    const programData = tempDir('dsh-tenant-programdata-')
    const appData = tempDir('dsh-tenant-appdata-')
    const bundled = signedBundle(privateKey, manifest({ configVersion: 2 }))
    const replacement = signedBundle(privateKey, manifest({ configVersion: 3 }))
    writeFileSync(join(resources, 'tenant-public-keys.json'), JSON.stringify({ 'test-key': publicBase64 }))
    writeFileSync(join(resources, 'tenant-profile.json'), bundled.bundle)
    const env = { ProgramData: programData, APPDATA: appData }
    const loaded = loadDesktopTenantProfile({
      env, resourcesPath: resources, userDataPath: userData, appVersion: BASE_VERSION, packaged: true, platform: 'win32', arch: 'x64',
    })
    const stable = join(appData, 'gaia-dsh', 'tenant-profile.json')
    expect(loaded?.profilePath).toBe(stable)
    expect(loaded?.manifest.configVersion).toBe(2)
    expect(readFileSync(stable, 'utf8')).toBe(bundled.bundle)

    writeFileSync(stable, replacement.bundle)
    const reloaded = loadDesktopTenantProfile({
      env, resourcesPath: resources, userDataPath: userData, appVersion: BASE_VERSION, packaged: true, platform: 'win32', arch: 'x64',
    })
    expect(reloaded?.profilePath).toBe(stable)
    expect(reloaded?.manifest.configVersion).toBe(3)
    expect(readFileSync(stable, 'utf8')).toBe(replacement.bundle)
  })

  it('isolates a branded bootstrap directory from an existing GAIA profile', () => {
    const { privateKey, publicBase64 } = keyPair()
    const resources = tempDir('dsh-tenant-resources-')
    const userData = tempDir('dsh-tenant-userdata-')
    const programData = tempDir('dsh-tenant-programdata-')
    const appData = tempDir('dsh-tenant-appdata-')
    const bundled = signedBundle(privateKey, manifest({ configVersion: 2 }))
    writeFileSync(join(resources, 'tenant-public-keys.json'), JSON.stringify({ 'test-key': publicBase64 }))
    writeFileSync(join(resources, 'tenant-profile.json'), bundled.bundle)
    const gaiaDir = join(appData, 'gaia-dsh')
    mkdirSync(gaiaDir, { recursive: true })
    const gaiaStable = join(gaiaDir, 'tenant-profile.json')
    writeFileSync(gaiaStable, 'gaia-profile-must-not-be-read')
    const loaded = loadDesktopTenantProfile({
      env: { ProgramData: programData, APPDATA: appData },
      resourcesPath: resources,
      userDataPath: userData,
      appVersion: BASE_VERSION,
      packaged: true,
      platform: 'win32',
      arch: 'x64',
      profileDirName: 'acme-dsh',
    })
    const stable = join(appData, 'acme-dsh', 'tenant-profile.json')
    expect(loaded?.profilePath).toBe(stable)
    expect(loaded?.manifest.configVersion).toBe(2)
    expect(readFileSync(stable, 'utf8')).toBe(bundled.bundle)
    expect(readFileSync(gaiaStable, 'utf8')).toBe('gaia-profile-must-not-be-read')
  })

  it('upgrades a branded bootstrap profile when the embedded signed bundle has a newer configVersion', () => {
    const { privateKey, publicBase64 } = keyPair()
    const resources = tempDir('dsh-tenant-resources-')
    const userData = tempDir('dsh-tenant-userdata-')
    const programData = tempDir('dsh-tenant-programdata-')
    const appData = tempDir('dsh-tenant-appdata-')
    const stale = signedBundle(privateKey, manifest({ configVersion: 3 }))
    const bundled = signedBundle(privateKey, manifest({ configVersion: 4 }))
    writeFileSync(join(resources, 'tenant-public-keys.json'), JSON.stringify({ 'test-key': publicBase64 }))
    writeFileSync(join(resources, 'tenant-profile.json'), bundled.bundle)
    const stable = join(appData, 'acme-dsh', 'tenant-profile.json')
    mkdirSync(join(appData, 'acme-dsh'), { recursive: true })
    writeFileSync(stable, stale.bundle)
    const env = { ProgramData: programData, APPDATA: appData }
    const loaded = loadDesktopTenantProfile({
      env, resourcesPath: resources, userDataPath: userData, appVersion: BASE_VERSION, packaged: true, platform: 'win32', arch: 'x64',
      profileDirName: 'acme-dsh',
    })
    expect(loaded?.manifest.configVersion).toBe(4)
    expect(readFileSync(stable, 'utf8')).toBe(bundled.bundle)

    const newer = signedBundle(privateKey, manifest({ configVersion: 5, tenantId: 'tenant-custom' }))
    writeFileSync(stable, newer.bundle)
    const kept = loadDesktopTenantProfile({
      env, resourcesPath: resources, userDataPath: userData, appVersion: BASE_VERSION, packaged: true, platform: 'win32', arch: 'x64',
      profileDirName: 'acme-dsh',
    })
    expect(kept?.manifest.configVersion).toBe(5)
    expect(kept?.manifest.tenantId).toBe('tenant-custom')
    expect(readFileSync(stable, 'utf8')).toBe(newer.bundle)
  })

  it('replaces an obsolete bundled default on upgrade while preserving custom stable profiles', () => {
    const { privateKey, publicBase64 } = keyPair()
    const resources = tempDir('dsh-tenant-resources-')
    const userData = tempDir('dsh-tenant-userdata-')
    const programData = tempDir('dsh-tenant-programdata-')
    const appData = tempDir('dsh-tenant-appdata-')
    const obsolete = signedBundle(privateKey, manifest({ configVersion: 2 }))
    const bundled = signedBundle(privateKey, manifest({ configVersion: 3 }))
    const custom = signedBundle(privateKey, manifest({ configVersion: 4, tenantId: 'custom' }))
    const obsoleteHash = createHash('sha256').update(obsolete.bundle, 'utf8').digest('hex')
    writeFileSync(join(resources, 'tenant-public-keys.json'), JSON.stringify({ 'test-key': publicBase64 }))
    writeFileSync(join(resources, 'tenant-profile.json'), bundled.bundle)
    const env = { ProgramData: programData, APPDATA: appData }
    const stable = join(appData, 'gaia-dsh', 'tenant-profile.json')
    mkdirSync(join(appData, 'gaia-dsh'), { recursive: true })
    writeFileSync(stable, obsolete.bundle)
    const loaded = loadDesktopTenantProfile({
      env, resourcesPath: resources, userDataPath: userData, appVersion: BASE_VERSION, packaged: true, platform: 'win32', arch: 'x64',
      obsoleteBundledProfileHashes: [obsoleteHash],
    })
    expect(loaded?.manifest.configVersion).toBe(3)
    expect(readFileSync(stable, 'utf8')).toBe(bundled.bundle)

    writeFileSync(stable, custom.bundle)
    const customLoaded = loadDesktopTenantProfile({
      env, resourcesPath: resources, userDataPath: userData, appVersion: BASE_VERSION, packaged: true, platform: 'win32', arch: 'x64',
      obsoleteBundledProfileHashes: [obsoleteHash],
    })
    expect(customLoaded?.manifest.configVersion).toBe(4)
    expect(customLoaded?.manifest.tenantId).toBe('custom')
    expect(readFileSync(stable, 'utf8')).toBe(custom.bundle)
  })

  it('rejects a tampered bundled profile without seeding the stable directory', () => {
    const { privateKey, publicBase64 } = keyPair()
    const resources = tempDir('dsh-tenant-resources-')
    const userData = tempDir('dsh-tenant-userdata-')
    const programData = tempDir('dsh-tenant-programdata-')
    const appData = tempDir('dsh-tenant-appdata-')
    const good = signedBundle(privateKey)
    writeFileSync(join(resources, 'tenant-public-keys.json'), JSON.stringify({ 'test-key': publicBase64 }))
    writeFileSync(join(resources, 'tenant-profile.json'), JSON.stringify({ ...JSON.parse(good.bundle), payloadJson: good.payloadJson.replace('Acme', 'Evil') }))
    expect(() => loadDesktopTenantProfile({
      env: { ProgramData: programData, APPDATA: appData },
      resourcesPath: resources,
      userDataPath: userData,
      appVersion: BASE_VERSION,
      packaged: true,
      platform: 'win32',
      arch: 'x64',
    })).toThrow(/digest/u)
    expect(existsSync(join(appData, 'gaia-dsh', 'tenant-profile.json'))).toBe(false)
  })

  it('rejects a tampered stable profile instead of falling back to the bundled default', () => {
    const { privateKey, publicBase64 } = keyPair()
    const resources = tempDir('dsh-tenant-resources-')
    const userData = tempDir('dsh-tenant-userdata-')
    const programData = tempDir('dsh-tenant-programdata-')
    const appData = tempDir('dsh-tenant-appdata-')
    const bundled = signedBundle(privateKey)
    const stable = join(appData, 'gaia-dsh', 'tenant-profile.json')
    mkdirSync(join(appData, 'gaia-dsh'), { recursive: true })
    writeFileSync(join(resources, 'tenant-public-keys.json'), JSON.stringify({ 'test-key': publicBase64 }))
    writeFileSync(join(resources, 'tenant-profile.json'), bundled.bundle)
    const tampered = JSON.stringify({ ...JSON.parse(bundled.bundle), signature: `ed25519:test-key:${Buffer.alloc(64).toString('base64')}` })
    writeFileSync(stable, tampered)
    expect(() => loadDesktopTenantProfile({
      env: { ProgramData: programData, APPDATA: appData },
      resourcesPath: resources,
      userDataPath: userData,
      appVersion: BASE_VERSION,
      packaged: true,
      platform: 'win32',
      arch: 'x64',
    })).toThrow(/verification failed/u)
    expect(readFileSync(stable, 'utf8')).toBe(tampered)
  })

  it('rejects tampered payloads, untrusted keys, incompatible versions, and undeclared fields', () => {
    const { privateKey, publicBase64 } = keyPair()
    const keys = new Map([['test-key', parseTenantPublicKeys(JSON.stringify({ 'test-key': publicBase64 })).get('test-key')!]])
    const good = signedBundle(privateKey)
    expect(verifyTenantProfileBundle(good.bundle, keys, BASE_VERSION).manifest.projectKey).toBe('acme')

    const tampered = JSON.stringify({ ...JSON.parse(good.bundle), payloadJson: good.payloadJson.replace('Acme', 'Evil') })
    expect(() => verifyTenantProfileBundle(tampered, keys, BASE_VERSION)).toThrow(/digest/u)

    const other = keyPair()
    const otherKeys = parseTenantPublicKeys(JSON.stringify({ 'test-key': other.publicBase64 }))
    expect(() => verifyTenantProfileBundle(good.bundle, otherKeys, BASE_VERSION)).toThrow(/verification failed/u)

    const incompatible = signedBundle(privateKey, manifest({ baseCompatRange: '>=0.4.0' }))
    expect(() => verifyTenantProfileBundle(incompatible.bundle, keys, BASE_VERSION)).toThrow(/requires base version/u)

    const undeclared = signedBundle(privateKey, { ...manifest(), script: 'evil' })
    expect(() => verifyTenantProfileBundle(undeclared.bundle, keys, BASE_VERSION)).toThrow(/unsupported tenant-profile\.json field/u)

    const unknownKey = signedBundle(privateKey, manifest(), { keyId: 'other-key' })
    expect(() => verifyTenantProfileBundle(unknownKey.bundle, keys, BASE_VERSION)).toThrow(/no trusted public key/u)
  })

  it('maps supported platforms and exposes stable profile paths', () => {
    expect(resolveTenantUpdateTarget('win32', 'x64')).toBe('win-x64')
    expect(resolveTenantUpdateTarget('darwin', 'arm64')).toBe('mac-arm64')
    expect(resolveTenantUpdateTarget('linux', 'x64')).toBe('linux-x64')
    expect(() => resolveTenantUpdateTarget('freebsd', 'x64')).toThrow(/unsupported target/u)
    expect(defaultTenantProfilePaths({ ProgramData: 'D:\\ProgramData', APPDATA: 'C:\\Users\\me\\AppData\\Roaming' }, 'win32')[0])
      .toBe('D:\\ProgramData\\gaia-dsh\\tenant-profile.json')
    expect(defaultTenantProfilePaths({ ProgramData: 'D:\\ProgramData', APPDATA: 'C:\\Users\\me\\AppData\\Roaming' }, 'win32', 'acme-dsh')[0])
      .toBe('D:\\ProgramData\\acme-dsh\\tenant-profile.json')
    expect(defaultTenantProfilePaths({}, 'linux', 'acme-dsh').every(path => path.includes('acme-dsh'))).toBe(true)
    expect(resolveTenantProfileDirectoryName(undefined)).toBe('gaia-dsh')
    expect(() => resolveTenantProfileDirectoryName('../shared')).toThrow(/profile directory name is invalid/u)
    expect(defaultTenantProfilePaths({}, 'linux').every(path => path.includes('gaia-dsh'))).toBe(true)
    expect(defaultTenantProfilePaths({}, 'darwin').every(path => path.includes('gaia-dsh'))).toBe(true)
    const root = tempDir('dsh-tenant-paths-')
    mkdirSync(join(root, 'gaia-dsh'), { recursive: true })
    expect(defaultTenantProfilePaths({ ProgramData: root, APPDATA: root }, 'win32').some(path => path.endsWith('tenant-profile.json'))).toBe(true)
  })
})
