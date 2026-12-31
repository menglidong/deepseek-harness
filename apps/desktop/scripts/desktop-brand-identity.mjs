/** Build-time desktop identity derived from the embedded signed tenant profile. */

/** Resolved desktop packaging identity. Branded builds must never reuse the GAIA install identity. */
export const DEFAULT_DESKTOP_BRAND_IDENTITY = Object.freeze({
  branded: false,
  productName: 'GAIA',
  protocolName: 'GAIA',
  protocolScheme: 'gaia',
  protocolKey: 'Software\\Classes\\gaia',
  userDataName: 'gaia-dsh-desktop',
  profileDirName: 'gaia-dsh',
  artifactPrefix: 'gaia',
  executableName: 'gaia',
})

const APP_ID_RE = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/u
const PROJECT_KEY_RE = /^[a-z0-9][a-z0-9_-]{0,127}$/u
const PREFIX_RE = /^[a-z0-9][a-z0-9-]{0,63}$/u
const SCHEME_RE = /^[a-z][a-z0-9+.-]*$/u
const WINDOWS_UNSAFE_NAME_RE = /[<>:"/\\|?*\u0000-\u001f\u007f]/u

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requireText(value, label, maxLength) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`customer build: ${label} must be a non-empty string`)
  const text = value.trim()
  if ([...text].length > maxLength) throw new Error(`customer build: ${label} is too long (>${maxLength})`)
  if (WINDOWS_UNSAFE_NAME_RE.test(text) || /[\r\n]/u.test(text)) {
    throw new Error(`customer build: ${label} contains characters unsafe for Windows names or logs`)
  }
  return text
}

/**
 * Derive the safe ASCII slug used for customer artifact names, executable and install directory.
 * @param projectKey - Signed tenant project key.
 * @returns Lowercase hyphenated prefix.
 */
export function brandedArtifactPrefix(projectKey) {
  if (typeof projectKey !== 'string' || !PROJECT_KEY_RE.test(projectKey)) {
    throw new Error('customer build: projectKey is invalid')
  }
  const prefix = projectKey.replaceAll('_', '-')
  if (!PREFIX_RE.test(prefix)) throw new Error('customer build: projectKey is too long for an installer prefix')
  return prefix
}

/**
 * Derive the packaged Electron app name (and therefore userData directory) for one customer.
 * @param projectKey - Signed tenant project key.
 * @returns Package name under %APPDATA%.
 */
export function brandedUserDataName(projectKey) {
  return `${brandedArtifactPrefix(projectKey)}-dsh-desktop`
}

/**
 * Parse the tenant-profile.json manifest out of a signed profile bundle envelope.
 * @param bundleText - Bundles JSON text.
 * @returns Parsed manifest object (not signature-checked here).
 */
export function parseTenantProfileFromBundleText(bundleText) {
  let bundle
  try {
    bundle = JSON.parse(bundleText)
  } catch {
    throw new Error('customer build: tenant profile bundle is not valid JSON')
  }
  if (!isRecord(bundle) || bundle.schemaVersion !== 1 || bundle.algorithm !== 'ed25519'
    || typeof bundle.payloadJson !== 'string') {
    throw new Error('customer build: tenant profile bundle envelope is invalid')
  }
  let payload
  try {
    payload = JSON.parse(bundle.payloadJson)
  } catch {
    throw new Error('customer build: tenant profile bundle payload is not valid JSON')
  }
  if (!isRecord(payload) || typeof payload['tenant-profile.json'] !== 'string') {
    throw new Error('customer build: tenant profile bundle payload has no tenant-profile.json')
  }
  try {
    return JSON.parse(payload['tenant-profile.json'])
  } catch {
    throw new Error('customer build: tenant-profile.json inside bundle is not valid JSON')
  }
}

/**
 * Validate and derive the coexist-safe customer identity from a verified tenant profile manifest.
 * @param manifest - Parsed tenant-profile.json manifest.
 * @returns Branded identity with distinct product name, appId, protocol, package name and install directory.
 */
