/** Persistence and validation of profile-local account model overrides. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createModelOverridesStore, MODEL_OVERRIDES_FILE, toModelOverrides } from '../src/model-overrides.ts'

const dirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-model-overrides-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('createModelOverridesStore', () => {
  it('persists overrides atomically and reloads them with their revision in a fresh instance', () => {
    const dir = tempDir()
    const first = createModelOverridesStore(dir)
    expect(first.read()).toEqual({ overrides: {}, revision: 1 })

    const next = { 'deepseek-flash': { contextWindow: 256_000, name: 'My Flash', inputModalities: ['text' as const] } }
    expect(first.write(next, 1)).toEqual({ overrides: next, revision: 2 })

    const file = JSON.parse(readFileSync(join(dir, MODEL_OVERRIDES_FILE), 'utf8')) as Record<string, unknown>
    expect(file).toEqual({ version: 1, revision: 2, overrides: next })

    const reloaded = createModelOverridesStore(dir)
    expect(reloaded.read()).toEqual({ overrides: next, revision: 2 })
    expect(() => reloaded.write({}, 1)).toThrow(expect.objectContaining({ code: 'MODEL_OVERRIDES_CONFLICT' }))
    expect(reloaded.read().overrides).toEqual(next)
  })

  it('keeps in-memory overrides without a profile directory', () => {
    const store = createModelOverridesStore(undefined)
    store.write({ 'deepseek-flash': { maxTokens: 8192 } }, 1)
    expect(store.read().overrides['deepseek-flash']).toEqual({ maxTokens: 8192 })
  })

  it('rejects invalid fields without writing to disk or mutating memory', () => {
    const dir = tempDir()
    const store = createModelOverridesStore(dir)
    const badInputs: unknown[] = [
      { '': { contextWindow: 256_000 } },
      { m: { contextWindow: 0 } },
      { m: { contextWindow: 1.5 } },
      { m: { maxTokens: -1 } },
      { m: { maxTokens: Number.NaN } },
      { m: { name: '   ' } },
      { m: { inputModalities: [] } },
      { m: { inputModalities: ['audio'] } },
      { m: { reasoningEfforts: ['low'] } },
    ]
    for (const bad of badInputs) {
      expect(() => store.write(bad as Record<string, never>, 1)).toThrow(expect.objectContaining({ code: 'INVALID_MODEL_OVERRIDES' }))
    }
    expect(store.read()).toEqual({ overrides: {}, revision: 1 })
  })

  it('starts clean on an unreadable overrides file and overwrites it on the next valid write', () => {
    const dir = tempDir()
    writeFileSync(join(dir, MODEL_OVERRIDES_FILE), '{ broken json', 'utf8')
    const store = createModelOverridesStore(dir)
    expect(store.read()).toEqual({ overrides: {}, revision: 1 })
    store.write({ 'deepseek-flash': { maxTokens: 32_000 } }, 1)
    expect(createModelOverridesStore(dir).read().overrides['deepseek-flash']).toEqual({ maxTokens: 32_000 })
  })

  it('maps stored overrides to adapter ModelOverride entries with fresh arrays', () => {
    const input = { m: { name: 'M', contextWindow: 128_000, maxTokens: 4096, inputModalities: ['text', 'image'] as const } }
    const mapped = toModelOverrides(input)
    expect(mapped).toEqual(input)
    expect(mapped['m']?.inputModalities).not.toBe(input.m.inputModalities)
  })
})
