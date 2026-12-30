// @vitest-environment jsdom
/** Account model override editor behavior over a scripted ModelsOperations face. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Schema from '@deepseek-ai/schemastery'
import type {
  LlmDiscoveredModel, LlmModelFieldOverrides, SettingsNamespaceView,
} from '@deepseek-ai/dsh-api-remotes/client'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { AccountModelsEditor } from '../src/client/AccountModelsEditor.tsx'
import type { AccountModelsEditorProps } from '../src/client/AccountModelsEditor.tsx'
import type { ModelOverridesWriteOutcome, ModelsOperations } from '../src/client/operations.ts'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const Config = Schema.object({
  baseURL: Schema.string(),
  defaultContextWindow: Schema.number().default(1_000_000),
  maxTokens: Schema.number().default(128_000),
})

const BASE_MODELS: readonly LlmDiscoveredModel[] = [
  { id: 'deepseek-flash', name: 'DeepSeek-V4-Flash', contextWindow: 1_000_000, maxTokens: 128_000, inputModalities: ['text', 'image'] },
  { id: 'deepseek-pro', name: 'DeepSeek-V4-Pro', contextWindow: 512_000, maxTokens: 64_000, inputModalities: ['text'] },
]

function namespaceWith(): SettingsNamespaceView {
  const schema = JSON.parse(JSON.stringify(Config.toJSON())) as JsonValue
  return {
    ns: 'llm-deepseek-account',
    schema,
    value: {
      baseURL: 'https://gateway.example/anthropic',
      defaultContextWindow: 1_000_000,
      maxTokens: 128_000,
    } as JsonValue as Record<string, JsonValue>,
    base: { defaultContextWindow: 1_000_000, maxTokens: 128_000 },
    user: {},
    autoGenerate: true,
    applies: 'live',
    secrets: [],
    revision: 3,
  } as unknown as SettingsNamespaceView
}

function mountEditor(options: {
  initialOverrides?: Record<string, LlmModelFieldOverrides>
  initialRevision?: number
  baseModels?: readonly LlmDiscoveredModel[]
  discover?: ModelsOperations['discoverModels']
  readOverrides?: ModelsOperations['readModelOverrides']
  write?: ModelsOperations['writeModelOverrides']
  readOnly?: boolean
  hideTitle?: boolean
} = {}) {
  const discoverModels = vi.fn<ModelsOperations['discoverModels']>(
    options.discover ?? (() => Promise.resolve({ kind: 'found', models: options.baseModels ?? BASE_MODELS })),
  )
  const readModelOverrides = vi.fn<ModelsOperations['readModelOverrides']>(
    options.readOverrides ?? (() => Promise.resolve({
      kind: 'found', view: { overrides: options.initialOverrides ?? {}, revision: options.initialRevision ?? 7 },
    })),
  )
  const writeModelOverrides = vi.fn<ModelsOperations['writeModelOverrides']>(
    options.write ?? ((_ns, next, revision) => Promise.resolve({ kind: 'written', view: { overrides: next, revision: revision + 1 } })),
  )
  const operations: ModelsOperations = {
    storeCredential: vi.fn(() => Promise.resolve(undefined)),
    removeCredential: vi.fn(() => Promise.resolve(undefined)),
    writeSettings: vi.fn(),
    discoverModels,
    readModelOverrides,
    writeModelOverrides,
  }
  const onClose = vi.fn()
  const props: AccountModelsEditorProps = {
    provider: 'deepseek-account',
    displayName: 'GAIA Account',
    namespace: namespaceWith(),
    operations,
    t: key => en[key],
    readOnly: options.readOnly ?? false,
    ...(options.hideTitle === undefined ? {} : { hideTitle: options.hideTitle }),
    onClose,
  }
  const view = render(<AccountModelsEditor {...props} />)
  return { view, operations, writeModelOverrides, readModelOverrides, discoverModels, onClose }
}

function expand(position: number): void {
  const button = screen.getByRole('button', { name: `${en.modelAdvanced} ${String(position)}` })
  if (button.getAttribute('aria-expanded') === 'false') fireEvent.click(button)
}

function field(label: string, position: number): HTMLInputElement {
  return screen.getByLabelText(`${label} ${String(position)}`)
}

describe('AccountModelsEditor', () => {
  it('loads base models and shows placeholders plus stored overrides without editing ids', async () => {
    mountEditor({ initialOverrides: { 'deepseek-flash': { contextWindow: 256_000, name: 'Flash Plus' } } })
    await screen.findByText('deepseek-flash')
    expect(screen.getByText('Flash Plus')).toBeTruthy()
    expect(screen.getByText(en.modelsCustomized)).toBeTruthy()
    expect(screen.queryByLabelText(`${en.contextWindow} 1`)).toBeNull()
    expand(1)
    const contextInput = field(en.contextWindow, 1)
    expect(contextInput.value).toBe('256K')
    expect(contextInput.placeholder).toBe('1M')
    expect(field(en.maxTokens, 1).placeholder).toBe('128K')
    expect(field(en.modelName, 1).placeholder).toBe('DeepSeek-V4-Flash')
    expect(screen.queryByRole('button', { name: /delete|remove/i })).toBeNull()
    expect(screen.getByText(en.accountModelsHint)).toBeTruthy()
  })

  it('falls back to route default placeholders when base capacities are absent', async () => {
    mountEditor({ baseModels: [{ id: 'bare-model' }] })
    await screen.findByText('bare-model')
    expand(1)
    expect(field(en.contextWindow, 1).placeholder).toBe('1M')
    expect(field(en.maxTokens, 1).placeholder).toBe('128K')
  })

  it('writes the merged map and never touches overrides of unlisted model ids', async () => {
    const { writeModelOverrides, onClose } = mountEditor({
      initialOverrides: {
        'deepseek-flash': { contextWindow: 256_000 },
        'removed-upstream-model': { maxTokens: 4096 },
      },
    })
    await screen.findByText('deepseek-flash')
    expand(1)
    fireEvent.change(field(en.contextWindow, 1), { target: { value: '' } })
    fireEvent.change(field(en.maxTokens, 1), { target: { value: '32K' } })
    fireEvent.click(screen.getByRole('button', { name: en.apply }))
    await waitFor(() => { expect(onClose).toHaveBeenCalledWith(true) })
    expect(writeModelOverrides).toHaveBeenCalledTimes(1)
    expect(writeModelOverrides).toHaveBeenCalledWith(
      'llm-deepseek-account',
      {
        'deepseek-flash': { maxTokens: 32_000 },
        'removed-upstream-model': { maxTokens: 4096 },
      },
      7,
    )
  })

  it('adds an override for an unset model and drops its key once cleared', async () => {
    const first = mountEditor({ initialOverrides: { 'deepseek-pro': { maxTokens: 10_000 } } })
    await screen.findByText('deepseek-flash')
    expand(1)
    fireEvent.change(field(en.maxTokens, 1), { target: { value: '8K' } })
    fireEvent.click(screen.getByRole('button', { name: en.apply }))
    await waitFor(() => { expect(first.writeModelOverrides).toHaveBeenCalledTimes(1) })
    expect(first.writeModelOverrides.mock.calls[0]).toEqual([
      'llm-deepseek-account',
      { 'deepseek-pro': { maxTokens: 10_000 }, 'deepseek-flash': { maxTokens: 8000 } },
      7,
    ])
    cleanup()

    const second = mountEditor({ initialOverrides: { 'deepseek-pro': { maxTokens: 10_000 } } })
    await screen.findByText('deepseek-pro')
    expand(2)
    fireEvent.change(field(en.maxTokens, 2), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: en.apply }))
    await waitFor(() => { expect(second.writeModelOverrides).toHaveBeenCalledTimes(1) })
    expect(second.writeModelOverrides.mock.calls[0]).toEqual(['llm-deepseek-account', {}, 7])
  })

  it('closes without a write when nothing changed', async () => {
    const { writeModelOverrides, onClose } = mountEditor({
      initialOverrides: { 'deepseek-flash': { contextWindow: 256_000 } },
    })
    await screen.findByText('deepseek-flash')
    expand(1)
    fireEvent.change(field(en.contextWindow, 1), { target: { value: '256K' } })
    fireEvent.click(screen.getByRole('button', { name: en.apply }))
    expect(writeModelOverrides).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledWith(false)
  })

  it('clears empty display names and removes the model entry once its override becomes empty', async () => {
    const { writeModelOverrides } = mountEditor({
      initialOverrides: { 'deepseek-flash': { name: 'Old Name', inputModalities: ['text'] } },
    })
    await screen.findByText('deepseek-flash')
    expand(1)
    const nameInput = field(en.modelName, 1)
    expect(nameInput.value).toBe('Old Name')
    fireEvent.change(nameInput, { target: { value: '   ' } })
    fireEvent.change(nameInput, { target: { value: 'Custom Flash' } })
    fireEvent.change(nameInput, { target: { value: '' } })
    const imageBox = screen.getByRole<HTMLInputElement>('checkbox', { name: en.modelInputImage })
    expect(imageBox.checked).toBe(false)
    fireEvent.click(imageBox)
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: en.modelInputImage }).checked).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: en.apply }))
    expect(writeModelOverrides).toHaveBeenCalledTimes(1)
    expect(writeModelOverrides.mock.calls[0]?.[1]).toEqual({})
    expect(nameInput.value).toBe('')
  })

  it('omits inputModalities override once toggled back to the base modalities', async () => {
    const { writeModelOverrides, onClose } = mountEditor()
    await screen.findByText('deepseek-flash')
    expand(1)
    fireEvent.click(screen.getByRole('checkbox', { name: en.modelInputImage }))
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: en.modelInputImage }).checked).toBe(false)
    fireEvent.click(screen.getByRole('checkbox', { name: en.modelInputImage }))
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: en.modelInputImage }).checked).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: en.apply }))
    await waitFor(() => { expect(onClose).toHaveBeenCalledWith(false) })
    expect(writeModelOverrides).not.toHaveBeenCalled()
  })

  it('resets only the selected model row override in the draft', async () => {
    const { writeModelOverrides } = mountEditor({
      initialOverrides: { 'deepseek-flash': { contextWindow: 256_000 }, 'deepseek-pro': { maxTokens: 16_000 } },
    })
    await screen.findByText('deepseek-flash')
    expand(1)
    expect(screen.getAllByText(en.modelsCustomized)).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: en.resetModels }))
    expect(screen.getAllByText(en.modelsCustomized)).toHaveLength(1)
    expect(field(en.contextWindow, 1).value).toBe('')
    expect(field(en.contextWindow, 1).placeholder).toBe('1M')
    fireEvent.click(screen.getByRole('button', { name: en.apply }))
    await waitFor(() => { expect(writeModelOverrides).toHaveBeenCalledWith('llm-deepseek-account', { 'deepseek-pro': { maxTokens: 16_000 } }, 7) })
  })

  it('blocks invalid contextWindow and focuses the first invalid input without writing', async () => {
    const { writeModelOverrides, onClose } = mountEditor()
    await screen.findByText('deepseek-flash')
    expand(2)
    fireEvent.change(field(en.contextWindow, 2), { target: { value: 'abc' } })
    fireEvent.click(screen.getByRole('button', { name: en.apply }))
    expect(writeModelOverrides).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    const bad = field(en.contextWindow, 2)
    expect(bad.getAttribute('aria-invalid')).toBe('true')
    expect(screen.getAllByText(en.modelContextInvalid).length).toBeGreaterThan(0)
    expect(document.activeElement).toBe(bad)
  })

  it('expands collapsed rows automatically for failing fields and reports maxTokens errors', async () => {
    const { writeModelOverrides } = mountEditor()
    await screen.findByText('deepseek-flash')
    expand(1)
    fireEvent.change(field(en.maxTokens, 1), { target: { value: '1.5' } })
    fireEvent.click(screen.getByRole('button', { name: `${en.modelAdvanced} 1` }))
    expect(screen.queryByLabelText(`${en.maxTokens} 1`)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: en.apply }))
    expect(writeModelOverrides).not.toHaveBeenCalled()
    expect(field(en.maxTokens, 1).getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(field(en.maxTokens, 1))
  })

  it('shows conflict, refused, and unconfirmed write outcomes without closing', async () => {
    const outcomes: ReadonlyArray<readonly [ModelOverridesWriteOutcome, string]> = [
      [{ kind: 'conflict', message: 'stale' }, en.conflict],
      [{ kind: 'refused', message: 'schema rejected' }, 'schema rejected'],
      [{ kind: 'unconfirmed', message: 'timeout unknown' }, 'timeout unknown'],
    ]
    for (const [outcome, expected] of outcomes) {
      const { onClose } = mountEditor({ write: async () => outcome })
      await screen.findByText('deepseek-flash')
      expand(1)
      fireEvent.change(field(en.contextWindow, 1), { target: { value: '300K' } })
      fireEvent.click(screen.getByRole('button', { name: en.apply }))
      await screen.findByText(expected)
      expect(onClose).not.toHaveBeenCalled()
      cleanup()
    }
  })

  it('shows discovery failures with a retry button that reloads base rows', async () => {
    let calls = 0
    const { discoverModels } = mountEditor({
      discover: async () => {
        calls += 1
        return calls === 1 ? { kind: 'refused', message: 'gateway offline' } : { kind: 'found', models: BASE_MODELS }
      },
    })
    await screen.findByText('gateway offline')
    const applyButton = screen.getByRole<HTMLButtonElement>('button', { name: en.apply })
    expect(applyButton.disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: en.retry }))
    await screen.findByText('deepseek-flash')
    expect(applyButton.disabled).toBe(false)
    expect(discoverModels).toHaveBeenCalledTimes(2)
    expect(discoverModels.mock.calls[0]).toEqual(['llm-deepseek-account', { provider: 'deepseek-account' }])
  })

  it('surfaces override-store read failures through the same retry path', async () => {
    let calls = 0
    mountEditor({
      readOverrides: async () => {
        calls += 1
        return calls === 1
          ? { kind: 'refused', message: 'store unreadable' }
          : { kind: 'found', view: { overrides: { 'deepseek-flash': { contextWindow: 512_000 } }, revision: 9 } }
      },
    })
    await screen.findByText('store unreadable')
    fireEvent.click(screen.getByRole('button', { name: en.retry }))
    await screen.findByText('deepseek-flash')
    expand(1)
    expect(field(en.contextWindow, 1).value).toBe('512K')
  })

  it('handles rejected load promises and renders empty account catalogs', async () => {
    mountEditor({ discover: () => Promise.reject(new Error('network down')) })
    await screen.findByText('network down')

    cleanup()
    mountEditor({ baseModels: [] })
    await screen.findByText(en.accountModelsEmpty)
  })

  it('disables edits and cancel stays available in readOnly mode', async () => {
    const { onClose } = mountEditor({
      initialOverrides: { 'deepseek-flash': { contextWindow: 256_000 } },
      readOnly: true,
    })
    await screen.findByText('deepseek-flash')
    expand(1)
    expect(field(en.contextWindow, 1).disabled).toBe(true)
    expect(field(en.modelName, 1).disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: en.apply }).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: en.cancel }))
    expect(onClose).toHaveBeenCalledWith(false)
  })

  it('renders its own title when hideTitle is false and supports cancel dismissal', async () => {
    const { onClose } = mountEditor({ hideTitle: false })
    await screen.findByText('deepseek-flash')
    expect(screen.getByText('GAIA Account')).toBeTruthy()
    expect(screen.getByText('deepseek-account')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en.cancel }))
    expect(onClose).toHaveBeenCalledWith(false)
  })

  it('cancels cleanly without writing', async () => {
    const { writeModelOverrides, onClose } = mountEditor()
    await screen.findByText('deepseek-flash')
    fireEvent.click(screen.getByRole('button', { name: en.cancel }))
    expect(writeModelOverrides).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledWith(false)
  })

  it('writes full override map verbatim through writeModelOverrides', async () => {
    let received: Record<string, LlmModelFieldOverrides> | undefined
    const { onClose } = mountEditor({
      write: async (_ns, next) => {
        received = next
        return { kind: 'written', view: { overrides: next, revision: 8 } }
      },
    })
    await screen.findByText('deepseek-flash')
    expand(2)
    fireEvent.change(field(en.contextWindow, 2), { target: { value: '640K' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: en.apply })) })
    expect(received).toEqual({ 'deepseek-pro': { contextWindow: 640_000 } })
    expect(onClose).toHaveBeenCalledWith(true)
  })
})
