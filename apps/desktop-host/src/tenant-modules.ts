/** Apply the signed tenant module selection (tenant.modules.json) to a loaded Desktop profile. */

import { readFileSync } from 'node:fs'
import {
  assertBundlePlatform,
  bundlePatchPaths,
  evaluatePluginCompatibility,
  loadOverlayPatches,
  pluginCompatibilityWarning,
  readProfileManifest,
  readProfileVersionExemptions,
  resolveBundleDir,
  type Profile,
  type ProfileLayer,
  type SkippedBundle,
} from '@deepseek-ai/dsh-app-boot'

export const TENANT_MODULES_FILENAME = 'tenant.modules.json'

/** Installation-owned Desktop bundles kept regardless of the selection. */
export const DESKTOP_CORE_BUNDLES: readonly string[] = [
  '@deepseek-ai/dsh-base',
  '@deepseek-ai/dsh-web-app',
  '@deepseek-ai/dsh-desktop-host',
]

const BUNDLE_PACKAGE_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/u
const HOST_ROW_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u

/** Signed module selection carried as the optional third bundle payload file. */
export interface TenantModulesManifest {
  readonly schemaVersion: 1
  /** Optional bundles enabled by the tenant; resolved offline from the installation. */
  readonly enabledBundles: readonly string[]
  /** Desktop host plugin row ids the overlay disables (audit copy). */
  readonly disabledHostRows: readonly string[]
  /** Selection state of host plugins and optional bundles. */
  readonly modules: readonly { readonly id: string; readonly enabled: boolean }[]
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`desktop tenant: ${label} must be an object`)
  }
  return value as Record<string, unknown>
}

function onlyKeys(value: Record<string, unknown>, allowed: readonly string[], label: string): void {
  const known = new Set(allowed)
  for (const key of Object.keys(value)) {
    if (!known.has(key)) throw new Error(`desktop tenant: unsupported ${label} field ${JSON.stringify(key)}`)
  }
}

function parseBundleNames(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) throw new Error(`desktop tenant: ${label} must be an array`)
  const names: string[] = []
  for (const item of value) {
    if (typeof item !== 'string' || !BUNDLE_PACKAGE_RE.test(item)) {
      throw new Error(`desktop tenant: ${label} contains an invalid bundle name`)
    }
    if (names.includes(item)) throw new Error(`desktop tenant: ${label} contains duplicate ${JSON.stringify(item)}`)
    names.push(item)
  }
  return names
}

/**
 * Validate parsed `tenant.modules.json` content.
 * @param value - Parsed JSON value.
 * @returns Validated module selection.
 */
export function parseTenantModulesManifest(value: unknown): TenantModulesManifest {
  const root = record(value, TENANT_MODULES_FILENAME)
  onlyKeys(root, ['schemaVersion', 'enabledBundles', 'disabledHostRows', 'modules'], TENANT_MODULES_FILENAME)
  if (root.schemaVersion !== 1) throw new Error(`desktop tenant: ${TENANT_MODULES_FILENAME} schemaVersion must be 1`)
  const enabledBundles = parseBundleNames(root.enabledBundles, `${TENANT_MODULES_FILENAME} enabledBundles`)
  if (!Array.isArray(root.disabledHostRows)) {
    throw new Error(`desktop tenant: ${TENANT_MODULES_FILENAME} disabledHostRows must be an array`)
  }
  const disabledHostRows: string[] = []
  for (const item of root.disabledHostRows) {
    if (typeof item !== 'string' || !HOST_ROW_ID_RE.test(item)) {
      throw new Error(`desktop tenant: ${TENANT_MODULES_FILENAME} disabledHostRows contains an invalid row id`)
    }
    disabledHostRows.push(item)
  }
  if (!Array.isArray(root.modules)) throw new Error(`desktop tenant: ${TENANT_MODULES_FILENAME} modules must be an array`)
  const modules: { id: string; enabled: boolean }[] = []
  for (const item of root.modules) {
    const entry = record(item, `${TENANT_MODULES_FILENAME} module entry`)
    onlyKeys(entry, ['id', 'enabled'], `${TENANT_MODULES_FILENAME} module entry`)
    if (typeof entry.id !== 'string' || entry.id.trim() === '') {
      throw new Error(`desktop tenant: ${TENANT_MODULES_FILENAME} module id must be a non-empty string`)
    }
    if (typeof entry.enabled !== 'boolean') {
      throw new Error(`desktop tenant: ${TENANT_MODULES_FILENAME} module enabled must be a boolean`)
    }
    modules.push({ id: entry.id, enabled: entry.enabled })
  }
  return { schemaVersion: 1, enabledBundles, disabledHostRows, modules }
}

