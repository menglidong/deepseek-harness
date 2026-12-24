export interface WorkbenchRuntimeConfigInput {
  catalogUrl?: string
  workbenchUrl?: string
  shellVersion?: string
  appCenterApiBase?: string
  enableSubmission?: boolean
}

export interface WorkbenchRuntimeConfig {
  catalogUrl: string
  workbenchUrl: string
  appCenterApiBase: string
  tenantId?: string
  projectKey?: string
  enableSubmission: boolean
}

export interface AppSessionUser {
  id?: string
  username?: string
  displayName?: string
  email?: string
}

export interface AppSessionResult {
  authenticated: boolean
  reason?: string
  message?: string
  appId?: string
  tenantId?: string
  expiresAt?: string
  user?: AppSessionUser
}

export type AppSessionResolver = ((appId: string, options?: { force?: boolean }) => Promise<AppSessionResult>) & {
  getToken?: (appId: string) => string | undefined
}

export function resolveRuntimeConfig(
  config?: WorkbenchRuntimeConfigInput,
  env?: Record<string, string | undefined>,
): WorkbenchRuntimeConfig

export function createAppSessionResolver(options?: {
  fetchImpl?: typeof fetch
  apiBase?: string
  tenantId?: string
  projectKey?: string
  account?: { getPlatformSession?: () => Promise<{ token?: string } | null> }
  now?: () => number
  timeoutMs?: number
}): AppSessionResolver
