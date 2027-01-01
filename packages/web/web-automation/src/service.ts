/** Host-side state, preview worker pool, action log, and authenticated local ingest. */

import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { delimiter, join } from 'node:path'
import { homedir } from 'node:os'
import type { SubprocessHandle, SubprocessSpawnSpec } from '@deepseek-ai/dsh-subprocess'
import {
  buildPreviewWorkerScript,
  buildWebConsoleScript,
  buildWebEvaluateScript,
  buildWebOpenScript,
  buildWebScreenshotScript,
  buildWebSnapshotScript,
  parseToolResult,
} from './scripts.ts'
import type {
  ResolvedWebAutomationConfig,
  ToolTabSummary,
  WebAutomationAction,
  WebAutomationActionKind,
  WebAutomationActionStatus,
  WebAutomationGlobalEvent,
  WebAutomationPageInfo,
  WebAutomationState,
  WebAutomationStatus,
  WebAutomationStreamEvent,
  WebAutomationToolName,
} from './types.ts'
import { WEB_CONSOLE_TOOL, WEB_EVALUATE_TOOL, WEB_OPEN_TOOL, WEB_SCREENSHOT_TOOL, WEB_SNAPSHOT_TOOL } from './types.ts'

export interface WebAutomationLogger {
  info?(message: string): void
  warn?(message: string): void
}

interface WorkerInstance {
  handle: SubprocessHandle
  token: string
  startedAt: number
  lastSeenAt: number
  stoppingSince: number | null
  restartAttempts: number
  stderrTail: string
}

interface SessionRecord {
  sessionId: string
  spaceName: string
  desiredPageLabel: string | null
  status: WebAutomationStatus
  statusDetail: string | null
  tabs: WebAutomationPageInfo[]
  activePageLabel: string | null
  /** Page the agent last acted on (tool-reported); the preview follows this until the user pins a tab. */
  agentPageLabel: string | null
  lastFrameAt: number | null
  lastFrameData: string | null
  lastFramePageLabel: string
  lastToolAt: number
  visibleStreams: Set<string>
  actions: WebAutomationAction[]
  worker: WorkerInstance | null
}

interface PersistedShape {
  version: 1
  actions: Record<string, Array<Omit<WebAutomationAction, 'durationMs' | 'resultSummary'> & { durationMs?: number | undefined; resultSummary?: string | undefined }>>
}

const MAX_INGEST_BYTES = 3 * 1024 * 1024
const MAX_TOOL_STDOUT_BYTES = 4 * 1024 * 1024
const MAX_STDERR_TAIL = 8192
/** A worker that keeps heartbeating but sends no frame for this many ticks is showing a stale picture. */
const STALE_FRAME_TICKS = 20
/** A worker that sends nothing (not even heartbeats) for this long is hung on an unreturned ego call. */
const WORKER_SILENT_MS = 20_000
const ACTION_KINDS: WebAutomationActionKind[] = ['open', 'evaluate', 'snapshot', 'screenshot', 'console']

/** Read a field an ego script returned as a string, without coercing objects to `[object Object]`. */
function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** Deterministic per-session TaskSpace name so concurrent sessions never share pages. */
export function spaceNameForSession(sessionId: string): string {
  const compact = sessionId.replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 8)
  let hash = 0
  for (let i = 0; i < sessionId.length; i++) hash = (Math.imul(hash, 31) + sessionId.charCodeAt(i)) >>> 0
  return `gaia-${compact || 'session'}-${hash.toString(16).slice(0, 6)}`
}

export function actionKindForTool(toolName: string): WebAutomationActionKind {
  if (toolName === WEB_OPEN_TOOL) return 'open'
  if (toolName === WEB_EVALUATE_TOOL) return 'evaluate'
  if (toolName === WEB_SCREENSHOT_TOOL) return 'screenshot'
  if (toolName === WEB_CONSOLE_TOOL) return 'console'
  return 'snapshot'
}

/** Locate the installed `ego-browser` executable without invoking a shell. */
export function findEgoBinary(explicitPath?: string | undefined): string | null {
  if (explicitPath && existsSync(explicitPath)) return explicitPath
  const exe = process.platform === 'win32' ? 'ego-browser.exe' : 'ego-browser'
  const home = homedir()
  const candidates: string[] = [
    join(home, '.local', 'share', 'ego', 'active_version_dir', exe),
    join(home, '.local', 'bin', 'ego-browser'),
  ]
  if (process.platform === 'win32') {
    candidates.push(join(process.env['ProgramFiles'] || 'C:\\Program Files', 'Citro Labs', 'ego lite', 'Application', exe))
  }
  const pathEnv = process.env['PATH'] || ''
  for (const dir of pathEnv.split(delimiter)) {
    if (!dir) continue
    candidates.push(join(dir, exe))
    if (process.platform === 'win32' && dir.includes('ego')) candidates.push(join(dir, 'ego-browser.exe'))
  }
  for (const candidate of candidates) {
    try { if (candidate && existsSync(candidate)) return candidate } catch { /* ignore */ }
  }
  return null
}

