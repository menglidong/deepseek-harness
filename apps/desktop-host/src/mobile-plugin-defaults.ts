/** Seed safe mobile plugin defaults under DSH_HOME without overwriting user configuration. */

import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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

interface TenantMobileRelay {
  readonly relayUrl: string
  readonly registerSecret?: string
  readonly enabled: boolean
}

function tenantMobileRelay(env: NodeJS.ProcessEnv): TenantMobileRelay | undefined {
  const rawUrl = typeof env.DSH_TENANT_MOBILE_RELAY_URL === 'string' ? env.DSH_TENANT_MOBILE_RELAY_URL.trim() : ''
  if (!/^https?:\/\/[^\s/]+(?:\/[^\s]*)?$/iu.test(rawUrl)) return undefined
  const relayUrl = rawUrl.replace(/\/+$/u, '')
  let parsed: URL
  try { parsed = new URL(relayUrl) } catch { return undefined }
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.pathname.replace(/\/$/u, '') !== '/relay') return undefined
  const secret = typeof env.DSH_TENANT_MOBILE_RELAY_SECRET === 'string' ? env.DSH_TENANT_MOBILE_RELAY_SECRET.trim() : ''
  return {
    relayUrl: `${parsed.origin}/relay`,
    ...(secret === '' ? {} : { registerSecret: secret }),
    enabled: env.DSH_TENANT_MOBILE_RELAY_ENABLED === '1',
  }
}

function relayDefaultsForTenant(tenant: TenantMobileRelay | undefined): Record<string, unknown> {
  if (tenant === undefined) return { ...MOBILE_PLUGIN_RELAY_DEFAULTS }
  return {
    ...MOBILE_PLUGIN_RELAY_DEFAULTS,
    enabled: tenant.enabled,
    relayUrl: tenant.relayUrl,
    relayUrls: [tenant.relayUrl],
    ...(tenant.registerSecret === undefined ? {} : { registerSecret: tenant.registerSecret }),
  }
}

function mergeTenantRelay(file: string, tenant: TenantMobileRelay | undefined): boolean {
  if (tenant === undefined || !existsSync(file)) return false
  let parsed: unknown
  try { parsed = JSON.parse(readFileSync(file, 'utf8')) } catch { return false }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return false
  const record = parsed as Record<string, unknown>
  const currentUrls = Array.isArray(record.relayUrls) ? record.relayUrls.filter(item => typeof item === 'string') : []
  const relayChanged = record.relayUrl !== tenant.relayUrl || currentUrls.length !== 1 || currentUrls[0] !== tenant.relayUrl
  const secretChanged = tenant.registerSecret !== undefined && record.registerSecret !== tenant.registerSecret
  if (!relayChanged && !secretChanged) return false
  if (relayChanged) {
    record.relayUrl = tenant.relayUrl
    record.relayUrls = [tenant.relayUrl]
  }
  if (secretChanged) record.registerSecret = tenant.registerSecret
  writeFileSync(file, `${JSON.stringify(record, undefined, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  try { chmodSync(file, 0o600) } catch { /* Windows ignores POSIX modes. */ }
  return true
}

export function seedMobilePluginDefaults(dshHome: string = resolveMobilePluginDshHome(), env: NodeJS.ProcessEnv = process.env): string[] {
  const relayFile = join(dshHome, 'relay.json')
  const firstInstall = !existsSync(relayFile)
  const tenant = tenantMobileRelay(env)
  const targets: Array<[string, string]> = [
    [join(dshHome, 'storages', 'mobile-plugin', 'auto-update.json'), `${JSON.stringify(MOBILE_PLUGIN_AUTO_UPDATE_DEFAULTS, undefined, 2)}\n`],
    [relayFile, `${JSON.stringify(relayDefaultsForTenant(tenant), undefined, 2)}\n`],
  ]
  if (firstInstall) {
    targets.push([join(dshHome, 'cloudflare-run', 'cloudflare.disabled'), MOBILE_PLUGIN_CLOUDFLARE_DISABLED_MARKER])
  }
  const created: string[] = []
  for (const [file, content] of targets) {
    if (writeIfMissing(file, content)) created.push(file)
  }
  if (!firstInstall && mergeTenantRelay(relayFile, tenant)) created.push(relayFile)
  return created
}
