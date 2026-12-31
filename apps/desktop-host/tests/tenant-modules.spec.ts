import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Profile, ProfileLayer } from '@deepseek-ai/dsh-app-boot'
import {
  applyTenantModules,
  DESKTOP_CORE_BUNDLES,
  parseTenantModulesManifest,
  readTenantModulesManifest,
  type TenantModulesManifest,
} from '../src/tenant-modules.ts'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  roots.push(dir)
  return dir
}

function manifest(overrides: Partial<TenantModulesManifest> = {}): TenantModulesManifest {
  return {
    schemaVersion: 1,
    enabledBundles: [],
    disabledHostRows: [],
    modules: [],
    ...overrides,
  }
}

/** Create a fake installation anchor with the named bundle packages resolvable offline. */
function fakeInstallation(bundleNames: readonly string[]): string {
  const root = tempDir('dsh-tenant-install-')
  const appDir = join(root, 'node_modules', '@deepseek-ai', 'dsh')
  mkdirSync(appDir, { recursive: true })
  writeFileSync(join(appDir, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.4.0-alpha.1' }))
  for (const name of bundleNames) {
    const dir = join(root, 'node_modules', ...name.split('/'))
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({
      name,
      version: '0.4.0-alpha.1',
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    }))
    writeFileSync(join(dir, 'cordis.patch.yml'), '[]\n')
  }
  return join(appDir, 'package.json')
}

function fakeProfile(bundleNames: readonly string[]): Profile {
  const dir = tempDir('dsh-tenant-profile-')
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'dsh-profile-project', private: true }))
  const layers: ProfileLayer[] = bundleNames.map(packageName => ({
    packageName,
    packageDir: join(dir, 'node_modules', ...packageName.split('/')),
    patchPaths: [],
    patches: [],
  }))
  return { name: 'project', dir, layers, patchPath: join(dir, 'cordis.patch.yml'), patches: [], skippedBundles: [] }
}

describe('tenant module selection', () => {
  it('validates tenant.modules.json content', () => {
    const valid = manifest({
      enabledBundles: ['@deepseek-ai/dsh-timeline'],
      disabledHostRows: ['remote-config', 'token-usage'],
      modules: [{ id: 'host:remote-config', enabled: false }],
    })
    expect(parseTenantModulesManifest(valid)).toEqual(valid)
    expect(() => parseTenantModulesManifest({ ...valid, schemaVersion: 2 })).toThrow(/schemaVersion must be 1/u)
    expect(() => parseTenantModulesManifest({ ...valid, extra: true })).toThrow(/unsupported/u)
    expect(() => parseTenantModulesManifest({ ...valid, enabledBundles: ['../evil'] })).toThrow(/invalid bundle name/u)
    expect(() => parseTenantModulesManifest({ ...valid, enabledBundles: ['@deepseek-ai/dsh-timeline', '@deepseek-ai/dsh-timeline'] })).toThrow(/duplicate/u)
    expect(() => parseTenantModulesManifest({ ...valid, disabledHostRows: ['bad/row'] })).toThrow(/invalid row id/u)
    expect(() => parseTenantModulesManifest({ ...valid, modules: [{ id: 'x', enabled: 'yes' }] })).toThrow(/enabled must be a boolean/u)
    expect(() => parseTenantModulesManifest({ ...valid, modules: 'nope' })).toThrow(/modules must be an array/u)
  })

  it('reads a materialized tenant.modules.json and reports read/parse errors', () => {
    const dir = tempDir('dsh-tenant-modules-file-')
    const file = join(dir, 'tenant.modules.json')
    writeFileSync(file, JSON.stringify(manifest({ enabledBundles: ['@deepseek-ai/dsh-timeline'] })))
    expect(readTenantModulesManifest(file).enabledBundles).toEqual(['@deepseek-ai/dsh-timeline'])
    writeFileSync(file, '{oops')
    expect(() => readTenantModulesManifest(file)).toThrow(/not valid JSON/u)
    expect(() => readTenantModulesManifest(join(dir, 'missing.json'))).toThrow(/failed to read/u)
  })

  it('keeps core buckets, adds missing enabled bundles offline, drops user bundles, and skips unavailable bundles', () => {
    const installAnchor = fakeInstallation(['@deepseek-ai/dsh-timeline', '@deepseek-ai/dsh-session-auto-resume'])
    const profile = fakeProfile([
      '@deepseek-ai/dsh-base',
      '@deepseek-ai/dsh-web-app',
      '@deepseek-ai/dsh-desktop-host',
      '@deepseek-ai/dsh-timeline',
      '@deepseek-ai/dsh-experimental-liveshare',
    ])
    const selection = manifest({
      enabledBundles: ['@deepseek-ai/dsh-timeline', '@deepseek-ai/dsh-session-auto-resume', '@deepseek-ai/dsh-missing'],
    })
    const effective = applyTenantModules('dsh', profile, selection, installAnchor, 'win32')
    expect(effective.layers.map(layer => layer.packageName)).toEqual([
      ...DESKTOP_CORE_BUNDLES,
      '@deepseek-ai/dsh-timeline',
      '@deepseek-ai/dsh-session-auto-resume',
    ])
    const added = effective.layers.find(layer => layer.packageName === '@deepseek-ai/dsh-session-auto-resume')
    expect(added?.patches).toEqual([])
    expect(added?.packageDir).toContain('@deepseek-ai')
    expect(effective.skippedBundles).toEqual([
      { packageName: '@deepseek-ai/dsh-experimental-liveshare', reason: 'excluded by the signed tenant module selection' },
      { packageName: '@deepseek-ai/dsh-missing', reason: expect.stringContaining('cannot resolve profile bundle') },
    ])
    // Original profile object is not mutated.
    expect(profile.layers).toHaveLength(5)
  })

  it('returns the profile unchanged in content when the selection matches it', () => {
    const installAnchor = fakeInstallation([])
    const profile = fakeProfile(DESKTOP_CORE_BUNDLES)
    const effective = applyTenantModules('dsh', profile, manifest(), installAnchor, 'win32')
    expect(effective.layers.map(layer => layer.packageName)).toEqual([...DESKTOP_CORE_BUNDLES])
    expect(effective.skippedBundles).toEqual([])
  })
})