export function brandIdentityFromProfile(manifest) {
  if (!isRecord(manifest)) throw new Error('customer build: tenant profile manifest must be an object')
  const brand = manifest.brand
  if (!isRecord(brand)) throw new Error('customer build: tenant profile manifest has no brand')
  const projectKey = manifest.projectKey
  if (typeof projectKey !== 'string' || !PROJECT_KEY_RE.test(projectKey)) {
    throw new Error('customer build: projectKey is invalid')
  }
  const productName = requireText(brand.productName, 'brand.productName', 100)
  if (/[. ]$/u.test(productName)) throw new Error('customer build: brand.productName cannot end with a dot or space')
  const appId = requireText(brand.appId, 'brand.appId', 128)
  if (!APP_ID_RE.test(appId)) throw new Error('customer build: brand.appId must be a reverse-DNS application identifier')
  const protocol = brand.protocol
  if (!isRecord(protocol)) throw new Error('customer build: brand.protocol.scheme is required for customer builds')
  const protocolScheme = requireText(protocol.scheme, 'brand.protocol.scheme', 64)
  if (!SCHEME_RE.test(protocolScheme)) throw new Error('customer build: brand.protocol.scheme must be a lowercase URI scheme')
  const protocolName = protocol.name === undefined || protocol.name === ''
    ? productName : requireText(protocol.name, 'brand.protocol.name', 100)
  const artifactPrefix = brandedArtifactPrefix(projectKey)
  const userDataName = brandedUserDataName(projectKey)
  if (appId.toLowerCase() === 'com.gaia.dsh') {
    throw new Error('customer build: brand.appId must differ from GAIA (com.gaia.dsh)')
  }
  if (protocolScheme === 'gaia') throw new Error('customer build: brand.protocol.scheme must differ from GAIA (gaia)')
  if (productName.toLowerCase() === 'gaia') throw new Error('customer build: brand.productName must differ from GAIA')
  if (userDataName === 'gaia-dsh-desktop') {
    throw new Error('customer build: projectKey collides with the GAIA userData directory')
  }
  if (artifactPrefix === 'gaia') throw new Error('customer build: projectKey collides with the GAIA artifact prefix')
  const profileDirName = `${artifactPrefix}-dsh`
  if (profileDirName === 'gaia-dsh') {
    throw new Error('customer build: projectKey collides with the GAIA tenant profile directory')
  }
  return {
    branded: true,
    appId,
    productName,
    protocolName,
    protocolScheme,
    protocolKey: `Software\\Classes\\${protocolScheme}`,
    userDataName,
    profileDirName,
    artifactPrefix,
    executableName: artifactPrefix,
  }
}

/**
 * Render NSIS preprocessor definitions that isolate protocol cleanup to this branded build.
 * @param identity - Resolved desktop identity.
 * @returns NSIS source included before the uninstaller macro definitions.
 */
export function renderInstallerBrandDefines(identity) {
  if (typeof identity.protocolScheme !== 'string' || !SCHEME_RE.test(identity.protocolScheme)) {
    throw new Error('desktop package: protocol scheme is invalid')
  }
  return `!define DSH_PROTOCOL_KEY "Software\\Classes\\${identity.protocolScheme}"\n`
}

/**
 * Resolve the packaging identity from the environment. GAIA base builds stay unchanged; the customer
 * workflow sets DSH_TENANT_BRANDED_IDENTITY=1 so the embedded signed profile drives all install identity.
 * @param env - Packaging environment.
 * @returns Default GAIA identity or the branded customer identity.
 */
export function resolveDesktopBrandIdentity(env = process.env) {
  const flag = env.DSH_TENANT_BRANDED_IDENTITY?.trim() ?? ''
  if (flag === '' || flag === '0') return DEFAULT_DESKTOP_BRAND_IDENTITY
  if (flag !== '1') throw new Error('desktop package: DSH_TENANT_BRANDED_IDENTITY must be 0 or 1')
  const raw = (env.DSH_TENANT_PROFILE_B64 ?? '').replace(/\s+/gu, '')
  if (raw === '') throw new Error('desktop package: DSH_TENANT_BRANDED_IDENTITY=1 requires DSH_TENANT_PROFILE_B64')
  if (!/^[A-Za-z0-9+/]+={0,2}$/u.test(raw) || raw.length % 4 !== 0) {
    throw new Error('desktop package: DSH_TENANT_PROFILE_B64 is not valid base64')
  }
  const bundleText = Buffer.from(raw, 'base64').toString('utf8')
  return brandIdentityFromProfile(parseTenantProfileFromBundleText(bundleText))
}
