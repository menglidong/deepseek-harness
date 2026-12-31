import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  brandIdentityFromProfile,
  brandedArtifactPrefix,
  brandedUserDataName,
  DEFAULT_DESKTOP_BRAND_IDENTITY,
  parseTenantProfileFromBundleText,
  renderInstallerBrandDefines,
  resolveDesktopBrandIdentity,
} from '../scripts/desktop-brand-identity.mjs'
import { createElectronBuilderConfig } from '../scripts/electron-builder-config.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '..', '..', '..')
const productVersion = JSON.parse(readFileSync(join(repoRoot, 'apps', 'desktop', 'package.json'), 'utf8')).version as string

function manifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    projectKey: 'acme',
    brand: {
      productName: 'Acme 助手',
      companyName: 'Acme 公司',
      appId: 'com.acme.harness',
      protocol: { name: 'Acme', scheme: 'acme' },
    },
    ...overrides,
  }
}

function bundleText(manifestValue: unknown = manifest()): string {
  const payloadJson = JSON.stringify({ 'tenant-profile.json': JSON.stringify(manifestValue, null, 2) })
  return JSON.stringify({
    schemaVersion: 1,
    algorithm: 'ed25519',
    sha256: '0'.repeat(64),
    signature: 'ed25519:acme-key:AAAA',
    payloadJson,
  }, null, 2)
}

