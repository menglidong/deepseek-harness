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
import { peakScheduleStatus, } from "../wire.js";
import { fetchStats, subscribeStatsPayload } from "./stats-client.js";
/** Debounce window collapsing rapid settlement bursts into one refresh. */
const CHURN_DEBOUNCE_MS = 350;
/** Skip redundant session-list churn fetches right after a settled refresh. */
const RECENT_SETTLE_SUPPRESS_MS = 600;
/** Foreground resume refresh threshold when idle for a long stretch. */
const STALE_FOCUS_REFRESH_MS = 5 * 60_000;
/** Cap individual wall-clock timeout slices against OS sleep drift. */
const MAX_TIMER_SLICE_MS = 3_600_000;
/** Minimum delay before firing a boundary wake (ms). */
const MIN_TIMER_DELAY_MS = 50;
function formatLocalDayKey(nowMs) {
    const date = new Date(nowMs);
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${String(y)}-${m}-${d}`;
}
function nextLocalMidnightMs(nowMs) {
    const date = new Date(nowMs);
    const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 0, 0, 1, 0);
    return next.getTime();
}
/**
 * Coordinates lifecycle, zero-polling refresh triggers, midnight rollover, and
 * peak-boundary clock ticks for the resident sidebar mini summary card.
 */
export class SidebarSummaryController {
    options;
    now;
    fetchSummary;
    isDocumentHidden;
    listeners = new Set();
    snapshot;
    lastSettledAt = 0;
    lastObservedDay;
    dirtyWhileHidden = false;
    lastChipRequestsBySession = new Map();
    started = false;
    disposed = false;
    stopDisposers = [];
    modelUnsub;
    watchedModelSessionId;
    lastSelectionKey = '';
    pendingSelectionRefresh = false;
    churnTimer;
    midnightTimer;
    peakTimer;
    inflightAbort;
    constructor(options = {}) {
        this.options = options;
        this.now = options.now ?? (() => Date.now());
        this.fetchSummary = options.fetchSummary ?? (opts => fetchStats({
            intent: 'sidebar-summary',
            ...(opts.model !== undefined ? { model: opts.model } : {}),
            ...(opts.provider !== undefined ? { provider: opts.provider } : {}),
        }, { signal: opts.signal }));
        this.isDocumentHidden = options.isDocumentHidden ?? (() => typeof document !== 'undefined' && document.hidden === true);
        const initialNow = this.now();
        this.lastObservedDay = formatLocalDayKey(initialNow);
        this.snapshot = {
            data: null,
            loading: false,
            clockMs: initialNow,
            selectedProvider: this.readSelectedProvider(),
        };
    }
    getSnapshot = () => this.snapshot;
    subscribe = (listener) => {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    };
    /** Activate listeners and perform the initial fetch (idempotent). */
    start() {
        if (this.disposed || this.started)
            return;
        this.started = true;
        const unsubStats = subscribeStatsPayload(payload => {
            this.handleStatsPayload(payload);
        });
        this.stopDisposers.push(unsubStats);
        const unsubSessions = this.options.subscribeSessionChanges?.(() => {
            this.handleSessionOrSelectionEvent();
        });
        if (unsubSessions !== undefined)
            this.stopDisposers.push(unsubSessions);
        this.bindActiveSessionModelWatch();
        if (typeof document !== 'undefined') {
            const onVisibility = () => {
                if (!this.isDocumentHidden()) {
                    this.handleForegroundResume();
                }
            };
            document.addEventListener('visibilitychange', onVisibility);
            this.stopDisposers.push(() => { document.removeEventListener('visibilitychange', onVisibility); });
        }
        if (typeof window !== 'undefined') {
            const onFocus = () => { this.handleForegroundResume(); };
            const onConfigUpdated = () => { this.scheduleRefresh(true); };
            window.addEventListener('focus', onFocus);
            window.addEventListener('token-usage:pricing-table-changed', onConfigUpdated);
            window.addEventListener('token-usage:excluded-cost-providers-changed', onConfigUpdated);
            window.addEventListener('token-usage:provider-cost-multipliers-changed', onConfigUpdated);
            window.addEventListener('token-usage:peak-rules-changed', onConfigUpdated);
            this.stopDisposers.push(() => {
                window.removeEventListener('focus', onFocus);
                window.removeEventListener('token-usage:pricing-table-changed', onConfigUpdated);
                window.removeEventListener('token-usage:excluded-cost-providers-changed', onConfigUpdated);
                window.removeEventListener('token-usage:provider-cost-multipliers-changed', onConfigUpdated);
                window.removeEventListener('token-usage:peak-rules-changed', onConfigUpdated);
            });
        }
        this.lastSelectionKey = this.currentSelectionKey();
        this.syncClockAndTimers();
        void this.refreshFromServer();
    }
    /** Rebind the active session's model directory listener when `modelDirectories` attaches lazily. */
    onModelDirectoryReady() {
        if (this.disposed)
            return;
        this.modelUnsub?.();
        this.modelUnsub = undefined;
        this.watchedModelSessionId = undefined;
        if (!this.started)
            return;
        this.bindActiveSessionModelWatch();
        const nextKey = this.currentSelectionKey();
        if (nextKey !== this.lastSelectionKey) {
            this.lastSelectionKey = nextKey;
            this.updateSnapshot({ selectedProvider: this.readSelectedProvider() });
            this.scheduleRefresh(true);
        }
    }
    /** Refresh local wall-clock timestamp immediately (e.g. when HoverHint opens to show fresh countdown). */
    refreshClock() {
        if (this.disposed)
            return;
        const nowMs = this.now();
        const today = formatLocalDayKey(nowMs);
        const dayCrossed = today !== this.lastObservedDay;
        this.lastObservedDay = today;
        this.updateSnapshot({ clockMs: nowMs });
        if (dayCrossed && this.started) {
            void this.refreshFromServer();
        }
    }
    /** Trigger a lightweight server refresh immediately (e.g. after volatile config updates). */
    async refreshFromServer() {
        if (this.disposed || !this.started)
            return;
        if (this.isDocumentHidden()) {
            this.dirtyWhileHidden = true;
            return;
        }
        if (typeof fetch !== 'function' && this.options.fetchSummary === undefined)
            return;
        this.abortInflight();
        const controller = new AbortController();
        this.inflightAbort = controller;
        this.dirtyWhileHidden = false;
        const activeId = this.options.getActiveSessionId?.();
        const selection = activeId !== undefined && activeId !== ''
            ? this.options.getModelSelection?.(activeId)
            : undefined;
        if (this.snapshot.data === null && !this.snapshot.loading) {
            this.updateSnapshot({ loading: true });
        }
        try {
            const payload = await this.fetchSummary({
                ...(selection?.model !== undefined && selection.model !== '' ? { model: selection.model } : {}),
                ...(selection?.provider !== undefined && selection.provider !== '' ? { provider: selection.provider } : {}),
                signal: controller.signal,
            });
            if (controller.signal.aborted || this.disposed)
                return;
            const nowMs = this.now();
            this.lastSettledAt = nowMs;
            this.lastObservedDay = payload.day;
            this.updateSnapshot({
                data: payload,
                loading: false,
                clockMs: nowMs,
                selectedProvider: this.readSelectedProvider(),
            });
            this.syncClockAndTimers();
        }
        catch {
            if (controller.signal.aborted || this.disposed)
                return;
            // Keep prior snapshot silently on transient errors; first-fetch failure
            // leaves `data: null, loading: false` so the button stays clean & clickable.
            if (this.snapshot.loading) {
                this.updateSnapshot({ loading: false });
            }
        }
        finally {
            if (this.inflightAbort === controller)
                this.inflightAbort = undefined;
        }
    }
    /** Pause listeners and clear all timers cleanly. */
    stop() {
        if (!this.started)
            return;
        this.started = false;
        this.clearTimers();
        this.abortInflight();
        this.modelUnsub?.();
        this.modelUnsub = undefined;
        this.watchedModelSessionId = undefined;
        this.pendingSelectionRefresh = false;
        this.dirtyWhileHidden = false;
        while (this.stopDisposers.length > 0) {
            try {
                this.stopDisposers.pop()?.();
            }
            catch {
                // Guard listener teardown errors.
            }
        }
    }
    /** Permanently dispose controller, timers, and subscribers. */
    dispose() {
        if (this.disposed)
            return;
        this.disposed = true;
        this.stop();
        this.listeners.clear();
    }
    handleStatsPayload(payload) {
        if (this.disposed || !this.started)
            return;
        if (payload.scope === 'sidebar-summary') {
            const nowMs = this.now();
            this.lastSettledAt = nowMs;
            this.lastObservedDay = payload.day;
            this.updateSnapshot({
                data: payload,
                loading: false,
                clockMs: nowMs,
                selectedProvider: this.readSelectedProvider(),
            });
            this.syncClockAndTimers();
            return;
        }
        if (payload.scope === 'session' && 'total' in payload) {
            const sid = payload.sessionIds[0];
            if (sid !== undefined && sid !== '') {
                const prev = this.lastChipRequestsBySession.get(sid);
                const next = payload.total.requests;
                this.lastChipRequestsBySession.set(sid, next);
                if (prev !== undefined && next > prev) {
                    this.scheduleRefresh(true);
                }
            }
        }
    }
    handleSessionOrSelectionEvent() {
        if (this.disposed || !this.started)
            return;
        this.bindActiveSessionModelWatch();
        const nextKey = this.currentSelectionKey();
        if (nextKey !== this.lastSelectionKey) {
            this.pendingSelectionRefresh = true;
            this.lastSelectionKey = nextKey;
            this.updateSnapshot({ selectedProvider: this.readSelectedProvider() });
        }
        if (this.isDocumentHidden()) {
            this.dirtyWhileHidden = true;
            return;
        }
        this.scheduleRefresh(false);
    }
    scheduleRefresh(force) {
        if (this.disposed || !this.started)
            return;
        if (this.isDocumentHidden()) {
            this.dirtyWhileHidden = true;
            return;
        }
        if (force)
            this.pendingSelectionRefresh = true;
        if (this.churnTimer !== undefined) {
            clearTimeout(this.churnTimer);
            this.churnTimer = undefined;
        }
        this.churnTimer = setTimeout(() => {
            this.churnTimer = undefined;
            if (this.disposed || !this.started)
                return;
            const forced = this.pendingSelectionRefresh;
            this.pendingSelectionRefresh = false;
            if (!forced && (this.now() - this.lastSettledAt) < RECENT_SETTLE_SUPPRESS_MS)
                return;
            void this.refreshFromServer();
        }, CHURN_DEBOUNCE_MS);
    }
    handleForegroundResume() {
        if (this.disposed || !this.started)
            return;
        const nowMs = this.now();
        const today = formatLocalDayKey(nowMs);
        const dayCrossed = today !== this.lastObservedDay;
        this.lastObservedDay = today;
        this.updateSnapshot({ clockMs: nowMs, selectedProvider: this.readSelectedProvider() });
        this.syncClockAndTimers();
        const stale = this.lastSettledAt === 0 || (nowMs - this.lastSettledAt) >= STALE_FOCUS_REFRESH_MS;
        if (dayCrossed || this.dirtyWhileHidden || stale) {
            void this.refreshFromServer();
        }
    }
    syncClockAndTimers() {
        this.scheduleMidnightWake();
        this.schedulePeakWake();
    }
    scheduleMidnightWake() {
        if (this.midnightTimer !== undefined) {
            clearTimeout(this.midnightTimer);
            this.midnightTimer = undefined;
        }
        if (this.disposed || !this.started)
            return;
        const nowMs = this.now();
        const delay = Math.max(MIN_TIMER_DELAY_MS, Math.min(MAX_TIMER_SLICE_MS, nextLocalMidnightMs(nowMs) - nowMs));
        this.midnightTimer = setTimeout(() => {
            this.midnightTimer = undefined;
            if (this.disposed || !this.started)
                return;
            const currentNow = this.now();
            const today = formatLocalDayKey(currentNow);
            if (today !== this.lastObservedDay) {
                this.lastObservedDay = today;
                this.updateSnapshot({ clockMs: currentNow });
                void this.refreshFromServer();
            }
            this.scheduleMidnightWake();
        }, delay);
    }
    schedulePeakWake() {
        if (this.peakTimer !== undefined) {
            clearTimeout(this.peakTimer);
            this.peakTimer = undefined;
        }
        if (this.disposed || !this.started)
            return;
        const schedule = this.snapshot.data?.peakSchedule;
        if (schedule === undefined)
            return;
        const nowMs = this.now();
        const nextTransition = peakScheduleStatus(schedule, nowMs).nextTransition;
        if (nextTransition === undefined)
            return;
        const remaining = nextTransition.atMs - nowMs;
        const delay = Math.max(MIN_TIMER_DELAY_MS, Math.min(MAX_TIMER_SLICE_MS, remaining + 250));
        this.peakTimer = setTimeout(() => {
            this.peakTimer = undefined;
            if (this.disposed || !this.started)
                return;
            this.updateSnapshot({ clockMs: this.now() });
            this.schedulePeakWake();
        }, delay);
    }
    bindActiveSessionModelWatch() {
        const activeId = this.options.getActiveSessionId?.();
        if (activeId === this.watchedModelSessionId)
            return;
        this.modelUnsub?.();
        this.modelUnsub = undefined;
        this.watchedModelSessionId = activeId;
        if (activeId !== undefined && activeId !== '') {
            this.modelUnsub = this.options.subscribeModelSelection?.(activeId, () => {
                this.handleSessionOrSelectionEvent();
            });
        }
    }
    readSelectedProvider() {
        const activeId = this.options.getActiveSessionId?.();
        if (activeId === undefined || activeId === '')
            return undefined;
        const provider = this.options.getModelSelection?.(activeId)?.provider;
        return provider !== undefined && provider !== '' ? provider : undefined;
    }
    currentSelectionKey() {
        const activeId = this.options.getActiveSessionId?.() ?? '';
        const sel = activeId !== '' ? this.options.getModelSelection?.(activeId) : undefined;
        return `${activeId}\t${sel?.provider ?? ''}\t${sel?.model ?? ''}`;
    }
    clearTimers() {
        if (this.churnTimer !== undefined) {
            clearTimeout(this.churnTimer);
            this.churnTimer = undefined;
        }
        if (this.midnightTimer !== undefined) {
            clearTimeout(this.midnightTimer);
            this.midnightTimer = undefined;
        }
        if (this.peakTimer !== undefined) {
            clearTimeout(this.peakTimer);
            this.peakTimer = undefined;
        }
    }
    abortInflight() {
        if (this.inflightAbort !== undefined) {
            this.inflightAbort.abort();
            this.inflightAbort = undefined;
        }
    }
    updateSnapshot(patch) {
        const prev = this.snapshot;
        const next = {
            data: patch.data !== undefined ? patch.data : prev.data,
            loading: patch.loading !== undefined ? patch.loading : prev.loading,
            clockMs: patch.clockMs !== undefined ? patch.clockMs : prev.clockMs,
            selectedProvider: 'selectedProvider' in patch ? patch.selectedProvider : prev.selectedProvider,
        };
        if (next.data === prev.data
            && next.loading === prev.loading
            && next.clockMs === prev.clockMs
            && next.selectedProvider === prev.selectedProvider) {
            return;
        }
        this.snapshot = next;
        for (const listener of [...this.listeners])
            listener();
    }
}
//# sourceMappingURL=sidebar-summary-controller.js.map