/**
 * Profile-local modelOverrides persistence for the account route. Stored beside
 * `cordis.patch.yml` rather than inside plugin patch `config`, because a command-line
 * tenant overlay replaces the whole `config` object of `llm-deepseek-account`.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { LlmError } from '@deepseek-ai/dsh-llm'
import type { LlmModelFieldOverrides, LlmModelOverridesStore, LlmModelOverridesView } from '@deepseek-ai/dsh-llm'
import type { ModelOverride } from '@deepseek-ai/dsh-llm-deepseek'

export const MODEL_OVERRIDES_FILE = 'llm-deepseek-account.model-overrides.json'

const FIELDS = new Set(['name', 'contextWindow', 'maxTokens', 'inputModalities'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Validate and detach one override map; throws `INVALID_MODEL_OVERRIDES` on any bad field. */
export function validateModelOverrides(value: unknown): Record<string, LlmModelFieldOverrides> {
  if (!isRecord(value)) throw new LlmError('model overrides must be a model-id keyed object', 'INVALID_MODEL_OVERRIDES')
  const result: Record<string, LlmModelFieldOverrides> = {}
  for (const [id, entry] of Object.entries(value)) {
    if (id.length === 0 || !isRecord(entry)) throw new LlmError('model override entries must be non-empty model ids mapped to objects', 'INVALID_MODEL_OVERRIDES')
    for (const key of Object.keys(entry)) {
      if (!FIELDS.has(key)) throw new LlmError(`unsupported model override field "${key}" for ${id}`, 'INVALID_MODEL_OVERRIDES')
    }
    const clean: LlmModelFieldOverrides = {}
    if (entry['name'] !== undefined) {
      if (typeof entry['name'] !== 'string' || entry['name'].trim().length === 0) {
        throw new LlmError(`model override name for ${id} must be a non-blank string`, 'INVALID_MODEL_OVERRIDES')
      }
      clean.name = entry['name']
    }
    for (const field of ['contextWindow', 'maxTokens'] as const) {
      const raw = entry[field]
      if (raw !== undefined) {
        if (typeof raw !== 'number' || !Number.isInteger(raw) || raw <= 0) {
          throw new LlmError(`model override ${field} for ${id} must be a positive integer`, 'INVALID_MODEL_OVERRIDES')
        }
        clean[field] = raw
      }
    }
    if (entry['inputModalities'] !== undefined) {
      const raw = entry['inputModalities']
      if (!Array.isArray(raw) || raw.length === 0 || !raw.every(item => item === 'text' || item === 'image')) {
        throw new LlmError(`model override inputModalities for ${id} must list text and/or image`, 'INVALID_MODEL_OVERRIDES')
      }
      clean.inputModalities = raw.filter((item): item is 'text' | 'image' => item === 'text' || item === 'image')
    }
    result[id] = clean
  }
  return result
}

/** Convert editor/storage entries into the adapter's `ModelOverride` shape (mutable arrays). */
export function toModelOverrides(overrides: Record<string, LlmModelFieldOverrides>): Record<string, ModelOverride> {
  return Object.fromEntries(Object.entries(overrides).map(([id, entry]) => [
    id,
    {
      ...entry.name === undefined ? {} : { name: entry.name },
      ...entry.contextWindow === undefined ? {} : { contextWindow: entry.contextWindow },
      ...entry.maxTokens === undefined ? {} : { maxTokens: entry.maxTokens },
      ...entry.inputModalities === undefined ? {} : { inputModalities: [...entry.inputModalities] },
    },
  ]))
}

interface StoredFile {
  version: 1
  revision: number
  overrides: Record<string, LlmModelFieldOverrides>
}

/** Create the namespace's override store; writes to disk only when a profile directory is supplied. */
export function createModelOverridesStore(profileDir: string | undefined): LlmModelOverridesStore {
  const filePath = profileDir === undefined ? undefined : join(profileDir, MODEL_OVERRIDES_FILE)
  let revision = 1
  let overrides: Record<string, LlmModelFieldOverrides> = {}
  if (filePath !== undefined && existsSync(filePath)) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
      if (isRecord(parsed) && parsed['version'] === 1 && typeof parsed['revision'] === 'number' && Number.isInteger(parsed['revision']) && parsed['revision'] >= 1) {
        overrides = validateModelOverrides(parsed['overrides'])
        revision = parsed['revision']
      }
    } catch (error) {
      console.warn('[llm-deepseek-account] ignoring unreadable model overrides file; starting with empty overrides', error)
      overrides = {}
      revision = 1
    }
  }
  const snapshot = (): LlmModelOverridesView => ({ overrides: structuredClone(overrides), revision })
  return {
    read: snapshot,
    write(next, expectedRevision) {
      if (expectedRevision !== revision) {
        throw new LlmError('model overrides changed on disk settings; reload before saving', 'MODEL_OVERRIDES_CONFLICT')
      }
      const clean = validateModelOverrides(next)
      if (filePath !== undefined && profileDir !== undefined) {
        mkdirSync(profileDir, { recursive: true })
        const content: StoredFile = { version: 1, revision: revision + 1, overrides: clean }
        const temporary = `${filePath}.${String(process.pid)}.tmp`
        writeFileSync(temporary, `${JSON.stringify(content, undefined, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
        renameSync(temporary, filePath)
      }
      overrides = clean
      revision += 1
      return snapshot()
    },
  }
}
