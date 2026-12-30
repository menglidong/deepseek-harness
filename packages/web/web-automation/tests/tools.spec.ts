import { validateJsonSchemaValue, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import { afterEach, describe, expect, it } from 'vitest'
import { apply } from '../src/tools.ts'
import type { WebAutomationService } from '../src/service.ts'

describe('web-automation preset tools output contract', () => {
  let cleanup: (() => void) | undefined
  afterEach(() => { cleanup?.(); cleanup = undefined })

  it('returns values passing output.schema (additionalProperties:false) for all three tools', async () => {
    const defs = new Map<string, ToolDefinition>()
    const recorded: string[] = []
    const fakeService = {
      config: { mode: 'tools', includeSnapshotTool: true, maxOutputChars: 30_000 },
      recordStart: (_sessionId: string, _tool: string, _command: string, callId?: string) => callId ?? 'id-1',
      recordFinish: (_sessionId: string, _actionId: string, status: string) => { recorded.push(status) },
      runWebOpen: async () => ({
        spaceName: 'gaia-x', pageLabel: 'p1', url: 'https://example.com/', title: 'Example Domain',
        tabs: [{ label: 'p1', title: 'Example Domain', url: 'https://example.com/', active: true }],
      }),
      runWebEvaluate: async () => ({
        valueText: '{\n  "title": "Example Domain"\n}', truncated: false, url: 'https://example.com/', title: 'Example Domain',
        spaceName: 'gaia-x', pageLabel: 'p1',
        tabs: [{ label: 'p1', title: 'Example Domain', url: 'https://example.com/', active: true }],
      }),
      runWebSnapshot: async () => ({
        text: 'heading "Example Domain"', truncated: false, url: 'https://example.com/', title: 'Example Domain',
        spaceName: 'gaia-x', pageLabel: 'p1',
        tabs: [{ label: 'p1', title: 'Example Domain', url: 'https://example.com/', active: true }],
      }),
    } as unknown as WebAutomationService

    apply({
      get: (key: string) => (key === 'webAutomationService' ? fakeService : undefined),
      logger: { warn: () => {} },
      tools: { register: (def: ToolDefinition) => { defs.set(def.name, def); return () => defs.delete(def.name) } },
      systemPrompt: { section: () => () => {} },
      effect: (fn: () => () => void) => { const d = fn(); cleanup = d; return d },
    } as never)

    expect([...defs.keys()].sort()).toEqual(['web_evaluate', 'web_open', 'web_snapshot'])
    const exec = (id: string) => ({ signal: new AbortController().signal, callId: id, agent: { session: { id: 'sess-tools' } } }) as never
    const requireDef = (name: string): ToolDefinition => {
      const def = defs.get(name)
      if (!def) throw new Error(`missing tool ${name}`)
      return def
    }

    const openValue = await requireDef('web_open').execute({ url: 'https://example.com/' }, exec('c-open'))
    const evalValue = await requireDef('web_evaluate').execute({ code: '() => ({ title: document.title })' }, exec('c-eval'))
    const snapValue = await requireDef('web_snapshot').execute({}, exec('c-snap'))

    const cases: Array<[string, unknown]> = [['web_open', openValue], ['web_evaluate', evalValue], ['web_snapshot', snapValue]]
    for (const [name, value] of cases) {
      const def = requireDef(name)
      expect(validateJsonSchemaValue(def.output.schema, value, 'value')).toEqual([])
      expect(def.output.render({}, value as never)).toBeTruthy()
    }
    expect(Object.keys(openValue as Record<string, unknown>).sort()).toEqual(['pageLabel', 'spaceName', 'title', 'url'])
    expect(Object.keys(evalValue as Record<string, unknown>).sort()).toEqual(['title', 'truncated', 'url', 'valueText'])
    expect(Object.keys(snapValue as Record<string, unknown>).sort()).toEqual(['text', 'title', 'url'])
    expect(recorded).toEqual(['ok', 'ok', 'ok'])
  })
})
