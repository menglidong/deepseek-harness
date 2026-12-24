export interface WorkbenchRuntimeConfigInput {
  catalogUrl?: string
  workbenchUrl?: string
  enableSubmission?: boolean
}

export interface WorkbenchRuntimeConfig {
  catalogUrl: string
  workbenchUrl: string
  enableSubmission: boolean
}

export function resolveRuntimeConfig(
  config?: WorkbenchRuntimeConfigInput,
  env?: Record<string, string | undefined>,
): WorkbenchRuntimeConfig
