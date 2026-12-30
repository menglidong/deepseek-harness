/**
 * The conversation view tab "Usage" (browser half): one entry of the
 * `conversation.view` slot ring (beside Chat / Trajectory), rendering the
 * per-session token & cost dashboard for the ACTIVE conversation. The tab
 * shows the focused session's totals (successful requests with a failure
 * pill, 4 token buckets, cost, hit rate, TTFT average, decode throughput) with a
 * scope switch between the session alone and its whole subagent subtree, a
 * per-hour trend chart and the per-model table from the host stats route
 * (`root` + `scope` scoped), and a subagent table below — each row drill-in
 * switches the focus to that child.
 *
 * Data sources: token/cost figures come from the host route (the pricing
 * rule chain's authority). The header's TTFT and throughput come from the
 * framework's retained `sessionStats` projection (`useProjection`), which
 * covers history written before this plugin was installed; the SUBAGENT
 * table's two timing columns instead read `children[].timing`, folded by the
 * host from recorded requests (post-install, timed requests only). A
 * footnote states both scopes so the difference is not a surprise.
 *
 * The subagent table's rows come from two sources: the session mirror lists
 * the LOCAL children (which is what makes a row drillable) and the host's
 * `subagents` roster supplies each child's semantic name and delegation
 * label — and is the only place an external child appears, as a dimmed,
 * non-drillable row that states it holds no local usage.
 *
 * On DSH 0.2/0.3 hosts, the root declares `data-conversation-composer-overlay`
 * so ConversationRoot hides the chat-column width handles and overlays the
 * composer seat. On DSH 0.4.0+ hosts (where that attribute and its `:has()`
 * rule were removed in favor of a sticky composer inside `[data-conversation-scroll]`),
 * the view detects the sticky composer seat in a layout effect and switches to
 * the official negative-bottom-margin + inner scroller layout while keeping
 * `dockMode="rail"` strictly unaffected.
 *
 * @module token-usage/client/UsageView
 */
import type { ReactNode } from 'react';
import type { SnapshotSelectorHook, TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { ConversationFocus, ConversationViewRequest } from '@deepseek-ai/dsh-client-ui-conversation/client';
import type { SessionListState, SessionSnapshot, UseProjection } from '@deepseek-ai/dsh-api-session-controller/client';
import type { SessionId } from '@deepseek-ai/dsh-client-connection/client';
import type { ContextHealthFeatureSource } from './card-form.ts';
import { type ManualCompactResult } from './ContextHealthCard.tsx';
import type { ObservableBooleanSource, UsageViewStateStore } from './usage-dock.ts';
export type { UsageScope } from './usage-dock.ts';
/** Props: the conversation-view runtime seat (standard kit) plus the locale
 * seat. `useSession` is optional for standalone callers/tests; when supplied
 * by the host slot, live running state replaces idle 5s fallback polling. */
export interface UsageViewProps {
    useSession?: SnapshotSelectorHook<SessionSnapshot> | undefined;
    useSessions: SnapshotSelectorHook<SessionListState>;
    useProjection: UseProjection;
    sessionId: SessionId;
    /** Host conversation-view callback that jumps to the Trajectory inspector for a tool call. */
    inspectCall?: ((callId: string) => void) | undefined;
    /** Optional session-controller helper that pages older history through `seq` so Trajectory can focus & open details. */
    ensureHistoryThrough?: ((seq: number) => Promise<void> | void) | undefined;
    /** Optional host callback to execute `/compact` on the active root session. */
    compactSession?: (() => Promise<ManualCompactResult>) | undefined;
    /** Explicit Beta Context Checkup override (defaults to `false`). */
    contextHealthEnabled?: boolean | undefined;
    /** Live-subscribed Beta Context Checkup feature source injected by the client plugin entry. */
    contextHealthFeature?: ContextHealthFeatureSource | undefined;
    /** Host conversation-view callback to switch views within the current session. */
    openView?: ((view: string, focus: ConversationFocus) => void) | undefined;
    /** One-shot focus request delivered by `conversation.view`. */
    viewRequest?: ConversationViewRequest | {
        readonly view: string;
        readonly focus: unknown;
    } | null | undefined;
    /** Acknowledge a consumed `viewRequest` on `conversation.view`. */
    completeViewRequest?: (() => void) | undefined;
    /** Current container dock placement (`'inline'` in main view, `'rail'` in right sidebar). */
    dockMode?: 'inline' | 'rail' | undefined;
    /** Static override indicating whether right-sidebar docking is available. */
    canDockToRail?: boolean | undefined;
    /** Live-subscribed availability source for right-sidebar docking. */
    dockAvailableSource?: ObservableBooleanSource | undefined;
    /** Action invoked when the user clicks "Dock to sidebar" in inline mode. */
    onDockToRail?: ((openView?: ((view: string, focus: ConversationFocus) => void) | undefined) => void) | undefined;
    /** Action invoked when the user clicks "Expand" in rail mode. */
    onExpandToInline?: (() => void) | undefined;
    /** Lifted per-session view control store shared across inline <-> rail transitions. */
    viewStateStore?: UsageViewStateStore | undefined;
    /** Notification fired when inline UsageView mounts or updates its `openView` callback. */
    onInlineMounted?: ((sessionId: SessionId, openView: ((view: string, focus: ConversationFocus) => void) | undefined) => void) | undefined;
    t: TranslateNS<'token-usage'>;
}
/**
 * Render the Usage view tab for the active conversation.
 * @param props - the framework session kit, the session mirror, and the
 * locale seat (from the registration's `locale:` declaration).
 * @returns the dashboard: header (scope switch, context health pill),
 * the compact single-row KPI band (6 slim stat cards + 4-bucket share/filter tile),
 * the full-width trend/model panel, the request pool, and the subagent table.
 */
export declare function UsageView({ useSession, useSessions, useProjection, sessionId, inspectCall, ensureHistoryThrough, compactSession, contextHealthEnabled, contextHealthFeature, openView, viewRequest, completeViewRequest, dockMode, canDockToRail, dockAvailableSource, onDockToRail, onExpandToInline, viewStateStore, onInlineMounted, t, }: UsageViewProps): ReactNode;
//# sourceMappingURL=UsageView.d.ts.map