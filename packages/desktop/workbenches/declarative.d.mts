export interface DeclarativeShell {
  minVersion?: string
  maxVersion?: string
}

export interface DeclarativeManifest {
  schemaVersion: number
  id: string
  version: string
  kind: string
  shell?: DeclarativeShell
  ui?: {
    specUrl?: string
    specSha256?: string
    url?: string
    [key: string]: unknown
  }
  permissions?: unknown[]
  capabilities?: unknown[]
  aiTools?: unknown[]
  channels?: string[]
  [key: string]: unknown
}

export interface DeclarativeUiPage {
  type: string
  [key: string]: unknown
}

export interface DeclarativeUiSpec {
  schemaVersion: number
  page: DeclarativeUiPage
  [key: string]: unknown
}

export interface DeclarativeBundle {
  manifest: DeclarativeManifest
  ui: DeclarativeUiSpec
}

export interface DeclarativeReader {
  readManifest: (id: string, options?: { force?: boolean }) => Promise<DeclarativeManifest>
  readUi: (id: string, options?: { force?: boolean }) => Promise<DeclarativeUiSpec>
  readBundle: (id: string, options?: { force?: boolean }) => Promise<DeclarativeBundle>
}

export class DeclarativeError extends Error {
  status: number
}

export const DEFAULT_SHELL_VERSION: string
export const MAX_MANIFEST_BYTES: number
export const MAX_UI_BYTES: number
export const APP_KINDS: string[]
export const BRIDGE_CAPABILITIES: string[]
export const APPROVAL_LEVELS: string[]

export function parseVersion(value: unknown): unknown | null
export function isValidVersion(value: unknown): boolean
export function compareVersions(a: string, b: string): number
export function validateShellRange(shell: unknown, label?: string): DeclarativeShell
export function isShellCompatible(shell: DeclarativeShell | undefined, shellVersion?: string): boolean
export function validatePublishedManifest(
  value: unknown,
  options?: { entry?: unknown; shellVersion?: string },
): DeclarativeManifest
export function validateDeclarativeUi(value: unknown): DeclarativeUiSpec
export function createDeclarativeReader(options?: {
  fetch?: (url: string, init?: RequestInit) => Promise<Response>
  cacheRoot?: string
  getCatalog?: () => Promise<unknown> | unknown
  shellVersion?: string
  now?: () => number
  onWarning?: (error: Error) => void
}): DeclarativeReader
