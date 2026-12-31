import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  MOBILE_PLUGIN_AUTO_UPDATE_DEFAULTS,
  MOBILE_PLUGIN_CLOUDFLARE_DISABLED_MARKER,
  MOBILE_PLUGIN_RELAY_DEFAULTS,
  resolveMobilePluginDshHome,
  seedMobilePluginDefaults,
} from '../src/mobile-plugin-defaults.ts'

const temporaryDirectories: string[] = []

function temporaryHome(): string {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-mobile-defaults-'))
  temporaryDirectories.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of temporaryDirectories.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('mobile plugin defaults seeding', () => {
  it('creates both missing files with the safe defaults', () => {
    const home = temporaryHome()
    const created = seedMobilePluginDefaults(home)
    const autoUpdate = join(home, 'storages', 'mobile-plugin', 'auto-update.json')
    const relay = join(home, 'relay.json')
    const cloudflareDisabled = join(home, 'cloudflare-run', 'cloudflare.disabled')
    expect(created).toEqual([autoUpdate, relay, cloudflareDisabled])
    expect(readFileSync(cloudflareDisabled, 'utf8')).toBe(MOBILE_PLUGIN_CLOUDFLARE_DISABLED_MARKER)
    expect(JSON.parse(readFileSync(autoUpdate, 'utf8'))).toEqual({ enabled: false })
    expect(JSON.parse(readFileSync(relay, 'utf8'))).toEqual({
      enabled: false,
      publicRelayFallback: false,
      tailcatEnabled: false,
      zeroNewsAutoMaintain: false,
      desktopPhoneIcon: true,
      desktopComputerIcon: false,
    })
    expect(JSON.parse(readFileSync(relay, 'utf8'))).toEqual(MOBILE_PLUGIN_RELAY_DEFAULTS)
    expect(JSON.parse(readFileSync(autoUpdate, 'utf8'))).toEqual(MOBILE_PLUGIN_AUTO_UPDATE_DEFAULTS)
    if (process.platform !== 'win32') {
      expect(statSync(autoUpdate).mode & 0o777).toBe(0o600)
      expect(statSync(relay).mode & 0o777).toBe(0o600)
      expect(statSync(cloudflareDisabled).mode & 0o777).toBe(0o600)
    }
  })

  it('seeds tenant relay configuration on first install and fills empty fields on existing installs', () => {
    const env: NodeJS.ProcessEnv = {
      DSH_TENANT_MOBILE_RELAY_URL: 'https://dsh-gateway.mldong.com/relay/',
      DSH_TENANT_MOBILE_RELAY_SECRET: '0123456789abcdef0123456789abcdef',
      DSH_TENANT_MOBILE_RELAY_ENABLED: '0',
    }
    const fresh = temporaryHome()
    expect(seedMobilePluginDefaults(fresh, env)).toContain(join(fresh, 'relay.json'))
    const freshRelay = JSON.parse(readFileSync(join(fresh, 'relay.json'), 'utf8')) as Record<string, unknown>
    expect(freshRelay).toMatchObject({
      enabled: false,
      relayUrl: 'https://dsh-gateway.mldong.com/relay',
      relayUrls: ['https://dsh-gateway.mldong.com/relay'],
      registerSecret: '0123456789abcdef0123456789abcdef',
      publicRelayFallback: false,
    })

    const existing = temporaryHome()
    mkdirSync(join(existing, 'storages', 'mobile-plugin'), { recursive: true })
    writeFileSync(join(existing, 'storages', 'mobile-plugin', 'auto-update.json'), '{"enabled":false}\n')
    writeFileSync(join(existing, 'relay.json'), JSON.stringify({
      enabled: true,
      pairingCode: 'keep-me',
      relayUrl: '',
      relayUrls: [],
      registerSecret: '',
      publicRelayFallback: false,
    }, null, 2) + '\n')
    expect(seedMobilePluginDefaults(existing, env)).toEqual([join(existing, 'relay.json')])
    const merged = JSON.parse(readFileSync(join(existing, 'relay.json'), 'utf8')) as Record<string, unknown>
    expect(merged).toMatchObject({
      enabled: true,
      pairingCode: 'keep-me',
      relayUrl: 'https://dsh-gateway.mldong.com/relay',
      relayUrls: ['https://dsh-gateway.mldong.com/relay'],
      registerSecret: '0123456789abcdef0123456789abcdef',
    })
    expect(seedMobilePluginDefaults(existing, env)).toEqual([])
  })

  it('keeps existing user configuration untouched', () => {
    const home = temporaryHome()
    mkdirSync(join(home, 'storages', 'mobile-plugin'), { recursive: true })
    const autoUpdate = join(home, 'storages', 'mobile-plugin', 'auto-update.json')
    const relay = join(home, 'relay.json')
    writeFileSync(autoUpdate, '{"enabled":true}\n')
    writeFileSync(relay, '{"enabled":true,"pairingCode":"keep-me"}\n')
    expect(seedMobilePluginDefaults(home)).toEqual([])
    expect(readFileSync(autoUpdate, 'utf8')).toBe('{"enabled":true}\n')
    expect(readFileSync(relay, 'utf8')).toBe('{"enabled":true,"pairingCode":"keep-me"}\n')
    expect(existsSync(join(home, 'cloudflare-run', 'cloudflare.disabled'))).toBe(false)
  })

  it('fills only the missing file when one already exists', () => {
    const home = temporaryHome()
    const relay = join(home, 'relay.json')
    writeFileSync(relay, '{"enabled":true}\n')
    expect(seedMobilePluginDefaults(home)).toEqual([join(home, 'storages', 'mobile-plugin', 'auto-update.json')])
    expect(readFileSync(relay, 'utf8')).toBe('{"enabled":true}\n')
    expect(existsSync(join(home, 'cloudflare-run', 'cloudflare.disabled'))).toBe(false)
  })

  it('resolves DSH_HOME from the environment and falls back to ~/.dsh', () => {
    const home = temporaryHome()
    expect(resolveMobilePluginDshHome({ DSH_HOME: home })).toBe(resolve(home))
    expect(resolveMobilePluginDshHome({ DSH_HOME: '   ' })).toBe(resolve(join(homedir(), '.dsh')))
    expect(resolveMobilePluginDshHome({})).toBe(resolve(join(homedir(), '.dsh')))
  })

  it('mounts the plugin in the desktop-host bundle patch with a kill switch', () => {
    const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
    expect(patch).toContain('- id: dsh-mobile')
    expect(patch).toContain('name: dsh-mobile-plugin')
    expect(patch).toContain("disabled: !!js process.env.GAIA_DISABLE_MOBILE_PLUGIN === '1'")
  })
})