function brandedEnv(manifestValue: unknown = manifest(), appId = 'com.acme.harness'): NodeJS.ProcessEnv {
  return {
    DSH_DESKTOP_APP_ID: appId,
    DSH_DESKTOP_UNSIGNED: '1',
    DSH_DESKTOP_AUTO_UPDATE_ENV: 'production',
    DSH_DESKTOP_MANDATORY_UPDATE_PROD_ORIGIN: 'https://policy.example.com',
    DSH_TENANT_BRANDED_IDENTITY: '1',
    DSH_TENANT_PUBLIC_KEYS: JSON.stringify({ 'acme-key': 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' }),
    DSH_TENANT_PROFILE_B64: Buffer.from(bundleText(manifestValue), 'utf8').toString('base64'),
  }
}

describe('desktop brand identity', () => {
  it('keeps the GAIA identity for base builds', () => {
    expect(resolveDesktopBrandIdentity({})).toEqual(DEFAULT_DESKTOP_BRAND_IDENTITY)
    expect(resolveDesktopBrandIdentity({ DSH_TENANT_BRANDED_IDENTITY: '0' })).toEqual(DEFAULT_DESKTOP_BRAND_IDENTITY)
    expect(DEFAULT_DESKTOP_BRAND_IDENTITY).toMatchObject({
      productName: 'GAIA',
      protocolName: 'GAIA',
      protocolScheme: 'gaia',
      userDataName: 'gaia-dsh-desktop',
      profileDirName: 'gaia-dsh',
      artifactPrefix: 'gaia',
      executableName: 'gaia',
    })
  })

  it('derives a distinct install identity from the signed profile', () => {
    const identity = resolveDesktopBrandIdentity(brandedEnv())
    expect(identity).toEqual({
      branded: true,
      appId: 'com.acme.harness',
      productName: 'Acme 助手',
      protocolName: 'Acme',
      protocolScheme: 'acme',
      protocolKey: 'Software\\Classes\\acme',
      userDataName: 'acme-dsh-desktop',
      profileDirName: 'acme-dsh',
      artifactPrefix: 'acme',
      executableName: 'acme',
    })
    expect(brandedArtifactPrefix('acme_test')).toBe('acme-test')
    expect(brandedUserDataName('acme_test')).toBe('acme-test-dsh-desktop')
    expect(parseTenantProfileFromBundleText(bundleText())).toEqual(manifest())
    expect(renderInstallerBrandDefines(identity)).toBe('!define DSH_PROTOCOL_KEY "Software\\Classes\\acme"\n')
  })

  it('rejects identities that would collide with GAIA or unsafe Windows names', () => {
    expect(() => resolveDesktopBrandIdentity({ DSH_TENANT_BRANDED_IDENTITY: 'yes' })).toThrow(/must be 0 or 1/u)
    expect(() => resolveDesktopBrandIdentity({ DSH_TENANT_BRANDED_IDENTITY: '1' })).toThrow(/requires DSH_TENANT_PROFILE_B64/u)
    expect(() => resolveDesktopBrandIdentity({ ...brandedEnv(), DSH_TENANT_PROFILE_B64: 'bad!' })).toThrow(/valid base64/u)
    const brand = (overrides: Record<string, unknown>) => ({
      ...manifest(), brand: { ...(manifest().brand as Record<string, unknown>), ...overrides },
    })
    expect(() => brandIdentityFromProfile(brand({ appId: undefined }))).toThrow(/brand\.appId must be/u)
    expect(() => brandIdentityFromProfile(brand({ appId: 'com.gaia.dsh' }))).toThrow(/must differ from GAIA/u)
    expect(() => brandIdentityFromProfile(brand({ protocol: { scheme: 'gaia' } }))).toThrow(/must differ from GAIA/u)
    expect(() => brandIdentityFromProfile(brand({ protocol: undefined }))).toThrow(/brand\.protocol\.scheme is required/u)
    expect(() => brandIdentityFromProfile(brand({ productName: 'GAIA' }))).toThrow(/must differ from GAIA/u)
    expect(() => brandIdentityFromProfile(brand({ productName: 'Acme/Bad' }))).toThrow(/unsafe for Windows/u)
    expect(() => brandIdentityFromProfile(manifest({ projectKey: 'gaia' }))).toThrow(/collides with the GAIA/u)
    expect(() => brandIdentityFromProfile(manifest({ projectKey: 42 }))).toThrow(/projectKey is invalid/u)
  })

  it('builds a branded electron-builder config while leaving GAIA defaults intact', () => {
    const config = createElectronBuilderConfig(brandedEnv(), 'win32', 'x64')
    expect(config).toMatchObject({
      appId: 'com.acme.harness',
      productName: 'Acme 助手',
      protocols: [{ name: 'Acme', schemes: ['acme'] }],
      extraMetadata: { name: 'acme-dsh-desktop', dshDesktopAppId: 'com.acme.harness', dshTenantProfileDir: 'acme-dsh' },
      artifactName: 'acme-${version}-${os}-${arch}-unsigned.${ext}',
      win: { executableName: 'acme' },
      mac: { extendInfo: { NSMicrophoneUsageDescription: 'Acme 助手 uses your microphone to transcribe speech into message drafts.' } },
    })
    expect(config.artifactName.replace(/\$\{version\}/gu, productVersion).replace(/\$\{os\}/gu, 'win').replace(/\$\{arch\}/gu, 'x64'))
      .toBe(`acme-${productVersion}-win-x64-unsigned.\${ext}`)

    const gaia = createElectronBuilderConfig({
      DSH_DESKTOP_APP_ID: 'com.gaia.dsh',
      DSH_DESKTOP_UNSIGNED: '1',
      DSH_DESKTOP_AUTO_UPDATE_ENV: 'production',
      DSH_DESKTOP_MANDATORY_UPDATE_PROD_ORIGIN: 'https://policy.example.com',
    }, 'win32', 'x64')
    expect(gaia).toMatchObject({
      appId: 'com.gaia.dsh',
      productName: 'GAIA',
      protocols: [{ name: 'GAIA', schemes: ['gaia'] }],
      extraMetadata: { name: 'gaia-dsh-desktop' },
      artifactName: 'gaia-${version}-${os}-${arch}-unsigned.${ext}',
    })
    expect(gaia.win).not.toHaveProperty('executableName')
    expect(gaia.extraMetadata).not.toHaveProperty('dshTenantProfileDir')
  })

  it('rejects a mismatched appId environment for branded builds', () => {
    expect(() => createElectronBuilderConfig(brandedEnv(manifest(), 'com.other.dsh'), 'win32', 'x64'))
      .toThrow(/does not match verified tenant brand\.appId/u)
  })
})
