/** Build-time desktop identity derived from the embedded signed tenant profile. */

export interface DesktopBrandIdentity {
  readonly branded: boolean
  readonly appId?: string | undefined
  readonly productName: string
  readonly protocolName: string
  readonly protocolScheme: string
  readonly protocolKey: string
  readonly userDataName: string
  readonly profileDirName: string
  readonly artifactPrefix: string
  readonly executableName: string
}

export type BrandedDesktopBrandIdentity = DesktopBrandIdentity & {
  readonly branded: true
  readonly appId: string
}

export const DEFAULT_DESKTOP_BRAND_IDENTITY: DesktopBrandIdentity

export function brandedArtifactPrefix(projectKey: string): string

export function brandedUserDataName(projectKey: string): string

export function parseTenantProfileFromBundleText(bundleText: string): unknown

export function brandIdentityFromProfile(manifest: unknown): BrandedDesktopBrandIdentity

export function renderInstallerBrandDefines(identity: DesktopBrandIdentity): string

export function resolveDesktopBrandIdentity(env?: NodeJS.ProcessEnv): DesktopBrandIdentity
