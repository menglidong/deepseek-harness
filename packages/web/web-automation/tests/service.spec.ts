import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import type { SubprocessHandle, SubprocessSpawnSpec } from '@deepseek-ai/dsh-subprocess'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WebAutomationService } from '../src/service.ts'
import type { ResolvedWebAutomationConfig, WebAutomationStreamEvent } from '../src/types.ts'

interface FakeChild {
  spec: SubprocessSpawnSpec
  script: string
  handle: SubprocessHandle
  terminate: ReturnType<typeof vi.fn>
  finish: (code: number | null) => void
}

function makeFakeSpawner() {
  const children: FakeChild[] = []
  const spawn = (spec: SubprocessSpawnSpec): SubprocessHandle => {
    const stdout = new PassThrough()
    const stderr = new PassThrough()
    const stdin = new PassThrough()
    const emitter = new EventEmitter()
    let resolveDone!: (outcome: { exitCode: number | null; signal: null }) => void
    const done = new Promise<{ exitCode: number | null; signal: null }>((resolve) => { resolveDone = resolve })
    const chunks: string[] = []
    stdin.on('data', c => chunks.push(String(c)))
    let scriptText = ''
    stdin.on('end', () => { scriptText = chunks.join('') })
    const terminate = vi.fn(() => {
      resolveDone({ exitCode: null, signal: null })
    })
    const handle = {
      stdin,
      stdout,
      stderr,
      control: undefined,
      collected: {},
      done,
      terminate,
      waitForExit: async () => true,
    } as unknown as SubprocessHandle
    const child: FakeChild = {
      spec,
      get script() { return scriptText },
      handle,
      terminate,
      finish: code => resolveDone({ exitCode: code, signal: null }),
    }
    children.push(child)
    void emitter
    return handle
  }
  return { spawn, children }
}

function postIngest(port: number, token: string | undefined, body: unknown): Promise<Response> {
  return fetch(`http://127.0.0.1:${port}/ingest`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  })
}

function makeConfig(rootDir: string): ResolvedWebAutomationConfig {
  return {
    mode: 'tools',
    includeSnapshotTool: true,
    egoPath: process.execPath, // existing executable so probeEnvironment finds a real binary; spawner is faked
    serverName: undefined,
    environments: [],
    frameQuality: 60,
    frameIntervalMs: 120,
    frameScale: 2,
    idleStopMs: 90_000,
    maxActions: 50,
    maxOutputChars: 30_000,
    rootDir,
  }
}

