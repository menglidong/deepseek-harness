// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WebAutomationTab } from '../src/client/WebAutomationTab.tsx'
import { zh } from '../src/client/locales.ts'
import type { WebAutomationAction, WebAutomationState } from '../src/types.ts'

class FakeEventSource {
  static instances: FakeEventSource[] = []
  readonly url: string
  onmessage: ((event: { data: string }) => void) | null = null
  close = vi.fn()
  constructor(url: string) {
    this.url = url
    FakeEventSource.instances.push(this)
  }
  emit(data: unknown): void {
    this.onmessage?.({ data: JSON.stringify(data) })
  }
}

const sampleState: WebAutomationState = {
  sessionId: 'sess-tab',
  installed: true,
  version: '0.6.6.28',
  spaceName: 'gaia-demo-abc123',
  status: 'live',
  statusDetail: null,
  serverName: null,
  environments: [],
  tabs: [{ label: 'p1', title: '个人主页', url: 'https://juejin.cn/u/1', active: true }],
  activePageLabel: 'p1',
  lastFrameAt: 1000,
  mode: 'tools',
}

const row: WebAutomationAction = {
  id: 'a1',
  sessionId: 'sess-tab',
  toolName: 'web_open',
  kind: 'open',
  command: 'https://juejin.cn/user/12',
  spaceName: 'gaia-demo-abc123',
  pageLabel: 'p1',
  startedAt: Date.UTC(2026, 11, 30, 12, 2, 19),
  durationMs: 951,
  status: 'ok',
  resultSummary: undefined,
}

describe('WebAutomationTab', () => {
  let rafCallbacks: Array<{ id: number; cb: (time: number) => void }>
  let rafSeq: number

  beforeEach(() => {
    FakeEventSource.instances = []
    rafCallbacks = []
    rafSeq = 0
    vi.stubGlobal('EventSource', FakeEventSource)
    vi.stubGlobal('requestAnimationFrame', (cb: (time: number) => void) => {
      rafSeq += 1
      rafCallbacks.push({ id: rafSeq, cb })
      return rafSeq
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      rafCallbacks = rafCallbacks.filter(entry => entry.id !== id)
    })
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"ok":true}', { status: 200 })))
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  const tStub = ((key: string, vars?: Record<string, unknown>) => {
    let text = (zh as Record<string, string>)[key] ?? key
    if (vars?.ms !== undefined) text = text.replace('{ms}', String(vars.ms))
    return text
  }) as never

  it('renders version, chips, live JPEG frames, and action table rows with duration', () => {
    const { container } = render(<WebAutomationTab sessionId="sess-tab" t={tStub} />)
    expect(FakeEventSource.instances.length).toBe(1)
    const source = FakeEventSource.instances[0]!

    act(() => {
      source.emit({ type: 'init', state: sampleState, actions: [row] })
    })
    expect(screen.getByText(/Ego 正在操作/)).toBeTruthy()
    expect(screen.getByText(/0\.6\.6\.28/)).toBeTruthy()
    expect(screen.getByText('951ms')).toBeTruthy()
    expect(screen.getByText('打开网页')).toBeTruthy()
    expect(screen.getByText('https://juejin.cn/user/12')).toBeTruthy()

    // First and second frames both reach the <img> via rAF (no stale rAF handle lockup).
    act(() => {
      source.emit({ type: 'frame', data: 'FRAME_ONE', at: 1, pageLabel: 'p1' })
      for (const item of [...rafCallbacks]) item.cb(1)
      rafCallbacks = []
    })
    const img = container.querySelector('img') as HTMLImageElement
    expect(img.src).toContain('data:image/jpeg;base64,FRAME_ONE')

    act(() => {
      source.emit({ type: 'frame', data: 'FRAME_TWO', at: 2, pageLabel: 'p1' })
      for (const item of [...rafCallbacks]) item.cb(2)
      rafCallbacks = []
    })
    expect(img.src).toContain('data:image/jpeg;base64,FRAME_TWO')

    // Row click expands full command detail.
    fireEvent.click(screen.getByText('https://juejin.cn/user/12'))
    expect(screen.getByRole('button')).toBeTruthy()
    // Running row shows running label in duration column.
    act(() => {
      source.emit({ type: 'action-upsert', action: { ...row, id: 'a2', durationMs: undefined, status: 'running', command: '() => 1' } })
    })
    expect(screen.getByText('执行中…')).toBeTruthy()
  })
})