export function parseVersionOutput(raw: string): string | null {
  const match = /\d+\.\d+\.\d+(?:\.\d+)?/.exec(raw)
  return match ? match[0] : null
}

export class WebAutomationService {
  readonly config: ResolvedWebAutomationConfig
  private readonly spawnSubprocess: (spec: SubprocessSpawnSpec) => SubprocessHandle
  private readonly logger: WebAutomationLogger
  private readonly records = new Map<string, SessionRecord>()
  private readonly listeners = new Map<string, Set<(event: WebAutomationStreamEvent) => void>>()
  private readonly globalListeners = new Set<(event: WebAutomationGlobalEvent) => void>()
  private readonly workerTokens = new Map<string, string>()
  private server: Server | null = null
  private ingestPort = 0
  private startPromise: Promise<void> | null = null
  private reaper: NodeJS.Timeout | null = null
  private saveTimer: NodeJS.Timeout | null = null
  private disposed = false
  private binaryPath: string | null = null
  private binaryCheckedAt = 0
  private version: string | null = null

  constructor(options: {
    config: ResolvedWebAutomationConfig
    spawnSubprocess: (spec: SubprocessSpawnSpec) => SubprocessHandle
    logger?: WebAutomationLogger
  }) {
    this.config = options.config
    this.spawnSubprocess = options.spawnSubprocess
    this.logger = options.logger ?? {}
    this.loadPersisted()
  }

  get started(): boolean {
    return this.server !== null
  }

