import { describe, expect, it } from 'vitest'
import {
  buildPreviewWorkerScript,
  buildWebEvaluateScript,
  buildWebOpenScript,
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
      buildPreviewWorkerScript({ port: 12345, token: 'tok"abc', spaceName: 'gaia-test', pageLabel: null, intervalMs: 120, quality: 60 }),
    ]
    for (const script of scripts) {
      expect(() => new AsyncFunction(script)).not.toThrow()
    }
    // ego nodejs's top-level-await rewriter rejects `await (async()=>...)()`; require named async call shape.
    for (const toolScript of scripts.slice(0, 3)) {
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

  it('derives stable distinct space names and parses version strings', () => {
    expect(spaceNameForSession('session-A')).toBe(spaceNameForSession('session-A'))
    expect(spaceNameForSession('session-A')).not.toBe(spaceNameForSession('session-B'))
    expect(spaceNameForSession('session-A').startsWith('gaia-')).toBe(true)
    expect(parseVersionOutput('ego-browser 0.6.6.28\n')).toBe('0.6.6.28')
    expect(parseVersionOutput('unknown')).toBeNull()
  })
})
