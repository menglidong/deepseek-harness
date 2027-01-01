/** Host plugin for built-in web automation: service, ingest listener, and owner-authenticated API routes. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import { WebAutomationService } from './service.ts'
import type {
  ResolvedWebAutomationConfig,
  WebAutomationConfig,
  WebAutomationGlobalEvent,
  WebAutomationMode,
  WebAutomationStreamEvent,
} from './types.ts'

export type {
  WebAutomationAction,
  WebAutomationConfig,
  WebAutomationMode,
  WebAutomationState,
  WebAutomationStreamEvent,
} from './types.ts'

export const inject = ['subprocess', 'connection']

function boundedInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

function resolveConfig(raw: WebAutomationConfig | undefined): ResolvedWebAutomationConfig {
  const cfg = raw ?? {}
  const mode: WebAutomationMode = cfg.mode === 'script' ? 'script' : 'tools'
  return {
    mode,
    includeSnapshotTool: cfg.includeSnapshotTool !== false,
    egoPath: typeof cfg.egoPath === 'string' && cfg.egoPath ? cfg.egoPath : undefined,
    serverName: typeof cfg.serverName === 'string' && cfg.serverName ? cfg.serverName : undefined,
    environments: Array.isArray(cfg.environments) ? cfg.environments.filter(e => typeof e === 'string' && e) : [],
    frameQuality: boundedInt(cfg.frameQuality, 30, 90, 85),
    frameIntervalMs: boundedInt(cfg.frameIntervalMs, 80, 2000, 200),
    frameScale: boundedInt(cfg.frameScale, 1, 3, 2),
    idleStopMs: boundedInt(cfg.idleStopMs, 5_000, 600_000, 20_000),
    maxActions: boundedInt(cfg.maxActions, 20, 1000, 200),
    maxOutputChars: boundedInt(cfg.maxOutputChars, 1000, 120_000, 30_000),
    rootDir: typeof cfg.rootDir === 'string' && cfg.rootDir ? cfg.rootDir : undefined,
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
}

function stringField(body: unknown, key: string, maxLength: number): string | null {
  if (!body || typeof body !== 'object') return null
  const value = (body as Record<string, unknown>)[key]
  if (typeof value !== 'string' || !value || value.length > maxLength) return null
  return value
}

function sseResponse(
  request: Request,
  subscribe: (push: (event: unknown) => void, sendRaw: (text: string) => void) => () => void,
): Response {
  const encoder = new TextEncoder()
  let cleanup: (() => void) | null = null
  let closed = false
  let queuedApprox = 0

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const sendRaw = (text: string): void => {
        if (closed) return
        try {
          controller.enqueue(encoder.encode(text))
        } catch {
          closed = true
          cleanup?.()
        }
      }
      const push = (event: unknown): void => {
        if (closed) return
        const record = event as { type?: string } | null
        // Slow consumer protection: drop intermediate frames rather than growing memory unboundedly.
        if (record && record.type === 'frame' && queuedApprox > 1_500_000) return
        const line = `data: ${JSON.stringify(event)}\n\n`
        queuedApprox += line.length
        sendRaw(line)
        if (queuedApprox > 4_000_000) {
          closed = true
          cleanup?.()
          try { controller.close() } catch { /* already closed */ }
        }
      }
      cleanup = subscribe(push, sendRaw)
      const onAbort = (): void => {
        if (closed) return
        closed = true
        cleanup?.()
        cleanup = null
        try { controller.close() } catch { /* already closed */ }
      }
      if (request.signal.aborted) onAbort()
      else request.signal.addEventListener('abort', onAbort, { once: true })
    },
    cancel() {
      closed = true
      cleanup?.()
      cleanup = null
    },
  })

  return new Response(stream, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
    },
  })
}

