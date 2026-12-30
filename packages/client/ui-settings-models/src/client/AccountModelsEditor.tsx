/**
 * Curated per-model overrides for the account route (`deepseek-account`). The
 * model list itself comes from the account catalog and cannot be added to or
 * deleted here; unset fields stay absent from `modelOverrides` so they keep
 * following the listing and built-in catalog defaults.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ChangeEvent, ReactNode } from 'react'
import type {
  LlmDiscoveredModel, LlmModelFieldOverrides, SettingsNamespaceView,
} from '@deepseek-ai/dsh-api-remotes/client'
import { IconChevronDownOutlineRegular, IconChevronRightOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { formatCapacity, parseCapacity } from './DeepSeekModelsEditor.tsx'
import type { DeepSeekModelDraft } from './DeepSeekModelsEditor.tsx'
import { EditorFooter } from './EditorFooter.tsx'
import { ModelInputTypes } from './ModelInputTypes.tsx'
import type { ModelsOperations } from './operations.ts'
import type { en } from './locales.ts'
import { useInvalidFocus } from './useInvalidFocus.ts'
import styles from './ModelsSection.module.css'

type CapacityField = 'contextWindow' | 'maxTokens'
type OverrideDraft = Record<string, Record<string, unknown>>
type TypedText = Record<string, Partial<Record<CapacityField, string>>>

export interface AccountModelsEditorProps {
  provider: string
  displayName: string
  hideTitle?: boolean
  namespace: SettingsNamespaceView
  operations: ModelsOperations
  t: (key: keyof typeof en) => string
  readOnly: boolean
  onClose: (changed: boolean) => void
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function overrideEntryForWrite(entry: Record<string, unknown>): LlmModelFieldOverrides {
  const out: LlmModelFieldOverrides = {}
  if (typeof entry['name'] === 'string') out.name = entry['name']
  if (typeof entry['contextWindow'] === 'number') out.contextWindow = entry['contextWindow']
  if (typeof entry['maxTokens'] === 'number') out.maxTokens = entry['maxTokens']
  if (Array.isArray(entry['inputModalities'])) {
    out.inputModalities = entry['inputModalities'].filter((item): item is 'text' | 'image' => item === 'text' || item === 'image')
  }
  return out
}

function overrideDraftFromSnapshot(overrides: Record<string, LlmModelFieldOverrides>): OverrideDraft {
  return Object.fromEntries(
    Object.entries(overrides).map(([key, entry]) => [key, structuredClone(entry) as Record<string, unknown>]),
  )
}

/** Whether two per-model override records declare identical fields; capacities are scalars, modalities an array. */
function sameOverrideEntry(left: Record<string, unknown>, right: Record<string, unknown>): boolean {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)])
  return [...keys].every(key => Array.isArray(left[key]) || Array.isArray(right[key])
    ? JSON.stringify(left[key]) === JSON.stringify(right[key])
    : left[key] === right[key])
}

function overridesOf(draft: OverrideDraft, id: string): Record<string, unknown> {
  return isRecord(draft[id]) ? draft[id] : {}
}

function capacityInvalid(text: string): boolean {
  const parsed = parseCapacity(text)
  return parsed !== undefined && (!Number.isInteger(parsed) || parsed <= 0)
}

function capacityPlaceholder(value: number | undefined): string {
  return value === undefined ? '' : formatCapacity(value)
}

function capacityText(
  typedRow: Partial<Record<CapacityField, string>> | undefined, rowOverride: Record<string, unknown>, field: CapacityField,
): string {
  const live = typedRow?.[field]
  if (live !== undefined) return live
  const value = rowOverride[field]
  return typeof value === 'number' ? formatCapacity(value) : ''
}

function nameInvalid(rowOverride: Record<string, unknown>): boolean {
  const name = rowOverride['name']
  return name !== undefined && (typeof name !== 'string' || name.trim().length === 0)
}

