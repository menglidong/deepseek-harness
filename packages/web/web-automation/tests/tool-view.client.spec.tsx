// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { WebAutomationToolView } from '../src/client/WebAutomationToolView.tsx'
import { zh } from '../src/client/locales.ts'

const tStub = ((key: string, vars?: Record<string, unknown>) => {
  let text = (zh as Record<string, string>)[key] ?? key
  if (vars?.ms !== undefined) text = text.replace('{ms}', String(vars.ms))
  return text
}) as never

describe('WebAutomationToolView', () => {
  afterEach(() => cleanup())

  it('renders web_open summary and 965ms duration and expands on click', () => {
    const block = {
      kind: 'result',
      time: 10965,
      callTime: 10000,
      call: { name: 'web_open', argsRaw: JSON.stringify({ url: 'https://juejin.cn/user/12' }) },
      content: [{ type: 'text', text: 'Opened page: 个人主页' }],
      isError: false,
    }
    type ViewProps = Parameters<typeof WebAutomationToolView>[0]
    const props = {
      sessionId: 's1',
      toolName: 'web_open',
      callId: 'c1',
      phase: 'result',
      block,
      t: tStub,
    } as unknown as ViewProps
    const { container } = render(<WebAutomationToolView {...props} />)
    expect(screen.getByText('web_open')).toBeTruthy()
    expect(screen.getByText('965 毫秒')).toBeTruthy()
    const button = container.querySelector('button')!
    fireEvent.click(button)
    expect(container.textContent).toContain('https://juejin.cn/user/12')
    expect(container.textContent).toContain('个人主页')
  })

  it('renders running state for web_evaluate before result arrives', () => {
    const block = {
      time: 10000,
      argsRaw: JSON.stringify({ code: '() => document.title' }),
      args: { text: (k: string) => (k === 'code' ? '() => document.title' : undefined) },
    }
    type ViewProps = Parameters<typeof WebAutomationToolView>[0]
    const props = {
      sessionId: 's1',
      toolName: 'web_evaluate',
      callId: 'c2',
      phase: 'start',
      block,
      t: tStub,
    } as unknown as ViewProps
    render(<WebAutomationToolView {...props} />)
    expect(screen.getByText('web_evaluate')).toBeTruthy()
    expect(screen.getByText('执行中…')).toBeTruthy()
  })
})
