/** Client plugin: registers the Web Automation right-Sidebar tab and tool cards. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { IconGlobeOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { WebAutomationGlobalEvent } from '../types.ts'
import { WebAutomationTab } from './WebAutomationTab.tsx'
import { WebAutomationToolView } from './WebAutomationToolView.tsx'
import { locales, NS } from './locales.ts'

export const WEB_AUTOMATION_TAB_ID = 'gaia-web-automation'
export const WEB_AUTOMATION_TAB_KIND = 'web-automation'

declare module '@deepseek-ai/dsh-client-ui-sidebar-right/client' {
  interface SidebarRightTabParamsMap {
    /** Parameters for the Web Automation tab. */
    'web-automation': { pageLabel?: string }
  }
}

export const inject = ['slots', 'locale', 'sidebarRight', 'sidebarRightTabs']

export function apply(ctx: Context): void {
  const t = ctx.locale.bind(NS)

  ctx.effect(() => ctx.locale.register(NS, locales), 'web-automation: locale')

  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: WEB_AUTOMATION_TAB_ID,
    kind: WEB_AUTOMATION_TAB_KIND,
    multiple: false,
    keepMounted: false,
    priority: 'builtin',
    title: () => t('tab.title'),
    guide: [{
      id: 'web-automation',
      order: 35,
      title: () => t('guide.title'),
      description: () => t('guide.description'),
      icon: IconGlobeOutlineRegular,
    }],
  }), 'web-automation: tab type')

  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab',
    key: WEB_AUTOMATION_TAB_ID,
    locale: NS,
  }, WebAutomationTab)), 'web-automation: tab body')

  ctx.slots.inject('tool.call.toolview', function* () {
    yield ctx.slots.register({ name: 'tool.call.toolview', key: 'web_open', locale: NS }, WebAutomationToolView)
    yield ctx.slots.register({ name: 'tool.call.toolview', key: 'web_evaluate', locale: NS }, WebAutomationToolView)
    yield ctx.slots.register({ name: 'tool.call.toolview', key: 'web_snapshot', locale: NS }, WebAutomationToolView)
    yield ctx.slots.register({ name: 'tool.call.toolview', key: 'web_screenshot', locale: NS }, WebAutomationToolView)
    yield ctx.slots.register({ name: 'tool.call.toolview', key: 'web_console', locale: NS }, WebAutomationToolView)
  })

  // One global event stream: auto-open the tab on a session's first built-in browser tool call.
  ctx.effect(() => {
    if (typeof EventSource !== 'function') return () => {}
    const source = new EventSource('/api/web-automation/events')
    const opened = new Set<string>()
    source.onmessage = (event: MessageEvent<string>) => {
      let message: WebAutomationGlobalEvent
      try { message = JSON.parse(event.data) as WebAutomationGlobalEvent } catch { return }
      if (!message || message.type !== 'tool-started' || !message.sessionId) return
      const sessionId = message.sessionId
      if (opened.has(sessionId)) return
      opened.add(sessionId)
      try {
        type SessionIdArg = Parameters<typeof ctx.sidebarRight.openTabIn>[0]
        ctx.sidebarRight.openTabIn(sessionId as SessionIdArg, WEB_AUTOMATION_TAB_KIND, { revealIfOpened: true })
      } catch {
        try { ctx.sidebarRight.openTab(WEB_AUTOMATION_TAB_KIND, { revealIfOpened: true }) } catch { /* surface not mounted */ }
      }
    }
    return () => source.close()
  }, 'web-automation: auto-open tab')
}