/**
 * Read and validate a materialized `tenant.modules.json` file.
 * @param path - File path passed as `--tenant-modules`.
 * @returns Validated module selection.
 */
export function readTenantModulesManifest(path: string): TenantModulesManifest {
  let raw: string
  try {
    raw = readFileSync(path, 'utf8')
  } catch (error) {
    throw new Error(`desktop tenant: failed to read ${TENANT_MODULES_FILENAME} ${path}: ${String(error)}`)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error(`desktop tenant: ${TENANT_MODULES_FILENAME} is not valid JSON`)
  }
  return parseTenantModulesManifest(parsed)
}

function loadBundleLayer(
  binName: string,
  packageName: string,
  installAnchor: string,
  profileDir: string,
  exemptions: ReturnType<typeof readProfileVersionExemptions>,
  platform: NodeJS.Platform,
): ProfileLayer {
  const packageDir = resolveBundleDir(binName, packageName, installAnchor, profileDir)
  const bundleManifest = readProfileManifest(binName, packageDir)
  const bundle = bundleManifest.dsh?.bundle
  if (bundle === undefined) {
    throw new Error(`${binName}: profile bundle ${JSON.stringify(packageName)} declares no dsh.bundle in its package.json`)
  }
  assertBundlePlatform(bundle.platforms, platform)
  const issue = evaluatePluginCompatibility(bundleManifest, exemptions)
  if (issue !== undefined && !issue.exempted) throw new Error(pluginCompatibilityWarning(issue))
  const patchPaths = bundlePatchPaths(packageDir, bundle)
  const patches = patchPaths.flatMap(patchPath => loadOverlayPatches(binName, patchPath))
  return { packageName, packageDir, patchPaths, patches }
}

/**
 * Restrict a loaded Desktop profile to the installation core plus the signed
 * module selection. Bundles outside the selection are dropped; enabled bundles
 * missing from the profile are resolved from the installation and skipped with
 * a warning when unavailable.
 * @param binName - Diagnostic prefix.
 * @param profile - Profile loaded from the Desktop project directory.
 * @param manifest - Verified tenant module selection.
 * @param installAnchor - Absolute path of the dsh app package.json.
 * @param platform - Host platform for bundle platform checks.
 * @returns Profile restricted to the selection.
 */
export function applyTenantModules(
  binName: string,
  profile: Profile,
  manifest: TenantModulesManifest,
  installAnchor: string,
  platform: NodeJS.Platform = process.platform,
): Profile {
  const allowed = new Set<string>([...DESKTOP_CORE_BUNDLES, ...manifest.enabledBundles])
  const layers: ProfileLayer[] = []
  const skippedBundles: SkippedBundle[] = [...profile.skippedBundles]
  const present = new Set<string>()
  for (const layer of profile.layers) {
    if (allowed.has(layer.packageName)) {
      layers.push(layer)
      present.add(layer.packageName)
    } else {
      skippedBundles.push({ packageName: layer.packageName, reason: 'excluded by the signed tenant module selection' })
    }
  }
  const missing = manifest.enabledBundles.filter(name => !present.has(name) && !DESKTOP_CORE_BUNDLES.includes(name))
  if (missing.length > 0) {
    const exemptions = readProfileVersionExemptions(profile.dir)
    for (const packageName of missing) {
      try {
        layers.push(loadBundleLayer(binName, packageName, installAnchor, profile.dir, exemptions, platform))
        present.add(packageName)
      } catch (error) {
        skippedBundles.push({ packageName, reason: String(error) })
      }
    }
  }
  return { ...profile, layers, skippedBundles }
}