describe('WebAutomationService', () => {
  const dirs: string[] = []
  const services: WebAutomationService[] = []

  afterEach(async () => {
    for (const s of services.splice(0)) await s.dispose()
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
    vi.restoreAllMocks()
  })

  it('authenticates ingest tokens, streams frames, and honors stop control', async () => {
    const rootDir = mkdtempSync(join(tmpdir(), 'gaia-webauto-'))
    dirs.push(rootDir)
    const fake = makeFakeSpawner()
    const service = new WebAutomationService({ config: makeConfig(rootDir), spawnSubprocess: fake.spawn })
    services.push(service)
    await service.start()
    const port = (service as unknown as { ingestPort: number }).ingestPort

    const events: WebAutomationStreamEvent[] = []
    const unsubscribe = service.subscribeSession('session-1', 'stream-1', true, e => events.push(e))
    await vi.waitFor(() => expect(fake.children.length).toBe(1), { timeout: 5000 })

    const script = fake.children[0]!.script
    const token = /const TOKEN = "([^"]+)";/.exec(script)?.[1]
    expect(token).toBeTruthy()
    const ingestUrl = `http://127.0.0.1:${port}/ingest`
    const send = (authToken: string, body: unknown): Promise<Response> => postIngest(port, authToken, body)
    void ingestUrl

    expect((await send('wrong-token', { type: 'heartbeat' })).status).toBe(401)

    const tabs = [{ label: 'p1', title: '个人主页', url: 'https://juejin.cn/user/1', active: true }]
    const okRes = await send(token!, { type: 'frame', spaceName: 'gaia-x', pageLabel: 'p1', tabs, data: 'AAAA', at: Date.now() })
    expect(okRes.status).toBe(200)
    expect(await okRes.json()).toEqual({ stop: false })

    const frames = events.filter(e => e.type === 'frame')
    expect(frames.length).toBeGreaterThan(0)
    expect(service.stateFor('session-1').status).toBe('live')
    expect(service.stateFor('session-1').tabs[0]?.title).toBe('个人主页')
    expect(service.cachedFrame('session-1')?.data).toBe('AAAA')

    // Selecting another page makes Host request a switch on the next ingest response.
    service.selectPage('session-1', 'p2')
    const switchRes = await send(token!, { type: 'heartbeat', pageLabel: 'p1', tabs })
    expect(await switchRes.json()).toEqual({ stop: false, switchPageLabel: 'p2' })

    // Unsubscribing the last visible stream (with no recent tool call) makes next ingest return stop:true.
    unsubscribe()
    await send(token!, { type: 'heartbeat', pageLabel: 'p1', tabs })
    const stopRes = await send(token!, { type: 'heartbeat', pageLabel: 'p1', tabs })
    expect(await stopRes.json()).toEqual({ stop: true })
  })

  it('follows the agent page without a user pin and flags a frozen picture', async () => {
    const rootDir = mkdtempSync(join(tmpdir(), 'gaia-webauto-follow-'))
    dirs.push(rootDir)
    const fake = makeFakeSpawner()
    const service = new WebAutomationService({ config: makeConfig(rootDir), spawnSubprocess: fake.spawn })
    services.push(service)
    await service.start()
    const port = (service as unknown as { ingestPort: number }).ingestPort
    const internals = service as unknown as {
      records: Map<string, { lastFrameAt: number | null }>
      updateTabsFromToolResult: (rec: unknown, value: unknown) => void
      reap: () => void
    }

    const events: WebAutomationStreamEvent[] = []
    service.subscribeSession('sess-f', 'stream-f', true, e => events.push(e))
    await vi.waitFor(() => { expect(fake.children.length).toBe(1) }, { timeout: 5000 })
    const token = /const TOKEN = "([^"]+)";/.exec(fake.children[0]!.script)?.[1]
    const send = (body: unknown) => fetch(`http://127.0.0.1:${port}/ingest`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
    const tabs = [
      { label: 'p1', title: '登录', url: 'http://127.0.0.1:5666/auth/login', active: false },
      { label: 'p2', title: '前端路由', url: 'http://127.0.0.1:5666/sys/menu/routeList', active: true },
    ]

    const first = await send({ type: 'frame', pageLabel: 'p1', tabs, data: 'AAAA', at: Date.now() })
    expect(await first.json()).toEqual({ stop: false })
    expect(service.stateFor('sess-f').status).toBe('live')
    expect(events.filter(e => e.type === 'frame').length).toBe(1)

    // The agent moved to p2 on its own; with no pinned tab the preview must be told to switch.
    internals.updateTabsFromToolResult(internals.records.get('sess-f'), { pageLabel: 'p2', spaceName: 'gaia-x', tabs })
    expect(service.stateFor('sess-f').activePageLabel).toBe('p2')
    expect(await (await send({ type: 'heartbeat', pageLabel: 'p1', tabs, at: Date.now() })).json())
      .toEqual({ stop: false, switchPageLabel: 'p2' })

    // Frames stopped but the worker still heartbeats: "operating" must not keep claiming a live picture.
    internals.records.get('sess-f')!.lastFrameAt = Date.now() - 60_000
    internals.reap()
    expect(service.stateFor('sess-f').status).toBe('degraded')
    expect(service.stateFor('sess-f').statusDetail).toContain('no frame for')
  })

  it('cancels pending stop on revival and recycles workers that stop sending heartbeats', async () => {
    const rootDir = mkdtempSync(join(tmpdir(), 'gaia-webauto-reap-'))
    dirs.push(rootDir)
    const fake = makeFakeSpawner()
    const service = new WebAutomationService({ config: makeConfig(rootDir), spawnSubprocess: fake.spawn })
    services.push(service)
    await service.start()
    const port = (service as unknown as { ingestPort: number }).ingestPort
    const internals = service as unknown as {
      records: Map<string, { worker: { lastSeenAt: number; stoppingSince: number | null; handle: SubprocessHandle } | null }>
      reap: () => void
    }

    service.subscribeSession('sess-r', 'stream-r1', true, () => {})
    await vi.waitFor(() => { expect(fake.children.length).toBe(1) }, { timeout: 5000 })
    const first = internals.records.get('sess-r')!.worker!
    const token = /const TOKEN = "([^"]+)";/.exec(fake.children[0]!.script)?.[1]
    const ingest = (body: unknown): Promise<Response> => postIngest(port, token, body)

    // Mark the stream hidden (schedules stopping), then make it visible again before the kill backstop.
    service.setStreamVisible('sess-r', 'stream-r1', false)
    expect(first.stoppingSince).not.toBeNull()
    service.setStreamVisible('sess-r', 'stream-r1', true)
    expect(first.stoppingSince).toBeNull()
    internals.reap()
    expect(first.handle.terminate).not.toHaveBeenCalled()

    // Keep frames flowing so only heartbeat-silence (not frame staleness) triggers the recycle.
    await ingest({ type: 'frame', pageLabel: 'p1', data: 'LIVE1', at: Date.now() })
    expect(service.stateFor('sess-r').status).toBe('live')

    // Simulate a worker stuck inside an ego await: no frame or heartbeat for >20s.
    first.lastSeenAt = Date.now() - 60_000
    internals.reap()
    expect(service.stateFor('sess-r').status).toBe('degraded')
    expect(service.stateFor('sess-r').statusDetail).toContain('silent for')
    expect(first.handle.terminate).toHaveBeenCalled()
    await vi.waitFor(() => { expect(fake.children.length).toBe(2) }, { timeout: 5000 })
  })

  it('records action lifecycle, persists history, and restores non-running statuses', async () => {
    const rootDir = mkdtempSync(join(tmpdir(), 'gaia-webauto-hist-'))
    dirs.push(rootDir)
    const fake = makeFakeSpawner()
    const service = new WebAutomationService({ config: makeConfig(rootDir), spawnSubprocess: fake.spawn })
    services.push(service)

    const events: WebAutomationStreamEvent[] = []
    const off = service.subscribeGlobal(() => {})
    void off
    const unsub = service.subscribeSession('sess-h', 'stream-h', false, e => events.push(e))
    const actionId = service.recordStart('sess-h', 'web_open', 'https://example.com', 'call-1')
    service.recordFinish('sess-h', actionId, 'ok', 'Example Domain', 321)
    const evalId = service.recordStart('sess-h', 'web_evaluate', '() => document.title', 'call-2')
    service.recordFinish('sess-h', evalId, 'timeout', 'evaluate timed out', 2000)

    const rows = service.actionsFor('sess-h')
    expect(rows.length).toBe(2)
    expect(rows[0]).toMatchObject({ id: 'call-1', kind: 'open', command: 'https://example.com', status: 'ok', durationMs: 321 })
    expect(rows[1]).toMatchObject({ kind: 'evaluate', status: 'timeout', durationMs: 2000 })
    expect(events.filter(e => e.type === 'action-upsert').length).toBe(4)
    unsub()
    await service.dispose()

    const restored = new WebAutomationService({ config: makeConfig(rootDir), spawnSubprocess: fake.spawn })
    services.push(restored)
    const restoredRows = restored.actionsFor('sess-h')
    expect(restoredRows.length).toBe(2)
    expect(restoredRows[0]?.durationMs).toBe(321)
    expect(restoredRows[0]?.status).toBe('ok')
  })
})