/** Cordis Host plugin entry. */
export function apply(ctx: Context, rawConfig?: WebAutomationConfig): void {
  const config = resolveConfig(rawConfig)
  const service = new WebAutomationService({
    config,
    spawnSubprocess: spec => ctx.subprocess.spawn(spec),
    logger: {
      info: message => ctx.logger?.info?.(message),
      warn: message => ctx.logger?.warn?.(message),
    },
  })

  ctx.effect(() => ctx.reflect.provide('webAutomationService', service), 'web-automation: provide service')

  const routeDisposers: Array<() => Promise<void>> = []
  routeDisposers.push(ctx.connection.fetch.register({
    path: '/api/web-automation/visibility',
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      const body = await request.json().catch(() => null)
      const sessionId = stringField(body, 'sessionId', 128)
      const streamId = stringField(body, 'streamId', 128)
      if (!sessionId || !streamId) return jsonResponse({ error: 'sessionId and streamId are required' }, 400)
      const visible = Boolean((body as Record<string, unknown>).visible)
      service.setStreamVisible(sessionId, streamId, visible)
      return jsonResponse({ ok: true })
    },
  }))

  routeDisposers.push(ctx.connection.fetch.register({
    path: '/api/web-automation/select-page',
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      const body = await request.json().catch(() => null)
      const sessionId = stringField(body, 'sessionId', 128)
      const pageLabel = stringField(body, 'pageLabel', 64)
      if (!sessionId || !pageLabel) return jsonResponse({ error: 'sessionId and pageLabel are required' }, 400)
      service.selectPage(sessionId, pageLabel)
      return jsonResponse({ ok: true })
    },
  }))

  routeDisposers.push(ctx.connection.fetch.register({
    path: '/api/web-automation/launch',
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch() {
      const result = await service.launchEgo()
      return jsonResponse(result, result.ok ? 200 : 503)
    },
  }))

  routeDisposers.push(ctx.connection.fetch.register({
    path: '/api/web-automation/state',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch(request) {
      const sessionId = new URL(request.url).searchParams.get('sessionId') || ''
      if (!sessionId || sessionId.length > 128) return jsonResponse({ error: 'sessionId is required' }, 400)
      await service.probeEnvironment()
      return jsonResponse({ state: service.stateFor(sessionId), actions: service.actionsFor(sessionId) })
    },
  }))

  routeDisposers.push(ctx.connection.fetch.register({
    path: '/api/web-automation/stream',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch(request) {
      const params = new URL(request.url).searchParams
      const sessionId = params.get('sessionId') || ''
      const streamId = params.get('streamId') || ''
      if (!sessionId || sessionId.length > 128 || !streamId || streamId.length > 128) {
        return jsonResponse({ error: 'sessionId and streamId are required' }, 400)
      }
      const visible = params.get('visible') !== '0'
      return sseResponse(request, (push, sendRaw) => {
        sendRaw(': connected\n\n')
        push({ type: 'init', state: service.stateFor(sessionId), actions: service.actionsFor(sessionId) } satisfies WebAutomationStreamEvent)
        const cached = service.cachedFrame(sessionId)
        if (cached) push({ type: 'frame', ...cached } satisfies WebAutomationStreamEvent)
        void service.probeEnvironment().then(() => {
          push({ type: 'state', state: service.stateFor(sessionId) } satisfies WebAutomationStreamEvent)
        }).catch(() => { /* ignore probe failure */ })
        const unsubscribe = service.subscribeSession(sessionId, streamId, visible, event => push(event))
        const heartbeat = setInterval(() => sendRaw(': ping\n\n'), 15_000)
        if (heartbeat.unref) heartbeat.unref()
        return () => {
          clearInterval(heartbeat)
          unsubscribe()
        }
      })
    },
  }))

  routeDisposers.push(ctx.connection.fetch.register({
    path: '/api/web-automation/events',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch(request) {
      return sseResponse(request, (push, sendRaw) => {
        sendRaw(': connected\n\n')
        const unsubscribe = service.subscribeGlobal(event => push(event as WebAutomationGlobalEvent))
        const heartbeat = setInterval(() => sendRaw(': ping\n\n'), 20_000)
        if (heartbeat.unref) heartbeat.unref()
        return () => {
          clearInterval(heartbeat)
          unsubscribe()
        }
      })
    },
  }))

  void service.start().then(() => service.probeEnvironment()).catch((error: unknown) => {
    ctx.logger?.warn?.(`web-automation failed to start: ${String((error as Error)?.message || error)}`)
  })

  ctx.effect(() => async () => {
    for (const dispose of routeDisposers.splice(0).reverse()) {
      try { await dispose() } catch { /* route already removed */ }
    }
    await service.dispose()
  }, 'web-automation: dispose service')
}
