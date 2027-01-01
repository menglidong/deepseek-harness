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
    for (const [name, value] of Object.entries(vars ?? {})) text = text.replace('{' + name + '}', String(value))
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

  it('zooms the preview with the mouse wheel and resets on double click', () => {
    const { container } = render(<WebAutomationTab sessionId="sess-zoom" t={tStub} />)
    const source = FakeEventSource.instances[0]!
    act(() => { source.emit({ type: 'init', state: sampleState, actions: [row] }) })
    act(() => { source.emit({ type: 'frame', data: 'FRAME_Z', at: 1, pageLabel: 'p1' }) })
    for (const item of [...rafCallbacks]) item.cb(1)
    rafCallbacks = []

    const img = container.querySelector('img') as HTMLImageElement
    const stage = img.parentElement as HTMLElement
    // Dispatch the wheel natively so the handler's exact input shape stays explicit.
    const wheel = (deltaY: number) => {
      const event = new Event('wheel', { bubbles: true, cancelable: true }) as Event & { deltaY: number }
      event.deltaY = deltaY
      act(() => { stage.dispatchEvent(event) })
    }
    // Fit mode carries no inline width; the wheel handler is bound natively so preventDefault works.
    expect(img.getAttribute('style')).not.toContain('width')

    wheel(-100)
    expect(img.getAttribute('style')).toContain('width: 115%')
    expect(container.textContent).toContain('放大 115%')

    wheel(-100)
    expect(img.getAttribute('style')).toContain('width: 132%')

    fireEvent.doubleClick(stage)
    expect(img.getAttribute('style')).not.toContain('width')
    expect(container.textContent).not.toContain('放大')

    // Wheel down clamps at fit instead of shrinking the picture below the panel.
    wheel(100)
    wheel(100)
    expect(img.getAttribute('style')).not.toContain('width')
  })

  const renderLiveFrame = (sessionId: string) => {
    const view = render(<WebAutomationTab sessionId={sessionId} t={tStub} />)
    const source = FakeEventSource.instances[FakeEventSource.instances.length - 1]!
    act(() => {
      source.emit({ type: 'init', state: sampleState, actions: [row] })
      source.emit({ type: 'frame', data: 'FRAME_PAN', at: 1, pageLabel: 'p1' })
      for (const item of [...rafCallbacks]) item.cb(1)
      rafCallbacks = []
    })
    const img = view.container.querySelector('img') as HTMLImageElement
    const stage = img.parentElement as HTMLElement
    return { img, stage }
  }

  const pointer = (target: HTMLElement, type: string, values: MouseEventInit & { pointerId?: number } = {}): MouseEvent => {
    const { pointerId = 1, ...init } = values
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, ...init })
    Object.defineProperty(event, 'pointerId', { value: pointerId })
    act(() => { target.dispatchEvent(event) })
    return event
  }

  const stubCapture = (el: HTMLElement): (() => number | undefined) => {
    let captured: number | undefined
    el.setPointerCapture = (id: number) => { captured = id }
    el.hasPointerCapture = (id: number) => captured === id
    el.releasePointerCapture = (id: number) => { if (captured === id) captured = undefined }
    return () => captured
  }

  const wheelAt = (stage: HTMLElement, deltaY: number, clientX = 0, clientY = 0): void => {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY, clientX, clientY })
    act(() => { stage.dispatchEvent(event) })
  }

  it('blocks native image drag while zoomed so dragging pans the stage instead of dropping an attachment', () => {
    const { img, stage } = renderLiveFrame('sess-pan')
    const captured = stubCapture(stage)
    // At fit scale the frame stays natively draggable so users can still drop it into the composer.
    expect(img.draggable).toBe(true)
    expect(pointer(stage, 'pointerdown', { clientX: 10, clientY: 10 }).defaultPrevented).toBe(false)
    pointer(stage, 'pointerup', { clientX: 10, clientY: 10, buttons: 0 })

    wheelAt(stage, -100)
    expect(img.draggable).toBe(false)

    stage.scrollLeft = 100
    stage.scrollTop = 60
    expect(pointer(stage, 'pointerdown', { clientX: 200, clientY: 200 }).defaultPrevented).toBe(true)
    expect(captured()).toBe(1)

    const drag = new Event('dragstart', { bubbles: true, cancelable: true })
    stage.dispatchEvent(drag)
    expect(drag.defaultPrevented).toBe(true)

    pointer(stage, 'pointermove', { clientX: 120, clientY: 170 })
    expect(stage.scrollLeft).toBe(180)
    expect(stage.scrollTop).toBe(90)

    pointer(stage, 'pointermove', { pointerId: 2, clientX: 10, clientY: 10 })
    expect(stage.scrollLeft).toBe(180)

    pointer(stage, 'pointerup', { clientX: 120, clientY: 170, buttons: 0 })
    expect(captured()).toBeUndefined()
    pointer(stage, 'pointermove', { clientX: 0, clientY: 0 })
    expect(stage.scrollLeft).toBe(180)

    fireEvent.doubleClick(stage)
    expect(img.draggable).toBe(true)
    expect(stage.scrollLeft).toBe(0)
    expect(stage.scrollTop).toBe(0)
  })

  it('ends panning on released buttons, lost capture, or window blur and ignores non-left buttons', () => {
    const { stage } = renderLiveFrame('sess-pan-end')
    stubCapture(stage)
    wheelAt(stage, -100)
    wheelAt(stage, -100)

    expect(pointer(stage, 'pointerdown', { button: 2, buttons: 2, clientX: 100, clientY: 100 }).defaultPrevented).toBe(false)

    stage.scrollLeft = 50
    pointer(stage, 'pointerdown', { clientX: 100, clientY: 100 })
    pointer(stage, 'pointermove', { clientX: 60, clientY: 100, buttons: 0 })
    expect(stage.scrollLeft).toBe(50)
    pointer(stage, 'pointermove', { clientX: 20, clientY: 100 })
    expect(stage.scrollLeft).toBe(50)

    pointer(stage, 'pointerdown', { clientX: 100, clientY: 100 })
    pointer(stage, 'lostpointercapture', { clientX: 100, clientY: 100, buttons: 0 })
    pointer(stage, 'pointermove', { clientX: 20, clientY: 100 })
    expect(stage.scrollLeft).toBe(50)

    pointer(stage, 'pointerdown', { clientX: 100, clientY: 100 })
    act(() => { window.dispatchEvent(new Event('blur')) })
    pointer(stage, 'pointermove', { clientX: 20, clientY: 100 })
    expect(stage.scrollLeft).toBe(50)
  })

  it('keeps the point under the cursor stationary when wheel-zooming', () => {
    const { img, stage } = renderLiveFrame('sess-anchor')
    stage.getBoundingClientRect = () => ({ left: 10, top: 20, width: 400, height: 300 }) as DOMRect
    img.getBoundingClientRect = () => ({ left: 10, top: 20, width: 400, height: 240 }) as DOMRect
    Object.defineProperty(img, 'offsetWidth', { configurable: true, get: () => 400 * 1.15 })
    Object.defineProperty(img, 'offsetHeight', { configurable: true, get: () => 240 * 1.15 })
    Object.defineProperty(img, 'offsetLeft', { configurable: true, get: () => 0 })
    Object.defineProperty(img, 'offsetTop', { configurable: true, get: () => 0 })

    // Cursor sits at (200, 80) inside the image (50%, 1/3) and at offset (200, 80) from the stage origin.
    wheelAt(stage, -100, 210, 100)
    expect(stage.scrollLeft).toBeCloseTo(30)
    expect(stage.scrollTop).toBeCloseTo(12)
  })
})