function AccountModelRow({
  model, position, rowOverride, typedRow, expanded, refusedAttempt, disabled, routeFallback, t, onToggle, onReset, onPatch, onCapacity,
}: {
  readonly model: LlmDiscoveredModel
  readonly position: number
  readonly rowOverride: Record<string, unknown>
  readonly typedRow: Partial<Record<CapacityField, string>> | undefined
  readonly expanded: boolean
  readonly refusedAttempt: number
  readonly disabled: boolean
  readonly routeFallback: Record<CapacityField, number | undefined>
  readonly t: (key: keyof typeof en) => string
  readonly onToggle: (id: string) => void
  readonly onReset: (id: string) => void
  readonly onPatch: (id: string, patch: Record<string, unknown>) => void
  readonly onCapacity: (id: string, field: CapacityField, text: string) => void
}): ReactNode {
  const customized = Object.keys(rowOverride).length > 0
  const contextWindow = capacityText(typedRow, rowOverride, 'contextWindow')
  const maxTokens = capacityText(typedRow, rowOverride, 'maxTokens')
  const contextInvalid = capacityInvalid(contextWindow)
  const maxTokensInvalid = capacityInvalid(maxTokens)
  const rowInvalid = contextInvalid || maxTokensInvalid || nameInvalid(rowOverride)
  const storedName = rowOverride['name']
  const baseName = model.name ?? model.id
  const effectiveName = typeof storedName === 'string' && storedName !== '' ? storedName : baseName
  const baseInput = model.inputModalities ?? ['text']
  const selectedInput = Array.isArray(rowOverride['inputModalities']) && rowOverride['inputModalities'].length > 0
    ? rowOverride['inputModalities'] as readonly string[]
    : baseInput

  const changeName = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    const value = event.target.value
    onPatch(model.id, { name: value.trim().length === 0 ? undefined : value })
  }, [model.id, onPatch])
  const changeContextWindow = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    onCapacity(model.id, 'contextWindow', event.target.value)
  }, [model.id, onCapacity])
  const changeMaxTokens = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    onCapacity(model.id, 'maxTokens', event.target.value)
  }, [model.id, onCapacity])
  const changeInput = useCallback((next: DeepSeekModelDraft): void => {
    const raw = next['inputModalities']
    const nextInput = Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string') : []
    const sameAsBase = JSON.stringify(nextInput) === JSON.stringify([...baseInput])
    onPatch(model.id, { inputModalities: sameAsBase ? undefined : nextInput })
  }, [baseInput, model.id, onPatch])
  const toggle = useCallback((): void => { onToggle(model.id) }, [model.id, onToggle])
  const reset = useCallback((): void => { onReset(model.id) }, [model.id, onReset])

  const modelProxy: DeepSeekModelDraft = { inputModalities: [...selectedInput] }

  return (
    <div className={styles['modelEntry']} data-invalid={rowInvalid || undefined}>
      <div className={styles['modelRow']} data-expanded={expanded || undefined}>
        <div className={styles['modelSummary']} onClick={toggle}>
          <span className={styles['modelSummaryId']}>{model.id}</span>
          {effectiveName !== model.id ? <span className={styles['modelSummaryName']}>{effectiveName}</span> : null}
          {customized ? <span className={styles['rowTag']}>{t('modelsCustomized')}</span> : null}
        </div>
        <button
          type="button"
          className={styles['iconButton']}
          aria-label={`${t('modelAdvanced')} ${String(position)}`}
          aria-expanded={expanded}
          title={t('modelAdvanced')}
          onClick={(event) => { event.currentTarget.focus(); toggle() }}
        >
          {expanded ? <IconChevronDownOutlineRegular /> : <IconChevronRightOutlineRegular />}
        </button>
        {expanded
          ? (
            <div className={styles['modelAdvanced']}>
              <label className={styles['modelField']}>
                <span className={styles['modelFieldLabel']}>{t('modelName')}</span>
                <input
                  className={styles['input']}
                  type="text"
                  value={typeof storedName === 'string' ? storedName : ''}
                  placeholder={baseName}
                  aria-label={`${t('modelName')} ${String(position)}`}
                  disabled={disabled}
                  aria-invalid={nameInvalid(rowOverride) || undefined}
                  onChange={changeName}
                />
                {nameInvalid(rowOverride) ? <span className={styles['error']}>{t('modelNameInvalid')}</span> : null}
              </label>
              <label className={styles['modelField']}>
                <span className={styles['modelFieldLabel']}>{t('contextWindow')}</span>
                <input
                  className={styles['input']}
                  type="text"
                  inputMode="numeric"
                  value={contextWindow}
                  placeholder={capacityPlaceholder(model.contextWindow ?? routeFallback.contextWindow)}
                  aria-label={`${t('contextWindow')} ${String(position)}`}
                  disabled={disabled}
                  aria-invalid={contextInvalid || undefined}
                  onChange={changeContextWindow}
                />
                {contextInvalid && (typedRow?.['contextWindow'] !== undefined || refusedAttempt > 0)
                  ? <span className={styles['error']}>{t('modelContextInvalid')}</span>
                  : null}
              </label>
              <label className={styles['modelField']}>
                <span className={styles['modelFieldLabel']}>{t('maxTokens')}</span>
                <input
                  className={styles['input']}
                  type="text"
                  inputMode="numeric"
                  value={maxTokens}
                  placeholder={capacityPlaceholder(model.maxTokens ?? routeFallback.maxTokens)}
                  aria-label={`${t('maxTokens')} ${String(position)}`}
                  disabled={disabled}
                  aria-invalid={maxTokensInvalid || undefined}
                  onChange={changeMaxTokens}
                />
                {maxTokensInvalid && (typedRow?.['maxTokens'] !== undefined || refusedAttempt > 0)
                  ? <span className={styles['error']}>{t('modelMaxTokensInvalid')}</span>
                  : null}
              </label>
              <ModelInputTypes
                model={modelProxy}
                field="inputModalities"
                position={position}
                fallback={model.inputModalities}
                disabled={disabled}
                t={t}
                onChange={changeInput}
              />
              {customized
                ? (
                  <div className={styles['accountModelReset']}>
                    <button
                      type="button"
                      className={styles['textAction']}
                      disabled={disabled}
                      onClick={reset}
                    >
                      {t('resetModels')}
                    </button>
                  </div>
                )
                : null}
            </div>
          )
          : null}
      </div>
    </div>
  )
}

