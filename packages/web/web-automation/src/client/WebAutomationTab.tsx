/** Right-Sidebar tab: live ego screenshot view, status/chips, and action log table. */

import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { DragEvent as ReactDragEvent, PointerEvent as ReactPointerEvent } from 'react'
import { IconGlobeOutlineRegular, IconPlayOutlineRegular, IconLoadingOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {
  WebAutomationAction,
  WebAutomationState,
  WebAutomationStreamEvent,
} from '../types.ts'
import { launchEgo, selectPage } from './api.ts'
import css from './WebAutomationTab.module.css'

export interface WebAutomationTabProps {
  sessionId: string
}

type TabProps = WebAutomationTabProps & PropsLocale<'webAutomation'>

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function formatClock(epochMs: number): string {
  const d = new Date(epochMs)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

function formatCompactDuration(durationMs: number | undefined, runningText: string): string {
  if (durationMs === undefined) return runningText
  if (durationMs >= 10_000) return `${(durationMs / 1000).toFixed(1)}s`
  return `${Math.round(durationMs)}ms`
}

function mergeAction(list: WebAutomationAction[], incoming: WebAutomationAction): WebAutomationAction[] {
  const idx = list.findIndex(item => item.id === incoming.id)
  if (idx < 0) return [...list, incoming]
  const next = list.slice()
  next[idx] = incoming
  return next
}

const ActionTable = memo(function ActionTable({
  actions,
  t,
}: {
  actions: WebAutomationAction[]
  t: TabProps['t']
}) {
  const labels = {
    name: t('table.name'),
    command: t('table.command'),
    time: t('table.time'),
    duration: t('table.duration'),
    open: t('kind.open'),
    evaluate: t('kind.evaluate'),
    snapshot: t('kind.snapshot'),
    screenshot: t('kind.screenshot'),
    console: t('kind.console'),
    running: t('running'),
    empty: t('action.empty'),
  }
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const expanded = expandedId === null ? undefined : actions.find(item => item.id === expandedId)
  return (
    <div className={css.tableSection}>
      <div className={css.tableScroll}>
        <table className={css.table}>
          <colgroup>
            <col className={css.colName} />
            <col className={css.colCommand} />
            <col className={css.colTime} />
            <col className={css.colDuration} />
          </colgroup>
          <thead>
            <tr>
              <th>{labels.name}</th>
              <th>{labels.command}</th>
              <th>{labels.time}</th>
              <th>{labels.duration}</th>
            </tr>
          </thead>
          <tbody>
            {actions.length === 0 ? (
              <tr><td className={css.emptyCell} colSpan={4}>{labels.empty}</td></tr>
            ) : [...actions].reverse().map((item) => {
              const kindText = item.kind === 'open' ? labels.open
                : item.kind === 'evaluate' ? labels.evaluate
                  : item.kind === 'screenshot' ? labels.screenshot
                    : item.kind === 'console' ? labels.console
                      : labels.snapshot
              return (
                <tr
                  key={item.id}
                  className={item.id === expandedId ? css.selectedRow : undefined}
                  onClick={() => setExpandedId(prev => (prev === item.id ? null : item.id))}
                  data-status={item.status}
                >
                  <td className={css.nameCell}>
                    <span className={css.ellipsis}>{kindText}</span>
                  </td>
                  <td className={css.ellipsis} title={item.command}>{item.command}</td>
                  <td>{formatClock(item.startedAt)}</td>
                  <td>{formatCompactDuration(item.durationMs, labels.running)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {expanded ? <pre className={css.commandDetail}>{expanded.command}</pre> : null}
    </div>
  )
})

export function WebAutomationTab({ sessionId, t }: TabProps) {
  const [state, setState] = useState<WebAutomationState | null>(null)
  const [actions, setActions] = useState<WebAutomationAction[]>([])
  const [hasFrame, setHasFrame] = useState(false)
  const [launching, setLaunching] = useState(false)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const rafRef = useRef<number | null>(null)
  const pendingFrameRef = useRef<string | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const panRef = useRef<{ id: number; x: number; y: number; left: number; top: number } | null>(null)
  const zoomAnchorRef = useRef<{ ratioX: number; ratioY: number; offsetX: number; offsetY: number } | null>(null)
  const [zoom, setZoom] = useState(1)

  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    // Passive-by-default React onWheel cannot preventDefault, so bind natively: plain wheel zooms the
    // preview instead of scrolling the panel column, anchored at the pointer so the point under it stays put.
    const onWheel = (event: WheelEvent) => {
      if (!event.deltaY) return
      event.preventDefault()
      const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15
      const next = Math.min(8, Math.max(1, Math.round(zoom * factor * 1000) / 1000))
      if (next === zoom) return
      const img = imgRef.current
      const imgRect = img?.getBoundingClientRect()
      const rect = el.getBoundingClientRect()
      if (imgRect && imgRect.width > 0 && imgRect.height > 0) {
        zoomAnchorRef.current = {
          ratioX: Math.min(1, Math.max(0, (event.clientX - imgRect.left) / imgRect.width)),
          ratioY: Math.min(1, Math.max(0, (event.clientY - imgRect.top) / imgRect.height)),
          offsetX: event.clientX - rect.left,
          offsetY: event.clientY - rect.top,
        }
      }
      setZoom(next)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      el.removeEventListener('wheel', onWheel)
    }
  }, [zoom])

  useLayoutEffect(() => {
    const anchor = zoomAnchorRef.current
    const el = stageRef.current
    const img = imgRef.current
    zoomAnchorRef.current = null
    if (!anchor || !el || !img || zoom <= 1) return
    el.scrollLeft = img.offsetLeft + anchor.ratioX * img.offsetWidth - anchor.offsetX
    el.scrollTop = img.offsetTop + anchor.ratioY * img.offsetHeight - anchor.offsetY
  }, [zoom])

  const finishPan = useCallback(() => {
    const pan = panRef.current
    panRef.current = null
    const el = stageRef.current
    if (pan && el && typeof el.hasPointerCapture === 'function' && el.hasPointerCapture(pan.id)) {
      el.releasePointerCapture(pan.id)
    }
  }, [])

  useEffect(() => {
    const onBlur = (): void => { finishPan() }
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('blur', onBlur)
      finishPan()
    }
  }, [finishPan])

  // While zoomed, pan owns the gesture: letting native image drag start fires pointercancel, drops a
  // Files entry onto the chat composer, and leaves the preview behind. At 1x native file drag stays intact.
  const handlePanStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    const el = stageRef.current
    if (!el || zoom <= 1 || event.button !== 0) return
    panRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY, left: el.scrollLeft, top: el.scrollTop }
    event.preventDefault()
    if (typeof el.setPointerCapture === 'function') el.setPointerCapture(event.pointerId)
  }
  const handlePanMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const el = stageRef.current
    const pan = panRef.current
    if (!el || !pan || event.pointerId !== pan.id) return
    if (event.buttons !== 1) {
      finishPan()
      return
    }
    event.preventDefault()
    el.scrollLeft = pan.left - (event.clientX - pan.x)
    el.scrollTop = pan.top - (event.clientY - pan.y)
  }
  const handlePanEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (panRef.current?.id === event.pointerId) finishPan()
  }
  const handleDragStart = (event: ReactDragEvent<HTMLDivElement>) => {
    if (zoom > 1) event.preventDefault()
  }
  // Rounded once here so the inline width and the badge never carry float noise like 114.99999999999999%.
  const zoomPercent = Math.round(zoom * 100)

  useEffect(() => {
    const streamId = (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`)
    const url = `/api/web-automation/stream?sessionId=${encodeURIComponent(sessionId)}&streamId=${encodeURIComponent(streamId)}&visible=1`
    const source = new EventSource(url)
    setState(null)
    setActions([])
    setHasFrame(false)
    const paintNow = (): void => {
      const latest = pendingFrameRef.current
      if (!latest || !imgRef.current) return
      pendingFrameRef.current = null
      imgRef.current.src = `data:image/jpeg;base64,${latest}`
    }
    const schedulePaint = (): void => {
      if (rafRef.current !== null) return
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null
        paintNow()
      })
    }
    source.onmessage = (event: MessageEvent<string>) => {
      let message: WebAutomationStreamEvent
      try { message = JSON.parse(event.data) as WebAutomationStreamEvent } catch { return }
      if (message.type === 'init') {
        setState(message.state)
        setActions(message.actions)
        return
      }
      if (message.type === 'state') {
        setState(message.state)
        return
      }
      if (message.type === 'actions') {
        setActions(message.actions)
        return
      }
      if (message.type === 'action-upsert') {
        setActions(prev => mergeAction(prev, message.action))
        return
      }
      if (message.type === 'frame') {
        pendingFrameRef.current = message.data
        schedulePaint()
        setHasFrame(prev => (prev ? prev : true))
      }
    }
    // rAF stops firing while the panel is hidden or the window is occluded, which used to leave the
    // handle claimed forever: later frames piled up unpainted and the picture froze on the last one.
    const watchdog = setInterval(() => {
      if (pendingFrameRef.current === null) return
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
      paintNow()
    }, 1000)
    return () => {
      source.close()
      clearInterval(watchdog)
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [sessionId])

  const handleLaunch = useCallback(() => {
    if (launching) return
    setLaunching(true)
    void launchEgo(sessionId).catch(() => undefined).finally(() => setLaunching(false))
  }, [sessionId, launching])

  const handleSelectPage = useCallback((label: string) => {
    void selectPage(sessionId, label).catch(() => undefined)
    setState(prev => (prev ? { ...prev, activePageLabel: label } : prev))
  }, [sessionId])

  const status = state?.status ?? 'idle'
  const versionText = state?.version ?? t('version.unknown')
  const statusLabel = t(status === 'live' ? 'status.live'
    : status === 'starting' ? 'status.starting'
      : status === 'not-installed' ? 'status.not-installed'
        : status === 'user-control' ? 'status.user-control'
          : status === 'degraded' ? 'status.degraded'
            : status === 'stopping' ? 'status.stopping' : 'status.idle')
  const dotClass = status === 'live' ? `${css.dot} ${css.dotLive}` : (status === 'starting' || status === 'degraded') ? `${css.dot} ${css.dotBusy}` : css.dot

  const environments = state?.environments ?? []

  return (
    <div className={css.root} data-testid="web-automation-tab" data-session-id={sessionId} data-status={status}>
      <div className={css.header}>
        <span className={css.statusLine}>
          <span className={dotClass} aria-hidden="true" />
          <span>{statusLabel}</span>
          <span>· {versionText}</span>
        </span>
        <select className={css.envSelect} value={state?.serverName ?? ''} disabled aria-label={t('environment.default')}>
          <option value="">{state?.serverName || t('environment.default')}</option>
          {environments.filter(e => e !== state?.serverName).map(env => <option key={env} value={env}>{env}</option>)}
        </select>
      </div>

      <div className={css.chips}>
        <span className={css.chip} title={state?.spaceName}>
          <span className={css.chipText}>{state?.spaceName || '…'}</span>
        </span>
        {(state?.tabs.length ? state.tabs : []).map((tab) => {
          const active = tab.label === state?.activePageLabel || (state?.activePageLabel === null && tab.active)
          return (
            <button
              key={tab.label}
              type="button"
              className={active ? `${css.chip} ${css.chipButton} ${css.chipActive}` : `${css.chip} ${css.chipButton}`}
              title={`${tab.title} · ${tab.url}`}
              onClick={() => handleSelectPage(tab.label)}
            >
              <span className={css.chipText}>{tab.label}{tab.title ? ` ${tab.title}` : ''}</span>
            </button>
          )
        })}
      </div>

      {status === 'user-control' && hasFrame ? <div className={css.banner}>{t('notice.userControl')}</div> : null}
      {status === 'degraded' && hasFrame ? (
        <div className={css.banner}>
          {t('notice.degraded')}
          {state?.lastFrameAt ? t('notice.frameAt', { time: formatClock(state.lastFrameAt) }) : ''}
        </div>
      ) : null}

      {zoom > 1 && hasFrame ? (
        <div className={css.zoomHint}>
          {t('zoom.badge', { scale: String(zoomPercent) })} · {t('zoom.hint')}
        </div>
      ) : null}
      <div
        ref={stageRef}
        className={zoom > 1 ? `${css.stage} ${css.stageZoomed}` : css.stage}
        onPointerDown={handlePanStart}
        onPointerMove={handlePanMove}
        onPointerUp={handlePanEnd}
        onPointerCancel={handlePanEnd}
        onLostPointerCapture={handlePanEnd}
        onDragStart={handleDragStart}
        onDoubleClick={() => {
          finishPan()
          zoomAnchorRef.current = null
          setZoom(1)
          const el = stageRef.current
          if (el) {
            el.scrollLeft = 0
            el.scrollTop = 0
          }
        }}
      >
        <img
          ref={imgRef}
          className={zoom > 1 ? `${css.frame} ${css.frameZoomed}` : css.frame}
          alt=""
          draggable={zoom <= 1}
          style={{ display: hasFrame ? 'block' : 'none', width: zoom > 1 ? `${zoomPercent}%` : undefined }}
        />
        {!hasFrame ? (
          <div className={css.overlay}>
            <IconGlobeOutlineRegular size={28} />
            {status === 'not-installed' || state?.installed === false ? (
              <>
                <div className={css.overlayTitle}>{t('empty.notInstalled')}</div>
                <div className={css.overlayHint}>{t('empty.notInstalledHint')}</div>
                <button
                  type="button"
                  className={css.primaryButton}
                  onClick={() => { window.open('https://lite.ego.app/', '_blank', 'noopener,noreferrer') }}
                >
                  {t('action.install')}
                </button>
              </>
            ) : (
              <>
                <div className={css.overlayTitle}>{t('empty.title')}</div>
                <div className={css.overlayHint}>{t('empty.hint')}</div>
                <button type="button" className={css.primaryButton} onClick={handleLaunch} disabled={launching}>
                  {launching ? <IconLoadingOutlineRegular size={14} /> : <IconPlayOutlineRegular size={14} />}
                  {launching ? t('action.launching') : t('action.launch')}
                </button>
              </>
            )}
          </div>
        ) : null}
      </div>

      <ActionTable actions={actions} t={t} />
    </div>
  )
}
