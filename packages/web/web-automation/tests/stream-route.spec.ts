import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { apply } from '../src/index.ts'
import type { WebAutomationService } from '../src/service.ts'
import type { WebAutomationStreamEvent } from '../src/types.ts'

interface FakeRoute {
  path: string
  methods: string[]
  fetch: (request: Request) => Promise<Response>
}

async function mountRoutes(): Promise<{
  routes: Map<string, FakeRoute>
  service: WebAutomationService
  dispose: () => Promise<void>
}> {
  const rootDir = mkdtempSync(join(tmpdir(), 'gaia-stream-route-'))
  const routes = new Map<string, FakeRoute>()
  const cleanups: Array<() => void | Promise<void>> = []
  let service!: WebAutomationService
  const ctx = {
    connection: {
      fetch: {
        register: (route: FakeRoute) => {
          routes.set(route.path, route)
          return async (): Promise<void> => {}
        },
      },
    },
    reflect: {
      provide: (_name: string, value: unknown) => {
        service = value as WebAutomationService
        return () => {}
      },
    },
    subprocess: { spawn: () => { throw new Error('test does not spawn ego') } },
    effect: (fn: () => unknown) => {
      const result = fn()
      if (typeof result === 'function') cleanups.push(result as () => void | Promise<void>)
    },
    logger: { info: () => {}, warn: () => {} },
  }
  apply(ctx as never, { rootDir } as never)
  return {
    routes,
    get service() { return service },
    async dispose() {
      for (const fn of cleanups.splice(0).reverse()) await fn()
      rmSync(rootDir, { recursive: true, force: true })
    },
  }
}

function publish(service: WebAutomationService, sessionId: string, event: WebAutomationStreamEvent): void {
  ;(service as unknown as { broadcast: (s: string, e: WebAutomationStreamEvent) => void }).broadcast(sessionId, event)
}

