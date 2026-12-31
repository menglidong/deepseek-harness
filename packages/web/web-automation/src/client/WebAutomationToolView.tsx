/** Compact tool row for the built-in `web_*` browser tools with ms duration and expandable detail. */

import { useState } from 'react'
import {
  IconBrowseOutlineRegular,
  IconFlatListOutlineRegular,
  IconGlobeOutlineRegular,
  IconScreenshotOutlineRegular,
  IconTerminalOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import { WEB_CONSOLE_TOOL, WEB_EVALUATE_TOOL, WEB_OPEN_TOOL, WEB_SCREENSHOT_TOOL, WEB_SNAPSHOT_TOOL } from '../types.ts'
import css from './WebAutomationToolView.module.css'

type RowProps = ToolCallViewProps & PropsLocale<'webAutomation'>

interface BlockLike {
  argsRaw?: string
  call?: { argsRaw: string; name: string } | null
  args?: { text?: (key: string) => string | undefined }
  time?: number
  callTime?: number | null
  content?: unknown
  isError?: boolean
  kind?: string
}

function readArgString(block: BlockLike, key: string): string {
  const raw = block.argsRaw ?? block.call?.argsRaw
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      if (parsed && typeof parsed[key] === 'string') return parsed[key] as string
    } catch { /* partial JSON while streaming */ }
  }
  try {
    const prefix = block.args?.text?.(key)
    if (typeof prefix === 'string') return prefix
  } catch { /* partial reader may refuse */ }
  return ''
}

function contentText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map((part) => {
    if (typeof part === 'string') return part
    if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') return (part as { text: string }).text
    return ''
  }).filter(Boolean).join('\n')
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

export function WebAutomationToolView(props: RowProps) {
  const { toolName, block: rawBlock, t } = props
  const block = rawBlock as unknown as BlockLike
  const [open, setOpen] = useState(false)

  const isOpenTool = toolName === WEB_OPEN_TOOL
  const isEvalTool = toolName === WEB_EVALUATE_TOOL
  const isSnapshot = toolName === WEB_SNAPSHOT_TOOL
  const isShotTool = toolName === WEB_SCREENSHOT_TOOL
  const isConsoleTool = toolName === WEB_CONSOLE_TOOL

  const title = isOpenTool ? t('tool.open')
    : isEvalTool ? t('tool.evaluate')
      : isShotTool ? t('tool.screenshot')
        : isConsoleTool ? t('tool.console')
          : t('tool.snapshot')
  const primaryArg = isOpenTool ? readArgString(block, 'url') : isEvalTool ? readArgString(block, 'code') : ''
  const summary = oneLine(primaryArg || contentText(block.content).slice(0, 120))
  const icon = isOpenTool
    ? <IconGlobeOutlineRegular size={14} />
    : isShotTool
      ? <IconScreenshotOutlineRegular size={14} />
      : isConsoleTool
        ? <IconTerminalOutlineRegular size={14} />
        : isSnapshot
          ? <IconFlatListOutlineRegular size={14} />
          : <IconBrowseOutlineRegular size={14} />

  const isResult = 'kind' in rawBlock
  const durationMs = isResult && typeof block.time === 'number' && typeof block.callTime === 'number'
    ? Math.max(0, block.time - block.callTime)
    : null
  const durationText = durationMs === null ? t('running') : t('duration.ms', { ms: String(Math.round(durationMs)) })
  const outputText = contentText(block.content)

  return (
    <div className={css.row} data-tool={toolName}>
      <button type="button" className={css.summary} onClick={() => setOpen(prev => !prev)} aria-expanded={open}>
        {icon}
        <span className={css.toolBadge}>{toolName}</span>
        <span className={css.text} title={primaryArg || summary}>{summary || title}</span>
        <span className={css.duration}>{durationText}</span>
        <span className={css.chevron}>{open ? '▾' : '▸'}</span>
      </button>
      {open ? <pre className={css.detail}>{primaryArg ? `${primaryArg}${outputText ? `\n\n${outputText}` : ''}` : outputText || title}</pre> : null}
    </div>
  )
}
