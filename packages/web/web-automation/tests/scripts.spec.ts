import { describe, expect, it } from 'vitest'
import {
  buildPreviewWorkerScript,
  buildWebConsoleScript,
  buildWebEvaluateScript,
  buildWebOpenScript,
  buildWebScreenshotScript,
  buildWebSnapshotScript,
  isHttpUrl,
  parseToolResult,
  toPageEvaluateExpression,
  RESULT_MARKER,
  WORKER_EXIT_MARKER,
} from '../src/scripts.ts'
import { spaceNameForSession, parseVersionOutput } from '../src/service.ts'

type AsyncFunctionCtor = new (code: string) => (...args: unknown[]) => Promise<unknown>
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as AsyncFunctionCtor

describe('web-automation scripts and pure helpers', () => {
  it('validates http(s) URLs and rejects embedded credentials or schemes', () => {
    expect(isHttpUrl('https://juejin.cn/user/1')).toBe(true)
    expect(isHttpUrl('http://127.0.0.1:8080/path?a=1')).toBe(true)
    expect(isHttpUrl('file:///C:/Windows/win.ini')).toBe(false)
    expect(isHttpUrl('javascript:alert(1)')).toBe(false)
    expect(isHttpUrl('https://user:pass@example.com/')).toBe(false)
    expect(isHttpUrl('not a url')).toBe(false)
  })

  it('parses sentinel JSON from stdout regardless of surrounding logs', () => {
    const stdout = `some log\n${RESULT_MARKER}{"ok":true,"value":{"x":1}}\nother tail\n`
    expect(parseToolResult(stdout)).toEqual({ ok: true, value: { x: 1 } })
    const err = parseToolResult(`noise\n${RESULT_MARKER}{"ok":false,"error":"boom","code":"EGO_X"}\n`)
    expect(err).toEqual({ ok: false, error: 'boom', code: 'EGO_X' })
    expect(() => parseToolResult('no marker here')).toThrow()
  })

  it('produces syntactically valid async scripts and safely escapes hostile strings', () => {
    const evilUrl = 'https://example.com/a"b\\`\\n${process.exit(1)}'
    const evilCode = '() => "a\\`\\n" + `${1}` + "\\\\"'
    const scripts = [
      buildWebOpenScript({ spaceName: 'gaia-test', url: evilUrl, pageLabel: 'p1' }),
      buildWebEvaluateScript({ spaceName: 'gaia-test', code: evilCode, timeoutMs: 20_000, maxChars: 3000 }),
      buildWebSnapshotScript({ spaceName: 'gaia-test', maxChars: 5000 }),
      buildWebScreenshotScript({ spaceName: 'gaia-test', pageLabel: 'p1', format: 'png', quality: 60, scale: 2 }),
      buildWebConsoleScript({ spaceName: 'gaia-test', pageLabel: 'p1', limit: 50, peek: false }),
      buildPreviewWorkerScript({ port: 12345, token: 'tok"abc', spaceName: 'gaia-test', pageLabel: null, intervalMs: 120, quality: 60, scale: 2 }),
    ]
    for (const script of scripts) {
      expect(() => new AsyncFunction(script)).not.toThrow()
    }
    // ego nodejs's top-level-await rewriter rejects `await (async()=>...)()`; require named async call shape.
    for (const toolScript of scripts.slice(0, 5)) {
      expect(toolScript).toContain('await __gaiaRun()')
      expect(toolScript).not.toContain('await (async')
    }
  })

  it('wraps function-source strings for page.evaluate while leaving expressions and IIFEs untouched', () => {
    expect(toPageEvaluateExpression('() => document.title')).toBe('(() => document.title)()')
    expect(toPageEvaluateExpression('async () => ({ a: 1 })')).toBe('(async () => ({ a: 1 }))()')
    expect(toPageEvaluateExpression('function f() { return 2 }')).toBe('(function f() { return 2 })()')
    expect(toPageEvaluateExpression('async function f() { return 3 }')).toBe('(async function f() { return 3 })()')
    expect(toPageEvaluateExpression('x => x + 1')).toBe('(x => x + 1)()')
    expect(toPageEvaluateExpression('(a, b) => a + b')).toBe('((a, b) => a + b)()')
    expect(toPageEvaluateExpression('document.title')).toBe('document.title')
    expect(toPageEvaluateExpression('(() => 1)()')).toBe('(() => 1)()')
    expect(toPageEvaluateExpression('({ a: 1 })')).toBe('({ a: 1 })')
  })

  it('keeps preview worker passive and bounded with anti-zombie exit guards', () => {
    const worker = buildPreviewWorkerScript({
      port: 40001,
      token: 'secret-token',
      spaceName: 'gaia-abc',
      pageLabel: 'p2',
      intervalMs: 100,
      quality: 55,
      scale: 2,
    })
    // Passive observer: never creates/finishes spaces, never calls console.log or process.env writes.
    expect(worker).not.toContain('createTaskSpace(')
    expect(worker).not.toContain('finish(')
    expect(worker).not.toContain('console.log')
    expect(worker).not.toContain('process.env.')
    // Control channel & liveness backstops present.
    expect(worker).toContain("authorization: 'Bearer ' + TOKEN")
    expect(worker).toContain('lastOkAt')
    expect(worker).toContain('DEADLINE')
    expect(worker).toContain('heartbeat')
    expect(worker).toContain(WORKER_EXIT_MARKER)
  })

  it('builds the evidence tools on the capture path measured against real ego lite', () => {
    const shot = buildWebScreenshotScript({ spaceName: 'gaia-abc', pageLabel: 'p2', format: 'jpeg', quality: 70, scale: 2 })
    // fromSurface:false returns a blank image on ego lite 0.6.6.28, so the capture call omits it.
    expect(shot).toContain('__gaiaCaptureParams(page, { format: "jpeg", quality: 70 }, 2)')
    expect(shot).toContain("Page.captureScreenshot', params, { timeout: 8000 }")
    // clip coordinates are document-space on ego lite 0.6.6.28: an origin of 0,0 while the page is
    // scrolled lands on an unpainted region and yields a blank frame, so it must follow the scroll offset.
    expect(shot).toContain('clip: { x: view.x || 0, y: view.y || 0, width: view.w, height: view.h, scale: rounded }')
    expect(shot).toContain('window.scrollX')
    expect(shot).toContain('window.scrollY')
    // Pixel budget: a wide ego window must not stream megabyte frames for a ~430 CSS px panel, and the
    // guard must never resample downward (verified live: 2560-wide window stays at native 2560 px).
    expect(shot).toContain('const MAXW = 2048;')
    expect(shot).toContain('if (view.w * density > MAXW) density = MAXW / view.w;')
    expect(shot).toContain('if (density > 1) {')
    // A viewport read that hangs or fails degrades to the clip-less capture instead of a blank picture.
    expect(shot).toContain('viewport read timed out')
    expect(shot).toContain('ego lite returned no screenshot data')
    expect(shot).toContain('"p2"')

    const flat = buildWebScreenshotScript({ spaceName: 'gaia-abc', format: 'png', quality: 60 })
    expect(flat).toContain('__gaiaCaptureParams(page, { format: "png", quality: 60 }, 1)')

    const armed = buildWebConsoleScript({ spaceName: 'gaia-abc', limit: 20, peek: false })
    expect(armed).toContain('const LIMIT = 20;')
    expect(armed).toContain('const PEEK = 0 === 1;')
    expect(armed).toContain('__gaiaConsoleHooked')
    expect(armed).toContain('sessionStorage.setItem(KEY')
    expect(armed).toContain('if (!PEEK) { buf.length = 0; persist(); }')
    const peeked = buildWebConsoleScript({ spaceName: 'gaia-abc', limit: 5, peek: true })
    expect(peeked).toContain('const PEEK = 1 === 1;')
  })

  it('clamps the capture density multiplier into 1-3 for both capture channels', () => {
    const low = buildWebScreenshotScript({ spaceName: 'gaia-abc', format: 'png', quality: 60, scale: 0 })
    expect(low).toContain('__gaiaCaptureParams(page, { format: "png", quality: 60 }, 1)')
    const high = buildWebScreenshotScript({ spaceName: 'gaia-abc', format: 'png', quality: 60, scale: 9 })
    expect(high).toContain('__gaiaCaptureParams(page, { format: "png", quality: 60 }, 3)')

    const workerFlat = buildPreviewWorkerScript({
      port: 40003, token: 'tok', spaceName: 'gaia-abc', pageLabel: null, intervalMs: 200, quality: 85, scale: -5,
    })
    expect(workerFlat).toContain('const SCALE = 1;')
    const worker2x = buildPreviewWorkerScript({
      port: 40004, token: 'tok', spaceName: 'gaia-abc', pageLabel: null, intervalMs: 200, quality: 85, scale: 2,
    })
    expect(worker2x).toContain('const SCALE = 2;')
    expect(worker2x).toContain("__gaiaCaptureParams(pageHandle, { format: 'jpeg', quality: QUALITY }, SCALE)")
  })

  it('re-reads the picture when the page navigated under an unchanged frame', () => {
    const worker = buildPreviewWorkerScript({
      port: 40002, token: 'tok', spaceName: 'gaia-abc', pageLabel: 'p1', intervalMs: 120, quality: 60,
    })
    // A url change forces a new frame instead of being deduped as an identical picture.
    expect(worker).toContain("if (currentUrl !== lastUrl) { lastData = ''; lastUrl = currentUrl; }")
    expect(worker).toContain('tabs.find(t => t.label === label)')
    // Never cache page handle across ticks: task tabs can be replaced behind the same label.
    expect(worker).toContain('const pageHandle = task.page(label);')
    expect(worker).not.toContain('pageHandleLabel')
    // The capture timeout was raised, and the blank-yielding fromSurface option stays out.
    expect(worker).toContain('timeout: 3000')
    expect(worker).not.toContain('timeout: 1500')
    expect(worker).not.toContain('fromSurface')
  })

  it('bounds preview ego awaits with timeouts and self-terminates on stalled session calls', () => {
    const worker = buildPreviewWorkerScript({
      port: 40012, token: 'tok', spaceName: 'gaia-abc', pageLabel: 'p1', intervalMs: 200, quality: 85,
    })
    expect(worker).toContain("withTimeout(listTaskSpaces(), 8000, 'listTaskSpaces')")
    expect(worker).toContain("withTimeout(useTaskSpace(desiredSpace), 10000, 'useTaskSpace')")
    expect(worker).toContain("withTimeout(__gaiaTabs(task), 8000, 'task.tabs')")
    expect(worker).toContain('if (!stop) process.exit(1)')
    // Worker self-terminates when loop budget expires so the host never leaves a stale picture running forever.
    expect(worker).toContain('Date.now() - lastOkAt < 30000')
  })

  it('derives stable distinct space names and parses version strings', () => {
    expect(spaceNameForSession('session-A')).toBe(spaceNameForSession('session-A'))
    expect(spaceNameForSession('session-A')).not.toBe(spaceNameForSession('session-B'))
    expect(spaceNameForSession('session-A').startsWith('gaia-')).toBe(true)
    expect(parseVersionOutput('ego-browser 0.6.6.28\n')).toBe('0.6.6.28')
    expect(parseVersionOutput('unknown')).toBeNull()
  })
})