describe('web-automation /stream SSE route', () => {
  const cleanups: Array<() => Promise<void>> = []

  afterEach(async () => {
    for (const fn of cleanups.splice(0)) await fn()
  })

  it('keeps streaming frames and action-upserts past the first megabytes without closing the stream', async () => {
    const mounted = await mountRoutes()
    cleanups.push(mounted.dispose)
    const route = mounted.routes.get('/api/web-automation/stream')!
    expect(route).toBeTruthy()

    const controller = new AbortController()
    const response = await route.fetch(new Request(
      'http://local/api/web-automation/stream?sessionId=sse-long&streamId=st1&visible=1',
      { signal: controller.signal },
    ))
    expect(response.status).toBe(200)
    const reader = response.body!.getReader()
    cleanups.push(async () => {
      controller.abort()
      await Promise.race([reader.cancel().catch(() => {}), new Promise(resolve => setTimeout(resolve, 500))])
    })

    const seenFrames: string[] = []
    let sawInit = false
    let sawFinalAction = false
    let streamClosed = false
    let pending = ''
    const decoder = new TextDecoder()

    const pump = (async () => {
      while (true) {
        const { done, value } = await reader.read()
        if (done) { streamClosed = true; break }
        pending += decoder.decode(value, { stream: true })
        let sep = pending.indexOf('\n\n')
        while (sep !== -1) {
          const chunk = pending.slice(0, sep)
          pending = pending.slice(sep + 2)
          sep = pending.indexOf('\n\n')
          if (!chunk.startsWith('data: ')) continue
          const event = JSON.parse(chunk.slice(6)) as { type: string; data?: string; action?: { command?: string } }
          if (event.type === 'init') sawInit = true
          if (event.type === 'frame' && event.data) seenFrames.push(event.data.slice(0, 12))
          if (event.action?.command === 'FINAL_MARKER_AFTER_8MB') sawFinalAction = true
        }
      }
    })()

    for (let i = 1; i <= 120 && !sawInit; i++) {
      await new Promise(resolve => setTimeout(resolve, 5))
    }
    expect(sawInit).toBe(true)

    // 120 frames x ~70KB base64 (~8.4MB total): realistic live preview over ~40 seconds at 3fps.
    const expectedIds: string[] = []
    for (let i = 1; i <= 120; i++) {
      const tag = `F${String(i).padStart(3, '0')}_`
      expectedIds.push(tag)
      publish(mounted.service, 'sse-long', { type: 'frame', data: tag.padEnd(70_000, 'x'), at: i, pageLabel: 'p1' })
      publish(mounted.service, 'sse-long', {
        type: 'action-upsert',
        action: {
          id: `a${i}`, sessionId: 'sse-long', toolName: 'web_evaluate', kind: 'evaluate',
          command: i === 120 ? 'FINAL_MARKER_AFTER_8MB' : `cmd ${i}`, spaceName: 'sp', pageLabel: 'p1',
          startedAt: Date.now(), durationMs: 10, status: 'ok', resultSummary: undefined,
        },
      })
    }

    const deadline = Date.now() + 3000
    while (!sawFinalAction && !streamClosed && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 20) as never)
    }

    expect({
      streamClosed,
      lastFrameSeen: seenFrames.at(-1)?.slice(0, 5),
      lastExpectedTag: expectedIds.at(-1)!.slice(0, 5),
      sawFinalAction,
    }).toEqual({
      streamClosed: false,
      lastFrameSeen: expectedIds.at(-1)!.slice(0, 5),
      lastExpectedTag: expectedIds.at(-1)!.slice(0, 5),
      sawFinalAction: true,
    })
    void pump.catch(() => {})
  })

  it('does not sever long-lived SSE streams on cumulative non-frame traffic', async () => {
    const mounted = await mountRoutes()
    cleanups.push(mounted.dispose)
    const route = mounted.routes.get('/api/web-automation/stream')!
    const controller = new AbortController()
    const response = await route.fetch(new Request(
      'http://local/api/web-automation/stream?sessionId=sse-close&streamId=st2&visible=1',
      { signal: controller.signal },
    ))
    expect(response.status).toBe(200)
    const reader = response.body!.getReader()
    cleanups.push(async () => {
      controller.abort()
      await Promise.race([reader.cancel().catch(() => {}), new Promise(resolve => setTimeout(resolve, 500))])
    })

    let sawFinal = false
    let closed = false
    const decoder = new TextDecoder()
    const pump = (async () => {
      while (true) {
        const { done, value } = await reader.read()
        if (done) { closed = true; break }
        if (decoder.decode(value, { stream: true }).includes('AFTER_12MB_RELIABLE')) sawFinal = true
      }
    })()

    // 12,000 reliable events > 12MB cumulative: the old implementation closed the stream at 4MB.
    for (let i = 0; i < 12_000; i++) {
      publish(mounted.service, 'sse-close', {
        type: 'action-upsert',
        action: {
          id: `b${i}`, sessionId: 'sse-close', toolName: 'web_evaluate', kind: 'evaluate',
          command: 'z'.repeat(1000), spaceName: 'sp', pageLabel: 'p1',
          startedAt: i, durationMs: 1, status: 'ok', resultSummary: undefined,
        },
      })
    }
    publish(mounted.service, 'sse-close', {
      type: 'action-upsert',
      action: {
        id: 'final', sessionId: 'sse-close', toolName: 'web_evaluate', kind: 'evaluate',
        command: 'AFTER_12MB_RELIABLE', spaceName: 'sp', pageLabel: 'p1',
        startedAt: 12_001, durationMs: 1, status: 'ok', resultSummary: undefined,
      },
    })

    const deadline = Date.now() + 3000
    while (!sawFinal && !closed && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 20))
    }

    expect({ sawFinal, closed }).toEqual({ sawFinal: true, closed: false })
    void pump.catch(() => {})
  })
})