  async start(): Promise<void> {
    if (this.disposed) throw new Error('web automation service is disposed')
    if (this.server && this.ingestPort > 0) return
    if (this.startPromise) return this.startPromise
    this.startPromise = new Promise<void>((resolve, reject) => {
      const server = createServer((req, res) => {
        void this.handleIngestRequest(req, res)
      })
      server.on('error', (err) => {
        if (!this.server) reject(err)
        else this.logger.warn?.(`web-automation ingest server error: ${String(err)}`)
      })
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address()
        if (!addr || typeof addr === 'string') {
          server.close()
          reject(new Error('could not bind web-automation loopback ingest server'))
          return
        }
        this.server = server
        this.ingestPort = addr.port
        this.reaper = setInterval(() => this.reap(), 5000)
        if (this.reaper.unref) this.reaper.unref()
        resolve()
      })
    })
    return this.startPromise
  }

  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    if (this.reaper) clearInterval(this.reaper)
    if (this.saveTimer) clearTimeout(this.saveTimer)
    for (const timer of this.stateTimers.values()) clearTimeout(timer)
    this.stateTimers.clear()
    this.saveNow()
    const handles: SubprocessHandle[] = []
    for (const rec of this.records.values()) {
      if (rec.worker) {
        rec.worker.stoppingSince ??= Date.now()
        handles.push(rec.worker.handle)
        rec.worker.handle.terminate()
      }
      rec.worker = null
    }
    this.workerTokens.clear()
    await Promise.allSettled(handles.map(h => h.waitForExit()))
    this.listeners.clear()
    this.globalListeners.clear()
    if (this.server) {
      const s = this.server
      this.server = null
      await new Promise<void>(resolve => s.close(() => resolve()))
    }
  }

  private stateDir(): string {
    const root = this.config.rootDir ?? join(homedir(), '.gaia', 'web-automation')
    mkdirSync(root, { recursive: true })
    return root
  }

  private loadPersisted(): void {
    try {
      const file = join(this.config.rootDir ?? join(homedir(), '.gaia', 'web-automation'), 'state.json')
      if (!existsSync(file)) return
      const raw = readFileSync(file, 'utf8')
      if (raw.length > 8 * 1024 * 1024) return
      const parsed = JSON.parse(raw) as Partial<PersistedShape>
      if (parsed.version !== 1 || !parsed.actions || typeof parsed.actions !== 'object') return
      for (const [sessionId, rows] of Object.entries(parsed.actions)) {
        if (!Array.isArray(rows)) continue
        const rec = this.recordFor(sessionId)
        rec.actions = rows.slice(-this.config.maxActions).map(row => ({
          id: String(row.id),
          sessionId,
          toolName: String(row.toolName),
          kind: ACTION_KINDS.includes(row.kind) ? row.kind : 'snapshot',
          command: String(row.command).slice(0, 8000),
          spaceName: String(row.spaceName || rec.spaceName),
          pageLabel: String(row.pageLabel || 'p1'),
          startedAt: Number(row.startedAt) || Date.now(),
          durationMs: row.durationMs,
          status: row.status === 'ok' || row.status === 'error' || row.status === 'timeout' ? row.status : 'error',
          resultSummary: row.resultSummary,
        }))
      }
    } catch (error) {
      this.logger.warn?.(`web-automation failed to restore history: ${String(error)}`)
    }
  }

  private saveSoon(): void {
    if (this.saveTimer || this.disposed) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      this.saveNow()
    }, 800)
    if (this.saveTimer.unref) this.saveTimer.unref()
  }

  private saveNow(): void {
    try {
      const dir = this.stateDir()
      const actions: PersistedShape['actions'] = {}
      for (const [sessionId, rec] of this.records) {
        if (rec.actions.length === 0) continue
        actions[sessionId] = rec.actions.slice(-100).map(row => ({
          ...row,
          command: row.command.slice(0, 8000),
          // Persisted interrupted rows become errors on reload, never perpetual running.
          status: row.status === 'running' ? 'error' : row.status,
        }))
      }
      const payload: PersistedShape = { version: 1, actions }
      const file = join(dir, 'state.json')
      const tmp = join(dir, `state.${process.pid}.tmp`)
      writeFileSync(tmp, JSON.stringify(payload), 'utf8')
      renameSync(tmp, file)
    } catch (error) {
      this.logger.warn?.(`web-automation failed to persist history: ${String(error)}`)
    }
  }

  private recordFor(sessionId: string): SessionRecord {
    let rec = this.records.get(sessionId)
    if (!rec) {
      rec = {
        sessionId,
        spaceName: spaceNameForSession(sessionId),
        desiredPageLabel: null,
        status: 'idle',
        statusDetail: null,
        tabs: [],
        activePageLabel: null,
        agentPageLabel: null,
        lastFrameAt: null,
        lastFrameData: null,
        lastFramePageLabel: 'p1',
        lastToolAt: 0,
        visibleStreams: new Set(),
        actions: [],
        worker: null,
      }
      this.records.set(sessionId, rec)
    }
    return rec
  }

  async probeEnvironment(force = false): Promise<{ installed: boolean; version: string | null }> {
    const now = Date.now()
    if (!force && this.binaryCheckedAt > 0 && now - this.binaryCheckedAt < 30_000) {
      return { installed: this.binaryPath !== null, version: this.version }
    }
    const found = findEgoBinary(this.config.egoPath)
    this.binaryPath = found
    this.binaryCheckedAt = now
    if (!found) {
      this.version = null
      return { installed: false, version: null }
    }
    if (this.version !== null && !force) return { installed: true, version: this.version }
    try {
      const raw = await new Promise<string>((resolve, reject) => {
        execFile(found, [...this.globalArgs(), '--version'], { timeout: 8000, windowsHide: true }, (error, stdout, stderr) => {
          if (error && !stdout) reject(error)
          else resolve(`${stdout}\n${stderr}`)
        })
      })
      this.version = parseVersionOutput(raw)
    } catch {
      this.version = null
    }
    return { installed: true, version: this.version }
  }

  private globalArgs(): string[] {
    return this.config.serverName ? [`--ego-server-name=${this.config.serverName}`] : []
  }

  stateOf(rec: SessionRecord): WebAutomationState {
    return {
      sessionId: rec.sessionId,
      installed: this.binaryPath !== null,
      version: this.version,
      spaceName: rec.spaceName,
      status: rec.status,
      statusDetail: rec.statusDetail,
      serverName: this.config.serverName ?? null,
      environments: [...this.config.environments],
      tabs: rec.tabs,
      activePageLabel: rec.desiredPageLabel ?? rec.agentPageLabel ?? rec.activePageLabel,
      lastFrameAt: rec.lastFrameAt,
      mode: this.config.mode,
    }
  }

  stateFor(sessionId: string): WebAutomationState {
    return this.stateOf(this.recordFor(sessionId))
  }

  actionsFor(sessionId: string): WebAutomationAction[] {
    return [...this.recordFor(sessionId).actions]
  }

  cachedFrame(sessionId: string): { data: string; at: number; pageLabel: string } | null {
    const rec = this.recordFor(sessionId)
    if (!rec.lastFrameData || rec.lastFrameAt === null) return null
    return { data: rec.lastFrameData, at: rec.lastFrameAt, pageLabel: rec.lastFramePageLabel }
  }

  subscribeGlobal(listener: (event: WebAutomationGlobalEvent) => void): () => void {
    this.globalListeners.add(listener)
    return () => { this.globalListeners.delete(listener) }
  }

  subscribeSession(sessionId: string, streamId: string, visible: boolean, listener: (event: WebAutomationStreamEvent) => void): () => void {
    void this.start()
    void this.probeEnvironment()
    const rec = this.recordFor(sessionId)
    if (visible) rec.visibleStreams.add(streamId)
    let set = this.listeners.get(sessionId)
    if (!set) {
      set = new Set()
      this.listeners.set(sessionId, set)
    }
    set.add(listener)
    this.evaluateWorker(rec)
    return () => {
      set.delete(listener)
      if (set.size === 0) this.listeners.delete(sessionId)
      rec.visibleStreams.delete(streamId)
      this.evaluateWorker(rec)
    }
  }

  setStreamVisible(sessionId: string, streamId: string, visible: boolean): void {
    const rec = this.recordFor(sessionId)
    if (visible) rec.visibleStreams.add(streamId)
    else rec.visibleStreams.delete(streamId)
    this.evaluateWorker(rec)
  }

  selectPage(sessionId: string, pageLabel: string): void {
    const rec = this.recordFor(sessionId)
    if (typeof pageLabel === 'string' && pageLabel.trim()) {
      rec.desiredPageLabel = pageLabel.trim().slice(0, 64)
      this.evaluateWorker(rec)
    }
  }

  selectEnvironment(_sessionId: string, _serverName: string): { ok: boolean; reason: string } {
    // Named environments are per-process `--ego-server-name` bindings in MVP; switch via config and restart.
    return { ok: false, reason: 'environment-switch-requires-restart' }
  }

  async launchEgo(): Promise<{ ok: boolean; installed: boolean; error?: string }> {
    await this.start()
    const env = await this.probeEnvironment(true)
    if (!env.installed || !this.binaryPath) return { ok: false, installed: false }
    try {
      await this.runRawScript("await listTaskSpaces();\nprocess.stdout.write('@@GAIA_PING@@')", undefined, 30_000)
      this.binaryCheckedAt = 0
      await this.probeEnvironment(true)
      for (const rec of this.records.values()) this.evaluateWorker(rec)
      return { ok: true, installed: true }
    } catch (error) {
      return { ok: false, installed: true, error: String((error as Error)?.message || error) }
    }
  }

  private shouldWorkerRun(rec: SessionRecord): boolean {
    if (this.disposed || rec.status === 'not-installed') return false
    if (rec.visibleStreams.size > 0) return true
    if (Date.now() - rec.lastToolAt < this.config.idleStopMs) {
      const activeCount = [...this.records.values()].filter(r => r.worker !== null).length
      if (activeCount <= 4 || rec.worker !== null) return true
    }
    return false
  }

  private evaluateWorker(rec: SessionRecord): void {
    if (this.disposed) return
    const run = this.shouldWorkerRun(rec)
    if (!run) {
      // The worker receives `stop:true` on its next ingest POST (~200ms); hard-kill is the backstop.
      if (rec.worker && rec.worker.stoppingSince === null) {
        rec.worker.stoppingSince = Date.now()
      }
      return
    }
    // Revival must cancel any pending stop, otherwise the reaper's stop backstop kills a healthy worker.
    if (rec.worker && rec.worker.stoppingSince !== null) {
      rec.worker.stoppingSince = null
    }
    if (!rec.worker && this.ingestPort > 0) {
      void this.startWorker(rec).catch((error) => {
        rec.status = 'degraded'
        rec.statusDetail = String((error as Error)?.message || error).slice(0, 200)
        this.emitState(rec)
      })
    }
  }

  private async startWorker(rec: SessionRecord): Promise<void> {
    if (this.disposed || rec.worker) return
    await this.start()
    const env = await this.probeEnvironment()
    if (!env.installed || !this.binaryPath) {
      rec.status = 'not-installed'
      this.emitState(rec)
      return
    }
    if (rec.worker || this.disposed || !this.shouldWorkerRun(rec)) return
    const token = randomBytes(24).toString('hex')
    const script = buildPreviewWorkerScript({
      port: this.ingestPort,
      token,
      spaceName: rec.spaceName,
      pageLabel: rec.desiredPageLabel ?? rec.activePageLabel,
      intervalMs: this.config.frameIntervalMs,
      quality: this.config.frameQuality,
      scale: this.config.frameScale,
    })
    this.workerTokens.set(token, rec.sessionId)
    const handle = this.spawnSubprocess({
      argv: [this.binaryPath, ...this.globalArgs(), 'nodejs'],
      cwd: this.stateDir(),
      stdio: { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' },
      graceMs: 3000,
    })
    const instance: WorkerInstance = { handle, token, startedAt: Date.now(), lastSeenAt: Date.now(), stoppingSince: null, restartAttempts: 0, stderrTail: '' }
    rec.worker = instance
    handle.stdout?.on('data', () => { /* discard; drain to keep pipe flowing */ })
    handle.stderr?.on('data', (chunk: Buffer | string) => {
      instance.stderrTail = (instance.stderrTail + String(chunk)).slice(-MAX_STDERR_TAIL)
    })
    handle.stdin?.on('error', () => { /* EPIPE when script exits early */ })
    handle.stdin?.end(script, 'utf8')
    if (rec.status !== 'user-control' && rec.status !== 'degraded') rec.status = 'starting'
    this.emitState(rec)
    void handle.done.then((outcome) => {
      this.workerTokens.delete(token)
      if (rec.worker !== instance) return
      rec.worker = null
      this.workerTokens.delete(token)
      const wanted = !this.disposed && this.shouldWorkerRun(rec)
      if (!wanted) {
        if (rec.status !== 'not-installed' && rec.status !== 'user-control') rec.status = 'idle'
        rec.statusDetail = null
        this.emitState(rec)
        return
      }
      instance.restartAttempts += 1
      // A worker that streamed cleanly and later exited on its 30-minute deadline or self-heal is normal:
      // restart it (only rapidly-crashing startups back off). Never leave a frozen picture showing "live".
      const ageMs = Date.now() - instance.startedAt
      const cleanExit = outcome.exitCode === 0 || outcome.exitCode === null
      const livedLong = ageMs >= 60_000
      if (instance.restartAttempts <= 4 || (cleanExit && livedLong)) {
        rec.status = 'degraded'
        rec.statusDetail = (instance.stderrTail.trim().split(/\r?\n/).pop() || `preview restarting (${String(outcome.exitCode)})`).slice(0, 200)
        this.emitState(rec)
        const timer = setTimeout(() => {
          if (!this.disposed) this.evaluateWorker(rec)
        }, Math.min(10_000, 1200 * instance.restartAttempts))
        if (timer.unref) timer.unref()
      } else {
        rec.status = 'degraded'
        rec.statusDetail = instance.stderrTail.trim().slice(-200) || 'preview stopped after repeated failures'
        this.emitState(rec)
      }
    }).catch(() => {
      this.workerTokens.delete(token)
      if (rec.worker === instance) {
        rec.worker = null
        rec.status = 'degraded'
        rec.statusDetail = 'preview subprocess failed'
        this.emitState(rec)
      }
    })
  }

  private reap(): void {
    if (this.disposed) return
    const now = Date.now()
    for (const rec of this.records.values()) {
      // A visible session with a silent worker is not live: flag degraded and recycle the hung worker.
      if (this.shouldWorkerRun(rec) && rec.worker) {
        const sinceSeen = now - rec.worker.lastSeenAt
        if (sinceSeen > WORKER_SILENT_MS) {
          const hung = rec.worker
          rec.status = 'degraded'
          rec.statusDetail = `preview worker silent for ${Math.round(sinceSeen / 1000)}s; restarting`
          this.emitState(rec)
          this.workerTokens.delete(hung.token)
          hung.stoppingSince = now
          rec.worker = null
          hung.handle.terminate()
          this.evaluateWorker(rec)
          continue
        }
        const staleMs = Math.max(3000, this.config.frameIntervalMs * STALE_FRAME_TICKS)
        if (rec.status === 'live' && rec.lastFrameAt !== null && now - rec.lastFrameAt > staleMs) {
          rec.status = 'degraded'
          rec.statusDetail = `no frame for ${Math.round((now - rec.lastFrameAt) / 1000)}s`
          this.emitState(rec)
        }
      }
      this.evaluateWorker(rec)
      if (rec.worker && rec.worker.stoppingSince !== null && now - rec.worker.stoppingSince > 8000) {
        rec.worker.handle.terminate()
        rec.worker.stoppingSince = now
      }
    }
  }

  private async handleIngestRequest(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse): Promise<void> {
    const send = (code: number, body: unknown): void => {
      res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(JSON.stringify(body))
    }
    try {
      if (this.disposed || req.method !== 'POST' || (req.url || '').split('?', 1)[0] !== '/ingest') {
        send(404, { error: 'not found' })
        return
      }
      const auth = req.headers.authorization || ''
      const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
      const sessionId = token ? this.workerTokens.get(token) : undefined
      if (!sessionId) {
        send(401, { error: 'unauthorized' })
        return
      }
      let size = 0
      const chunks: Buffer[] = []
      for await (const chunk of req) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        size += buf.byteLength
        if (size > MAX_INGEST_BYTES) {
          send(413, { error: 'payload too large' })
          req.destroy()
          return
        }
        chunks.push(buf)
      }
      const msg = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>
      const rec = this.recordFor(sessionId)
      if (rec.worker && rec.worker.token === token) rec.worker.lastSeenAt = Date.now()
      const stop = !this.shouldWorkerRun(rec)
      this.applyWorkerMessage(rec, msg)
      const control: Record<string, unknown> = { stop }
      // Follow the agent's page by default; picking a tab in the panel pins it until the next tool call.
      const targetLabel = rec.desiredPageLabel ?? rec.agentPageLabel
      const reportedLabel = typeof msg.pageLabel === 'string' && msg.pageLabel ? msg.pageLabel : null
      if (!stop && targetLabel && reportedLabel !== targetLabel) {
        control.switchPageLabel = targetLabel
      }
      send(200, control)
    } catch {
      if (!res.headersSent) send(400, { error: 'bad request' })
      else res.end()
    }
  }

  private applyWorkerMessage(rec: SessionRecord, msg: Record<string, unknown>): void {
    if (Array.isArray(msg.tabs)) {
      rec.tabs = msg.tabs.filter((t): t is Record<string, unknown> => Boolean(t) && typeof t === 'object').map(t => ({
        label: String(t.label || ''),
        title: String(t.title || ''),
        url: String(t.url || ''),
        active: Boolean(t.active),
      })).filter(t => t.label).slice(0, 20)
    }
    if (typeof msg.spaceName === 'string' && msg.spaceName) rec.spaceName = msg.spaceName
    if (msg.type === 'frame' && typeof msg.data === 'string' && msg.data.length > 0) {
      const label = typeof msg.pageLabel === 'string' && msg.pageLabel ? msg.pageLabel : rec.activePageLabel
      rec.activePageLabel = label
      rec.lastFrameAt = Date.now()
      rec.lastFrameData = msg.data
      rec.lastFramePageLabel = label || 'p1'
      if (rec.status !== 'user-control') rec.status = 'live'
      rec.statusDetail = null
      this.broadcast(rec.sessionId, { type: 'frame', data: msg.data, at: rec.lastFrameAt, pageLabel: label || 'p1' })
      // Emit throttled state updates for title/url chip changes without flooding per frame.
      this.emitStateThrottled(rec)
      return
    }
    if (msg.type === 'status') {
      const reported = typeof msg.status === 'string' ? msg.status : 'idle'
      rec.status = reported === 'idle' || reported === 'user-control' || reported === 'degraded' ? reported : rec.status
      rec.statusDetail = typeof msg.message === 'string' && msg.message !== 'space-not-created' ? msg.message : null
      this.emitState(rec)
      return
    }
    // heartbeat: refresh tab titles occasionally (state emitter is throttled)
    this.emitStateThrottled(rec)
  }

  private stateTimers = new Map<string, NodeJS.Timeout>()

  private emitStateThrottled(rec: SessionRecord): void {
    if (this.stateTimers.has(rec.sessionId)) return
    const timer = setTimeout(() => {
      this.stateTimers.delete(rec.sessionId)
      if (!this.disposed) this.emitState(rec)
    }, 800)
    if (timer.unref) timer.unref()
    this.stateTimers.set(rec.sessionId, timer)
  }

  private emitState(rec: SessionRecord): void {
    this.broadcast(rec.sessionId, { type: 'state', state: this.stateOf(rec) })
  }

  private broadcast(sessionId: string, event: WebAutomationStreamEvent): void {
    const set = this.listeners.get(sessionId)
    if (!set || set.size === 0) return
    for (const listener of [...set]) {
      try { listener(event) } catch { /* subscriber fault isolated */ }
    }
  }

  private broadcastGlobal(event: WebAutomationGlobalEvent): void {
    for (const listener of [...this.globalListeners]) {
      try { listener(event) } catch { /* subscriber fault isolated */ }
    }
  }

  private spawnAndCollect(
    script: string,
    signal: AbortSignal | undefined,
    timeoutMs: number,
    externalCwd?: string,
  ): Promise<{ exitCode: number | null; stdout: string; stderr: string; timedOut: boolean }> {
    return new Promise((resolve, reject) => {
      if (!this.binaryPath) {
        reject(new Error('ego-browser CLI not found; install ego lite first'))
        return
      }
      const abort = new AbortController()
      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        abort.abort(new Error('web tool timeout'))
      }, timeoutMs)
      const combined = signal ? AbortSignal.any([signal, abort.signal]) : abort.signal
      let handle: SubprocessHandle
      try {
        handle = this.spawnSubprocess({
          argv: [this.binaryPath, ...this.globalArgs(), 'nodejs'],
          cwd: externalCwd || this.stateDir(),
          stdio: { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' },
          graceMs: 4000,
          signal: combined,
        })
      } catch (error) {
        clearTimeout(timer)
        reject(error)
        return
      }
      let stdout = ''
      let stderr = ''
      handle.stdout?.on('data', (chunk: Buffer | string) => {
        if (stdout.length < MAX_TOOL_STDOUT_BYTES) stdout += String(chunk)
      })
      handle.stderr?.on('data', (chunk: Buffer | string) => {
        stderr = (stderr + String(chunk)).slice(-MAX_STDERR_TAIL)
      })
      handle.stdin?.on('error', () => { /* EPIPE when child aborts */ })
      try { handle.stdin?.end(script, 'utf8') } catch { /* already ended */ }
      const onExternalAbort = (): void => {
        try { handle.terminate() } catch { /* already gone */ }
      }
      signal?.addEventListener('abort', onExternalAbort, { once: true })
      handle.done.then((outcome) => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', onExternalAbort)
        resolve({ exitCode: outcome.exitCode, stdout, stderr, timedOut })
      }).catch((error) => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', onExternalAbort)
        reject(error)
      })
    })
  }

  private async runRawScript(script: string, signal: AbortSignal | undefined, timeoutMs: number): Promise<string> {
    const env = await this.probeEnvironment()
    if (!env.installed || !this.binaryPath) {
      for (const rec of this.records.values()) {
        rec.status = 'not-installed'
        this.emitState(rec)
      }
      throw new Error('未检测到 ego lite 浏览器（ego-browser CLI 不存在），请先安装官方 ego lite。')
    }
    const result = await this.spawnAndCollect(script, signal, timeoutMs)
    if (result.timedOut) throw new Error('浏览器操作超时（可能是 ego lite 窗口被遮挡、页面弹窗或加载缓慢）')
    if (signal?.aborted) throw new Error('浏览器操作已取消')
    return result.stdout
  }

  private updateTabsFromToolResult(rec: SessionRecord, value: unknown): void {
    if (!value || typeof value !== 'object') return
    const record = value as Record<string, unknown>
    if (Array.isArray(record.tabs)) {
      const tabs: WebAutomationPageInfo[] = []
      for (const raw of record.tabs as ToolTabSummary[]) {
        if (raw && typeof raw.label === 'string' && raw.label) {
          tabs.push({ label: raw.label, title: String(raw.title || ''), url: String(raw.url || ''), active: Boolean(raw.active) })
        }
      }
      rec.tabs = tabs
    }
    if (typeof record.pageLabel === 'string' && record.pageLabel) {
      rec.agentPageLabel = record.pageLabel
      rec.activePageLabel = record.pageLabel
      rec.desiredPageLabel = null
    }
    if (typeof record.spaceName === 'string' && record.spaceName) rec.spaceName = record.spaceName
    this.emitState(rec)
  }

  /** Shared execution wrapper for the `web_open` tool. */
  async runWebOpen(
    sessionId: string,
    args: { url: string; pageLabel?: string | undefined },
    signal: AbortSignal | undefined,
  ): Promise<{ spaceName: string; pageLabel: string; url: string; title: string }> {
    const rec = this.recordFor(sessionId)
    rec.lastToolAt = Date.now()
    this.evaluateWorker(rec)
    const script = buildWebOpenScript({ spaceName: rec.spaceName, url: args.url, pageLabel: args.pageLabel })
    const stdout = await this.runRawScript(script, signal, 90_000)
    const outcome = parseToolResult(stdout)
    if (!outcome.ok) throw Object.assign(new Error(outcome.error), { egoCode: outcome.code })
    const value = outcome.value as { spaceName: string; pageLabel: string; url: string; title: string }
    rec.spaceName = value.spaceName || rec.spaceName
    this.updateTabsFromToolResult(rec, value)
    return value
  }

  /** Shared execution wrapper for the `web_evaluate` tool. */
  async runWebEvaluate(
    sessionId: string,
    args: { code: string; pageLabel?: string | undefined; timeoutMs?: number | undefined },
    signal: AbortSignal | undefined,
  ): Promise<{ valueText: string; truncated: boolean; url: string; title: string }> {
    const rec = this.recordFor(sessionId)
    rec.lastToolAt = Date.now()
    this.evaluateWorker(rec)
    const script = buildWebEvaluateScript({
      spaceName: rec.spaceName,
      code: args.code,
      pageLabel: args.pageLabel,
      timeoutMs: args.timeoutMs ?? 20_000,
      maxChars: this.config.maxOutputChars,
    })
    const timeoutBudget = Math.min(80_000, Math.max(10_000, (args.timeoutMs ?? 20_000) + 15_000))
    const stdout = await this.runRawScript(script, signal, timeoutBudget)
    const outcome = parseToolResult(stdout)
    if (!outcome.ok) throw Object.assign(new Error(outcome.error), { egoCode: outcome.code })
    const value = outcome.value as { valueText: string; truncated: boolean; url: string; title: string }
    this.updateTabsFromToolResult(rec, value)
    return value
  }

  /** Shared execution wrapper for the `web_snapshot` tool. */
  async runWebSnapshot(
    sessionId: string,
    args: { pageLabel?: string | undefined },
    signal: AbortSignal | undefined,
  ): Promise<{ text: string; url: string; title: string }> {
    const rec = this.recordFor(sessionId)
    rec.lastToolAt = Date.now()
    this.evaluateWorker(rec)
    const script = buildWebSnapshotScript({ spaceName: rec.spaceName, pageLabel: args.pageLabel, maxChars: this.config.maxOutputChars })
    const stdout = await this.runRawScript(script, signal, 40_000)
    const outcome = parseToolResult(stdout)
    if (!outcome.ok) throw Object.assign(new Error(outcome.error), { egoCode: outcome.code })
    const value = outcome.value as { text: string; url: string; title: string }
    this.updateTabsFromToolResult(rec, value)
    return value
  }

  /** Shared execution wrapper for the `web_screenshot` tool: captures the page and writes it under the state dir. */
  async runWebScreenshot(
    sessionId: string,
    args: { pageLabel?: string | undefined; format?: 'png' | 'jpeg' | undefined; fileName?: string | undefined; scale?: number | undefined },
    signal: AbortSignal | undefined,
  ): Promise<{ path: string; url: string; title: string; bytes: number }> {
    const rec = this.recordFor(sessionId)
    rec.lastToolAt = Date.now()
    this.evaluateWorker(rec)
    const format = args.format === 'jpeg' ? 'jpeg' : 'png'
    const scale = Math.min(3, Math.max(1, Math.round(args.scale ?? this.config.frameScale)))
    const script = buildWebScreenshotScript({
      spaceName: rec.spaceName,
      pageLabel: args.pageLabel,
      format,
      quality: this.config.frameQuality,
      scale,
    })
    const stdout = await this.runRawScript(script, signal, 60_000)
    const outcome = parseToolResult(stdout)
    if (!outcome.ok) throw Object.assign(new Error(outcome.error), { egoCode: outcome.code })
    const value = outcome.value as {
      data?: unknown
      url?: unknown
      title?: unknown
      pageLabel?: unknown
      spaceName?: unknown
      tabs?: unknown
    }
    const buffer = Buffer.from(asString(value.data), 'base64')
    if (buffer.byteLength === 0) throw new Error('ego lite returned an empty screenshot')
    const dir = join(this.stateDir(), 'shots')
    mkdirSync(dir, { recursive: true })
    const safe = (args.fileName ?? '').replace(/[^\w.-]/g, '').replace(/^\.+/, '').slice(0, 64)
    const stem = safe.includes('.') ? safe : `${safe || 'page'}.${format === 'jpeg' ? 'jpg' : 'png'}`
    const file = join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${stem}`)
    writeFileSync(file, buffer)
    this.updateTabsFromToolResult(rec, value)
    return { path: file, url: asString(value.url), title: asString(value.title), bytes: buffer.byteLength }
  }

  /** Shared execution wrapper for the `web_console` tool. */
  async runWebConsole(
    sessionId: string,
    args: { pageLabel?: string | undefined; limit?: number | undefined; peek?: boolean | undefined },
    signal: AbortSignal | undefined,
  ): Promise<{ messages: Array<{ level: string; text: string; at: number }>; count: number; url: string; title: string }> {
    const rec = this.recordFor(sessionId)
    rec.lastToolAt = Date.now()
    this.evaluateWorker(rec)
    const limit = Math.min(200, Math.max(1, Math.floor(args.limit ?? 50)))
    const script = buildWebConsoleScript({
      spaceName: rec.spaceName,
      pageLabel: args.pageLabel,
      limit,
      peek: args.peek === true,
    })
    const stdout = await this.runRawScript(script, signal, 60_000)
    const outcome = parseToolResult(stdout)
    if (!outcome.ok) throw Object.assign(new Error(outcome.error), { egoCode: outcome.code })
    const value = outcome.value as {
      messages?: unknown
      url?: unknown
      title?: unknown
      pageLabel?: unknown
      spaceName?: unknown
      tabs?: unknown
    }
    const rows = Array.isArray(value.messages) ? value.messages : []
    const messages = rows.slice(0, limit).map((entry) => {
      const row = (entry && typeof entry === 'object' ? entry : {}) as { level?: unknown; text?: unknown; at?: unknown }
      return {
        level: asString(row.level) || 'log',
        text: asString(row.text),
        at: typeof row.at === 'number' ? row.at : 0,
      }
    })
    this.updateTabsFromToolResult(rec, value)
    return { messages, count: messages.length, url: asString(value.url), title: asString(value.title) }
  }

  /** Record tool lifecycle for the right-panel action table and global auto-open events. */
  recordStart(sessionId: string, toolName: string, command: string, callId: string | undefined, pageLabel?: string): string {
    const rec = this.recordFor(sessionId)
    rec.lastToolAt = Date.now()
    const id = callId && callId.length > 0 ? callId : randomBytes(12).toString('hex')
    const action: WebAutomationAction = {
      id,
      sessionId,
      toolName,
      kind: actionKindForTool(toolName),
      command: command.slice(0, 32_000),
      spaceName: rec.spaceName,
      pageLabel: pageLabel || rec.activePageLabel || 'p1',
      startedAt: Date.now(),
      durationMs: undefined,
      status: 'running',
      resultSummary: undefined,
    }
    // Avoid duplicating if retried with the same callId.
    const existing = rec.actions.findIndex(a => a.id === id)
    if (existing >= 0) rec.actions.splice(existing, 1)
    rec.actions.push(action)
    if (rec.actions.length > this.config.maxActions) rec.actions.splice(0, rec.actions.length - this.config.maxActions)
    this.saveSoon()
    this.broadcast(sessionId, { type: 'action-upsert', action })
    this.broadcastGlobal({ type: 'tool-started', sessionId })
    this.evaluateWorker(rec)
    return id
  }

  recordFinish(
    sessionId: string,
    actionId: string,
    status: WebAutomationActionStatus,
    summary: string | undefined,
    durationMs?: number,
  ): void {
    const rec = this.recordFor(sessionId)
    const row = rec.actions.find(a => a.id === actionId)
    if (!row) return
    row.status = status
    row.durationMs = durationMs ?? Math.max(0, Date.now() - row.startedAt)
    row.resultSummary = summary === undefined ? undefined : summary.slice(0, 600)
    row.pageLabel = rec.activePageLabel || row.pageLabel
    row.spaceName = rec.spaceName
    this.saveSoon()
    this.broadcast(sessionId, { type: 'action-upsert', action: { ...row } })
  }

  isWebAutomationTool(toolName: string): toolName is WebAutomationToolName {
    return toolName === WEB_OPEN_TOOL
      || toolName === WEB_EVALUATE_TOOL
      || toolName === WEB_SCREENSHOT_TOOL
      || toolName === WEB_CONSOLE_TOOL
      || (this.config.includeSnapshotTool && toolName === WEB_SNAPSHOT_TOOL)
  }
}
