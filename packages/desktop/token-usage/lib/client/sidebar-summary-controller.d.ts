/**
 * Event-driven client controller backing the resident left-sidebar mini
 * summary card (`sidebar.footer.action`).
 *
 * Zero idle polling by construction:
 * - Fetches lightweight `fields=sidebar-summary` once on start, then only when
 *   a settled request is observed (`subscribeStatsPayload` / `sessions.list`
 *   churn), the active session/model switches, pricing/budget settings commit,
 *   local midnight crosses, or the tab returns to foreground after hidden churn
 *   or staleness.
 * - Peak/off-peak status transitions are computed locally from the cached
 *   `ActivePeakSchedule` with a single boundary-aligned `setTimeout` (zero
 *   background intervals).
 *
 * @module token-usage/client/sidebar-summary-controller
 */
import { type SidebarSummaryPayload } from '../wire.ts';
export interface SidebarSummarySnapshot {
    /** Latest settled today-only summary payload, or `null` before the first load succeeds. */
    readonly data: SidebarSummaryPayload | null;
    /** Whether the initial fetch (with no cached data yet) is in flight. */
    readonly loading: boolean;
    /** Current wall-clock timestamp updated at mount, refresh, focus, and peak boundaries. */
    readonly clockMs: number;
    /** Active model selection provider key for provider-scoped budget alerts (if available). */
    readonly selectedProvider: string | undefined;
}
export interface SidebarSummaryControllerOptions {
    getActiveSessionId?: (() => string | undefined) | undefined;
    getModelSelection?: ((sessionId: string) => {
        provider?: string | undefined;
        model?: string | undefined;
    } | undefined) | undefined;
    subscribeSessionChanges?: ((listener: () => void) => () => void) | undefined;
    subscribeModelSelection?: ((sessionId: string, listener: () => void) => () => void) | undefined;
    fetchSummary?: ((options: {
        model?: string;
        provider?: string;
        signal: AbortSignal;
    }) => Promise<SidebarSummaryPayload>) | undefined;
    now?: (() => number) | undefined;
    isDocumentHidden?: (() => boolean) | undefined;
}
/**
 * Coordinates lifecycle, zero-polling refresh triggers, midnight rollover, and
 * peak-boundary clock ticks for the resident sidebar mini summary card.
 */
export declare class SidebarSummaryController {
    private readonly options;
    private readonly now;
    private readonly fetchSummary;
    private readonly isDocumentHidden;
    private readonly listeners;
    private snapshot;
    private lastSettledAt;
    private lastObservedDay;
    private dirtyWhileHidden;
    private readonly lastChipRequestsBySession;
    private started;
    private disposed;
    private stopDisposers;
    private modelUnsub;
    private watchedModelSessionId;
    private lastSelectionKey;
    private pendingSelectionRefresh;
    private churnTimer;
    private midnightTimer;
    private peakTimer;
    private inflightAbort;
    constructor(options?: SidebarSummaryControllerOptions);
    getSnapshot: () => SidebarSummarySnapshot;
    subscribe: (listener: () => void) => (() => void);
    /** Activate listeners and perform the initial fetch (idempotent). */
    start(): void;
    /** Rebind the active session's model directory listener when `modelDirectories` attaches lazily. */
    onModelDirectoryReady(): void;
    /** Refresh local wall-clock timestamp immediately (e.g. when HoverHint opens to show fresh countdown). */
    refreshClock(): void;
    /** Trigger a lightweight server refresh immediately (e.g. after volatile config updates). */
    refreshFromServer(): Promise<void>;
    /** Pause listeners and clear all timers cleanly. */
    stop(): void;
    /** Permanently dispose controller, timers, and subscribers. */
    dispose(): void;
    private handleStatsPayload;
    private handleSessionOrSelectionEvent;
    private scheduleRefresh;
    private handleForegroundResume;
    private syncClockAndTimers;
    private scheduleMidnightWake;
    private schedulePeakWake;
    private bindActiveSessionModelWatch;
    private readSelectedProvider;
    private currentSelectionKey;
    private clearTimers;
    private abortInflight;
    private updateSnapshot;
}
//# sourceMappingURL=sidebar-summary-controller.d.ts.map