export function AccountModelsEditor(props: AccountModelsEditorProps): ReactNode {
  const { namespace, operations, t, onClose } = props
  const disabled = props.readOnly
  const [committedOriginal, setCommittedOriginal] = useState<OverrideDraft>({})
  const [draftOverrides, setDraftOverrides] = useState<OverrideDraft>({})
  const [typed, setTyped] = useState<TypedText>({})
  const [expectedRevision, setExpectedRevision] = useState(1)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | undefined>(undefined)
  const [refusedAttempt, setRefusedAttempt] = useState(0)
  const card = useInvalidFocus(refusedAttempt)

  const [baseModels, setBaseModels] = useState<readonly LlmDiscoveredModel[]>([])
  const [loading, setLoading] = useState(true)
  const [loadFailure, setLoadFailure] = useState<string | undefined>(undefined)
  const [retryNonce, setRetryNonce] = useState(0)

  useEffect(() => {
    let current = true
    void Promise.all([
      operations.discoverModels(namespace.ns, { provider: props.provider }),
      operations.readModelOverrides(namespace.ns),
    ]).then(([answer, stored]) => {
      if (!current) return
      setLoading(false)
      if (answer.kind === 'refused') {
        setLoadFailure(answer.message)
        return
      }
      if (stored.kind === 'refused') {
        setLoadFailure(stored.message)
        return
      }
      const initial = overrideDraftFromSnapshot(stored.view.overrides)
      setCommittedOriginal(initial)
      setDraftOverrides(initial)
      setExpectedRevision(stored.view.revision)
      setBaseModels(answer.models)
      setLoadFailure(undefined)
    }, (error: unknown) => {
      if (!current) return
      setLoading(false)
      setLoadFailure(error instanceof Error ? error.message : String(error))
    })
    return () => { current = false }
  }, [namespace.ns, operations, props.provider, retryNonce])

  const retry = useCallback((): void => {
    setLoading(true)
    setLoadFailure(undefined)
    setRetryNonce(nonce => nonce + 1)
  }, [])

  const patchOverride = useCallback((id: string, patch: Record<string, unknown>): void => {
    setDraftOverrides((current) => {
      const nextModel = { ...overridesOf(current, id) }
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) Reflect.deleteProperty(nextModel, key)
        else nextModel[key] = value
      }
      const next = { ...current }
      if (Object.keys(nextModel).length === 0) Reflect.deleteProperty(next, id)
      else next[id] = nextModel
      return next
    })
  }, [])

  const changeCapacity = useCallback((id: string, field: CapacityField, text: string): void => {
    setTyped(current => ({ ...current, [id]: { ...current[id], [field]: text } }))
    const parsed = parseCapacity(text)
    if (parsed === undefined) patchOverride(id, { [field]: undefined })
    else if (!Number.isNaN(parsed)) patchOverride(id, { [field]: parsed })
  }, [patchOverride])

  const toggleRow = useCallback((id: string): void => {
    setExpanded((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }, [])

  const resetRow = useCallback((id: string): void => {
    setDraftOverrides((current) => {
      if (!(id in current)) return current
      const next = { ...current }
      Reflect.deleteProperty(next, id)
      return next
    })
    setTyped((current) => {
      if (!(id in current)) return current
      const next = { ...current }
      Reflect.deleteProperty(next, id)
      return next
    })
  }, [])

  const routeFallback = useMemo(() => {
    const routeDefault = (key: string): number | undefined => {
      const target: object = typeof namespace.value === 'object' && namespace.value !== null ? namespace.value : {}
      const value: unknown = Reflect.get(target, key)
      return typeof value === 'number' ? value : undefined
    }
    return { contextWindow: routeDefault('defaultContextWindow'), maxTokens: routeDefault('maxTokens') }
  }, [namespace.value])

  const submit = useCallback((): void => {
    if (busy || disabled) return
    const rowCapacityFails = (model: LlmDiscoveredModel, field: CapacityField): boolean =>
      capacityInvalid(capacityText(typed[model.id], overridesOf(draftOverrides, model.id), field))
    const failingIds = baseModels.filter(model =>
      rowCapacityFails(model, 'contextWindow') || rowCapacityFails(model, 'maxTokens')
      || nameInvalid(overridesOf(draftOverrides, model.id))).map(model => model.id)
    if (failingIds.length > 0) {
      const badContext = baseModels.some(model => failingIds.includes(model.id) && rowCapacityFails(model, 'contextWindow'))
      const badMaxTokens = !badContext && baseModels.some(model => failingIds.includes(model.id) && rowCapacityFails(model, 'maxTokens'))
      setExpanded(current => new Set([...current, ...failingIds]))
      setRefusedAttempt(attempt => attempt + 1)
      setFailure(t(badContext ? 'modelContextInvalid' : badMaxTokens ? 'modelMaxTokensInvalid' : 'modelNameInvalid'))
      return
    }
    const nextOverrides: Record<string, LlmModelFieldOverrides> = {}
    for (const [id, entry] of Object.entries(committedOriginal)) {
      nextOverrides[id] = overrideEntryForWrite(entry)
    }
    let changed = false
    for (const model of baseModels) {
      const draftEntry = overridesOf(draftOverrides, model.id)
      if (Object.keys(draftEntry).length === 0) Reflect.deleteProperty(nextOverrides, model.id)
      else nextOverrides[model.id] = overrideEntryForWrite(draftEntry)
      if (!sameOverrideEntry(overridesOf(committedOriginal, model.id), draftEntry)) changed = true
    }
    if (!changed) {
      onClose(false)
      return
    }
    void (async () => {
      setBusy(true)
      setFailure(undefined)
      try {
        const written = await operations.writeModelOverrides(namespace.ns, nextOverrides, expectedRevision)
        if (written.kind !== 'written') {
          setFailure(written.kind === 'conflict' ? t('conflict') : written.message)
          return
        }
        setCommittedOriginal(overrideDraftFromSnapshot(written.view.overrides))
        setExpectedRevision(written.view.revision)
        setTyped({})
        onClose(true)
      } finally {
        setBusy(false)
      }
    })()
  }, [
    baseModels, busy, committedOriginal, disabled, draftOverrides, expectedRevision, namespace.ns,
    onClose, operations, t, typed,
  ])

  const cancel = useCallback((): void => { onClose(false) }, [onClose])

  return (
    <div ref={card} className={styles['editor']} data-footer-note={failure !== undefined || undefined}>
      {props.hideTitle === true
        ? null
        : (
          <div className={styles['editorHeader']}>
            <span className={styles['editorTitle']}>{props.displayName}</span>
            {props.provider !== props.displayName ? <span className={styles['editorRoute']}>{props.provider}</span> : null}
          </div>
        )}
      <p className={styles['advancedHint']}>{t('accountModelsHint')}</p>
      {loadFailure !== undefined
        ? (
          <div className={styles['field']}>
            <p role="alert" className={styles['error']}>{loadFailure}</p>
            <div>
              <button type="button" className={styles['textAction']} disabled={disabled} onClick={retry}>{t('retry')}</button>
            </div>
          </div>
        )
        : null}
      {loading ? <p className={styles['advancedHint']} role="status">{t('accountModelsLoading')}</p> : null}
      {!loading && loadFailure === undefined && baseModels.length === 0
        ? <p className={styles['modelEmpty']}>{t('accountModelsEmpty')}</p>
        : null}
      <div className={styles['modelList']}>
        {baseModels.map((model, index) => (
          <AccountModelRow
            key={model.id}
            model={model}
            position={index + 1}
            rowOverride={overridesOf(draftOverrides, model.id)}
            typedRow={typed[model.id]}
            expanded={expanded.has(model.id)}
            refusedAttempt={refusedAttempt}
            disabled={disabled || busy}
            routeFallback={routeFallback}
            t={t}
            onToggle={toggleRow}
            onReset={resetRow}
            onPatch={patchOverride}
            onCapacity={changeCapacity}
          />
        ))}
      </div>
      <EditorFooter
        t={t}
        busy={busy}
        sticky
        submitLabelKey="apply"
        submitBusyLabelKey="applying"
        submitDisabled={disabled || busy || loading || loadFailure !== undefined}
        onCancel={cancel}
        onSubmit={submit}
      >
        {failure === undefined ? null : <p className={styles['error']} role="alert">{failure}</p>}
      </EditorFooter>
    </div>
  )
}
