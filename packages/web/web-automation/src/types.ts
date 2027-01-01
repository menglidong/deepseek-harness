/** Shared Host/Client contracts for built-in web automation. */

export const WEB_OPEN_TOOL = 'web_open'
export const WEB_EVALUATE_TOOL = 'web_evaluate'
export const WEB_SNAPSHOT_TOOL = 'web_snapshot'
export const WEB_SCREENSHOT_TOOL = 'web_screenshot'
export const WEB_CONSOLE_TOOL = 'web_console'

export type WebAutomationToolName =
  | typeof WEB_OPEN_TOOL
  | typeof WEB_EVALUATE_TOOL
  | typeof WEB_SNAPSHOT_TOOL
  | typeof WEB_SCREENSHOT_TOOL
  | typeof WEB_CONSOLE_TOOL
export type WebAutomationMode = 'tools' | 'script'
export type WebAutomationActionKind = 'open' | 'evaluate' | 'snapshot' | 'screenshot' | 'console'
export type WebAutomationActionStatus = 'running' | 'ok' | 'error' | 'timeout'

/** User-facing plugin config from cordis.patch.yml. */
export interface WebAutomationConfig {
  mode?: WebAutomationMode
  includeSnapshotTool?: boolean
  egoPath?: string
  /** Named ego browser service (`--ego-server-name`). */
  serverName?: string
  /** Selectable named environments for the panel dropdown. */
  environments?: string[]
  frameQuality?: number
  frameIntervalMs?: number
  /** Pixel density multiplier for the streamed preview frame (1–3); layout is unchanged. */
  frameScale?: number
  idleStopMs?: number
  maxActions?: number
  maxOutputChars?: number
  rootDir?: string
}

export interface ResolvedWebAutomationConfig {
  mode: WebAutomationMode
  includeSnapshotTool: boolean
  egoPath: string | undefined
  serverName: string | undefined
  environments: string[]
  frameQuality: number
  frameIntervalMs: number
  frameScale: number
  idleStopMs: number
  maxActions: number
  maxOutputChars: number
  rootDir: string | undefined
}

export interface WebAutomationPageInfo {
  label: string
  title: string
  url: string
  active: boolean
}

export interface WebAutomationAction {
  id: string
  sessionId: string
  toolName: string
  kind: WebAutomationActionKind
  command: string
  spaceName: string
  pageLabel: string
  startedAt: number
  durationMs: number | undefined
  status: WebAutomationActionStatus
  resultSummary: string | undefined
}

export type WebAutomationStatus =
  | 'not-installed'
  | 'idle'
  | 'starting'
  | 'live'
  | 'stopping'
  | 'user-control'
  | 'degraded'

export interface WebAutomationState {
  sessionId: string
  installed: boolean
  version: string | null
  spaceName: string
  status: WebAutomationStatus
  statusDetail: string | null
  serverName: string | null
  environments: string[]
  tabs: WebAutomationPageInfo[]
  activePageLabel: string | null
  lastFrameAt: number | null
  mode: WebAutomationMode
}

export type WebAutomationStreamEvent =
  | { type: 'init'; state: WebAutomationState; actions: WebAutomationAction[] }
  | { type: 'state'; state: WebAutomationState }
  | { type: 'actions'; actions: WebAutomationAction[] }
  | { type: 'action-upsert'; action: WebAutomationAction }
  | { type: 'frame'; data: string; at: number; pageLabel: string }

export type WebAutomationGlobalEvent = { type: 'tool-started'; sessionId: string }

/** Serializable tab entry inside worker tool result payloads. */
export interface ToolTabSummary {
  label: string
  title: string
  url: string
  active: boolean
}
