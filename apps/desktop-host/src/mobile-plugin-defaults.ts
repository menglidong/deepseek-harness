/** Seed safe mobile plugin defaults under DSH_HOME without overwriting user configuration. */

import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

export const MOBILE_PLUGIN_AUTO_UPDATE_DEFAULTS = { enabled: false } as const

export const MOBILE_PLUGIN_CLOUDFLARE_DISABLED_MARKER = '1'

export const MOBILE_PLUGIN_RELAY_DEFAULTS = {
  enabled: false,
  publicRelayFallback: false,
  tailcatEnabled: false,
  zeroNewsAutoMaintain: false,
  desktopPhoneIcon: true,
  desktopComputerIcon: false,
} as const

export function resolveMobilePluginDshHome(env: NodeJS.ProcessEnv = process.env): string {
  const configured = typeof env.DSH_HOME === 'string' ? env.DSH_HOME.trim() : ''
  return resolve(configured || join(homedir(), '.dsh'))
}

function writeIfMissing(file: string, content: string): boolean {
  if (existsSync(file)) return false
  mkdirSync(dirname(file), { recursive: true })
  try {
    writeFileSync(file, content, { encoding: 'utf8', flag: 'wx', mode: 0o600 })
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw error
  }
}

export function seedMobilePluginDefaults(dshHome: string = resolveMobilePluginDshHome()): string[] {
  const relayFile = join(dshHome, 'relay.json')
  const firstInstall = !existsSync(relayFile)
  const targets: Array<[string, string]> = [
    [join(dshHome, 'storages', 'mobile-plugin', 'auto-update.json'), `${JSON.stringify(MOBILE_PLUGIN_AUTO_UPDATE_DEFAULTS, undefined, 2)}\n`],
    [relayFile, `${JSON.stringify(MOBILE_PLUGIN_RELAY_DEFAULTS, undefined, 2)}\n`],
  ]
  if (firstInstall) {
    targets.push([join(dshHome, 'cloudflare-run', 'cloudflare.disabled'), MOBILE_PLUGIN_CLOUDFLARE_DISABLED_MARKER])
  }
  const created: string[] = []
  for (const [file, content] of targets) {
    if (writeIfMissing(file, content)) created.push(file)
  }
  return created
}
