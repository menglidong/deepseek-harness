import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Composer-dock usage pill (browser half): a cost trigger registered into
 * the `conversation.composer.dock` slot (`order: 10`, after the official
 * stats pills at `order: 0`), rendered as one capsule in the official
 * StatsPills skin. The figure is the WITH-SUBAGENTS fold — the one number
 * no official surface carries — suffixed with a quiet "with subagents"
 * badge only when the scope actually spans a subtree; a solo session's
 * cost renders bare, same scope as the official pills beside it.
 *
 * Clicking opens a detail panel (harness menu chrome, upward of the dock)
 * that explains the total: the folded token figure and cache-hit rate next
 * to it (official pills carry only the single-session token count, so the
 * subtree share has no home but here), the session / subagents split, and
 * a per-model breakdown with the unpriced-models footnote. Panel data is
 * LAZY: the trigger polls `fields=chip` (totals only, subtree scope); the
 * two richer reads (`fields=session` for byModel, a solo-session `chip`
 * read for the split) fire when the panel first opens and again whenever
 * request churn debounces through.
 *
 * The pill refreshes at REQUEST granularity (the header chip's former
 * cadence, inherited whole): `sessionStats` projection churn plus mirror
 * `updatedAt` is debounced 250 ms into one fetch, a failed FIRST fetch
 * retries itself on a 3 s cadence, and later failures keep the prior
 * figures. When usage grows on a new request the figure plays `costPop` —
 * a scale + colour pop whose amplitude follows that step's token
 * intensity. Reduced-motion users get silent figure updates.
 *
 * Visibility contract: a session with no recorded requests renders
 * nothing; a transient fetch miss keeps the previous render.
 *
 * @module token-usage/client/CostPill
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { evaluatePreSendCacheStatus } from "../cache-survival.js";
import { formatUtcOffset, localDayKey, localWeekday, peakScheduleStatus, SLOT_TZ_OFFSET_HOURS, slotTzOffsetHours } from "../wire.js";
import { useAsyncResource, useDebouncedValue } from "./async-resource.js";
import { fetchStats } from "./stats-client.js";
import { totalTokens } from "./day.js";
import { currencyViewOf, formatBudgetPair, formatCost, formatTokens, hitRateDisplay, localizedProviderLabel } from "./format.js";
import { HoverHint } from "./HoverHint.js";
import { PricingStatus, costsAvailable } from "./PricingStatus.js";
import { costCardDisplay, ExcludedCostValue, excludedCostSubline } from "./ExcludedCostText.js";
import { hasModelAssociation, ModelAssociationBadge, PricingAssociationProvider, UnpricedModelTag } from "./PricingAssociations.js";
import { KPI_ICONS } from "./StatCard.js";
import { getPricingRevision, usePricingAssociationRefresh } from "./pricing-associations.js";
import { buildChildIndex, buildStatsFreshnessKey, directSideIds, subtreeIds, subtreeIdsWithSide } from "./session-stats.js";
import { getCostPillSelfCache, getUsageViewCache, setCostPillSelfCache, setUsageViewCache } from "./usage-view-cache.js";
import { useColorSchemeMirror } from "./use-color-scheme.js";
import { useComposerPortalPanel } from "./use-composer-portal-panel.js";
import { useCostInflate } from "./use-cost-inflate.js";
import { publishSessionImageCompressions } from "./ImageCompressedViews.js";
import styles from './CostPill.module.css';
/** Refresh debounce: bursts of session-mirror updates (one request's events)
 * collapse into a single fetch — the header chip's request-scale cadence. */
const REFRESH_DEBOUNCE_MS = 250;
/** Self-heal cadence after a failed first fetch: refresh failures after the
 * first land keep the prior figures (silent mode) and self-heal on the next
 * request churn, so they never reach the error state. */
export const FETCH_FAILURE_RETRY_MS = 3_000;
/** Detail panel max width (px); content-sized centering falls back to it
 * before the panel has a laid-out width. */
const PANEL_MAX_WIDTH = 300;
const PANEL_VIEWPORT_MARGIN = 16;
/** Live clock tick interval (ms) while a peak-scheduled model is active; the
 * next wake is clamped to the upcoming peak/off-peak boundary so the badge
 * flips on time instead of waiting for the next full tick. */
const PEAK_CLOCK_TICK_MS = 30_000;
/** Format a positive countdown duration compactly (`<1m`, `27m`, `1h 12m`, `2d 3h`). */
export function formatPeakCountdown(deltaMs) {
    if (!Number.isFinite(deltaMs) || deltaMs < 60_000)
        return '<1m';
    const totalMinutes = Math.ceil(deltaMs / 60_000);
    if (totalMinutes < 60)
        return `${totalMinutes}m`;
    const totalHours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (totalHours < 24)
        return minutes > 0 ? `${totalHours}h ${minutes}m` : `${totalHours}h`;
    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
}
/**
 * Format an elapsed duration or lower-bound threshold using floor-to-minute
 * rounding (`<1m`, `28m`, `1h 12m`, `1d 4h`) so inequalities like `>28m` /
 * `≥28m` never overstate the actual trigger instant by up to 59 seconds.
 */
export function formatIdleDurationFloor(deltaMs) {
    if (!Number.isFinite(deltaMs) || deltaMs < 60_000)
        return '<1m';
    const totalMinutes = Math.floor(deltaMs / 60_000);
    if (totalMinutes < 60)
        return `${totalMinutes}m`;
    const totalHours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (totalHours < 24)
        return minutes > 0 ? `${totalHours}h ${minutes}m` : `${totalHours}h`;
    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
}
const WEEKDAY_KEYS = [
    'pricing.weekday.1',
    'pricing.weekday.2',
    'pricing.weekday.3',
    'pricing.weekday.4',
    'pricing.weekday.5',
    'pricing.weekday.6',
    'pricing.weekday.7',
];
function formatSlotMinute(minute) {
    const h = Math.floor(minute / 60);
    const m = minute % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
function formatTransitionClock(transition, nowMs, t, tzOffsetHours = SLOT_TZ_OFFSET_HOURS) {
    const clock = formatSlotMinute(transition.minuteOfDay);
    const tzSuffix = tzOffsetHours !== SLOT_TZ_OFFSET_HOURS ? ` (${formatUtcOffset(tzOffsetHours)})` : '';
    // Across 6+ day holiday breaks (e.g. National Day / Spring Festival), a bare
    // weekday label would be ambiguous with this week's same weekday; show MM-DD.
    if (transition.deltaMs >= 6 * 86_400_000) {
        const md = localDayKey(Math.floor(transition.atMs / 1000), tzOffsetHours).slice(5);
        return `${md} ${clock}${tzSuffix}`;
    }
    const todayWeekday = localWeekday(Math.floor(nowMs / 1000), tzOffsetHours);
    if (transition.weekday !== todayWeekday || transition.deltaMs >= 20 * 3_600_000) {
        const dayKey = WEEKDAY_KEYS[transition.weekday - 1];
        if (dayKey !== undefined)
            return `${t(dayKey)} ${clock}${tzSuffix}`;
    }
    return `${clock}${tzSuffix}`;
}
function peakTransitionSummary(status, nowMs, t, tzOffsetHours = SLOT_TZ_OFFSET_HOURS) {
    const next = status.nextTransition;
    if (next === undefined)
        return null;
    const time = formatTransitionClock(next, nowMs, t, tzOffsetHours);
    const head = next.toPeak ? t('panel.peak.toPeak', { time }) : t('panel.peak.toOffPeak', { time });
    if (next.deltaMs < 24 * 3_600_000) {
        return `${head} · ${t('panel.peak.remaining', { duration: formatPeakCountdown(next.deltaMs) })}`;
    }
    return head;
}
function formatCacheMissThreshold(windowMs) {
    const formatted = formatIdleDurationFloor(windowMs);
    if (formatted.startsWith('<'))
        return '>1m';
    return `>${formatted}`;
}
function cachePredictionWindowMs(prediction) {
    const windowMs = prediction.verdict === 'miss' && prediction.reason === 'idle-expired'
        ? prediction.window?.missFromMs
        : undefined;
    return windowMs !== undefined && windowMs > 0 ? windowMs : undefined;
}
function cachePredictionReasonText(prediction, t) {
    switch (prediction.reason) {
        case 'model-switch':
            return t('panel.cache.reason.modelSwitch');
        case 'compaction':
            return t('panel.cache.reason.compaction');
        case 'idle-expired':
            return t('panel.cache.reason.idleExpired');
        default:
            return null;
    }
}
function cachePredictionHintText(prediction, anchor, effectiveNowMs, selected, t) {
    if (prediction.tier === 'deterministic') {
        if (prediction.reason === 'compaction') {
            return t('panel.cache.hint.compaction');
        }
        if (prediction.reason === 'model-switch' && anchor !== undefined) {
            const prevModel = anchor.requestModel;
            const currProvider = selected?.provider !== undefined && selected.provider !== '' ? selected.provider : anchor.provider;
            const currModel = selected?.model !== undefined && selected.model !== '' ? selected.model : prevModel;
            if (currProvider !== anchor.provider || currModel !== prevModel) {
                const prevLabel = currProvider !== anchor.provider ? `${anchor.provider} / ${prevModel}` : prevModel;
                const currLabel = currProvider !== anchor.provider ? `${currProvider} / ${currModel}` : currModel;
                return t('panel.cache.hint.modelSwitch', { prev: prevLabel, curr: currLabel });
            }
        }
        return t('panel.cache.hint.deterministic');
    }
    if (prediction.tier === 'provider-model') {
        const count = String(prediction.meta?.sampleCount ?? 0);
        const misses = String(prediction.meta?.expiredMissCount ?? prediction.meta?.missCount ?? 0);
        const idleMs = anchor !== undefined ? Math.max(0, effectiveNowMs - anchor.endedAt) : 0;
        const idle = formatIdleDurationFloor(idleMs);
        const windowMs = cachePredictionWindowMs(prediction);
        const windowText = windowMs !== undefined ? formatIdleDurationFloor(windowMs) : '<1m';
        return t('panel.cache.hint.providerModel', { idle, count, misses, window: windowText });
    }
    return '';
}
/**
 * Subtract a solo-session summary from its subtree fold.
 * @param tree - the subtree-scoped folded summary.
 * @param self - the solo-session summary (same session, no children).
 * @returns the two shares; costs and tokens are additive so subtraction is
 * exact, and the hit rate is NEVER split (a ratio is not subtractable — the
 * panel recomputes the folded rate from the tree totals instead).
 */
export function splitUsage(tree, self) {
    const sub = (whole, part) => (whole - part > 0 ? whole - part : 0);
    return {
        selfCost: self.totalCost,
        subsCost: sub(tree.totalCost, self.totalCost),
        selfTokens: totalTokens(self.total),
        subsTokens: sub(totalTokens(tree.total), totalTokens(self.total)),
    };
}
/**
 * Render the composer-dock usage pill for the active session. Renders
 * nothing when the session has no recorded usage or while the first fetch
 * is in flight — the "data has no value, the block does not render" rule.
 * @param props - framework session id, the session-list mirror, and the locale seat.
 * @returns the pill (plus its open detail panel), or null when empty/unavailable.
 */
export function CostPill({ sessionId, useSessions, useProjection, nowMs, modelDirectory, t }) {
    const rootRef = useRef(null);
    const panelRef = useRef(null);
    const costRef = useRef(null);
    useColorSchemeMirror(rootRef);
    const [open, setOpen] = useState(false);
    const [associationTick, setAssociationTick] = useState(0);
    const [clockMs, setClockMs] = useState(() => nowMs ?? Date.now());
    usePricingAssociationRefresh(() => {
        setAssociationTick(tick => tick + 1);
    });
    // Follow the composer model chip's live selection so switching from an
    // over-budget provider A to a healthy provider B clears A's dot immediately
    // before the next request lands (while global alerts stay visible).
    const modelService = modelDirectory?.service;
    const readChipSelection = () => {
        if (sessionId === '' || modelService === undefined)
            return undefined;
        try {
            return modelService.directoryFor(sessionId).store.getSnapshot().current ?? undefined;
        }
        catch {
            return undefined;
        }
    };
    const [chipSelection, setChipSelection] = useState(readChipSelection);
    useEffect(() => {
        setChipSelection(readChipSelection());
        if (sessionId === '' || modelService === undefined)
            return;
        let directory;
        try {
            directory = modelService.directoryFor(sessionId);
        }
        catch {
            return;
        }
        return directory.store.subscribe(() => { setChipSelection(readChipSelection()); });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sessionId, modelService]);
    // Same membership as the Usage tab's subtree scope: the active session plus
    // every origin=subagent descendant and direct origin=side conversation.
    // Ordinary forks do not join the fold.
    const byId = useSessions(state => state.byId);
    const childIndex = useMemo(() => buildChildIndex(byId), [byId]);
    const subagentIds = useMemo(() => (sessionId === '' ? [] : subtreeIds(byId, sessionId, childIndex).slice(1)), [byId, sessionId, childIndex]);
    const localSideIds = useMemo(() => (sessionId === '' ? [] : directSideIds(byId, sessionId)), [byId, sessionId]);
    const scopeIds = useMemo(() => (sessionId === '' ? [] : subtreeIdsWithSide(byId, sessionId, childIndex)), [byId, sessionId, childIndex]);
    const liveStats = useProjection('sessionStats');
    // Identity of the id SET: a late mirror delivery changes it, while a real
    // settled request only changes updatedAt / projection fingerprints.
    const scopeIdsKey = scopeIds.join(',');
    const freshnessKey = buildStatsFreshnessKey(scopeIds, {
        activeSessionId: sessionId,
        rows: byId,
        liveSessionStats: liveStats,
    });
    const debouncedFreshnessKey = useDebouncedValue(freshnessKey, REFRESH_DEBOUNCE_MS, sessionId);
    const scopeResetKey = `${sessionId}:${scopeIds.length}`;
    const { onSummary } = useCostInflate(scopeResetKey, costRef);
    // The trigger's poll: subtree totals only (`fields=chip`), the lightest
    // read that feeds cost / tokens / hit rate.
    // A late session-mirror / sessionStats delivery reruns the trigger's
    // effect inside the first debounce window. Coalesce that run: it belongs
    // to the same batch of events as the mount read, not a new settled
    // request. A real pricing-association change is a new intent and refetches.
    const recentRef = useRef(undefined);
    const [treeRes, retryTree] = useAsyncResource(signal => {
        const recent = recentRef.current;
        // Two debounce windows cover a mirror that arrives a little after
        // mount; `coalesced` allows it at most once. Only a changed id SET
        // within the SAME session coalesces — switching sessions, projection /
        // updatedAt churn, and pricing-association changes must refetch.
        const canReuse = recent !== undefined
            && !recent.coalesced
            && recent.sessionId === sessionId
            && recent.scopeIdsKey !== scopeIdsKey
            && recent.associationTick === associationTick
            && Date.now() - recent.at < REFRESH_DEBOUNCE_MS * 2;
        if (canReuse && recent !== undefined) {
            recentRef.current = { ...recent, scopeIdsKey, at: Date.now(), coalesced: true };
            return Promise.resolve(recent.value);
        }
        const requestSessionId = sessionId;
        const pricingRevision = getPricingRevision();
        return fetchChipSummary(requestSessionId, 'subtree', signal).then(value => {
            if (value !== null && !signal.aborted) {
                publishSessionImageCompressions(requestSessionId, value.imageCompressions ?? []);
                if (pricingRevision === getPricingRevision()) {
                    recentRef.current = { sessionId: requestSessionId, scopeIdsKey, associationTick, at: Date.now(), value, coalesced: false };
                }
            }
            return value;
        });
    }, [debouncedFreshnessKey, associationTick], { silentAfterFirst: true, retryToken: 0, scopeKey: sessionId });
    const summary = treeRes.status === 'ready' ? treeRes.value : null;
    useEffect(() => {
        if (summary !== null)
            onSummary(summary);
    }, [summary, onSummary]);
    // A failed first fetch renders nothing and self-heals on the retry
    // cadence; later failures keep the prior render (silent mode).
    useEffect(() => {
        if (treeRes.status !== 'error')
            return;
        const timer = window.setTimeout(retryTree, FETCH_FAILURE_RETRY_MS);
        return () => { window.clearTimeout(timer); };
    }, [treeRes, retryTree]);
    // Panel reads, LAZY on first open and CACHED across close/reopen & remounts:
    // nothing flies while the panel is closed, and closing never overwrites the
    // settled snapshot with null. Reopening with unchanged freshness reuses the
    // existing snapshot with zero extra requests; reopening after new requests or
    // remounting paints the cached snapshot on frame 1 and refreshes silently.
    const panelFetchKey = `${sessionId}\t${debouncedFreshnessKey}\t${String(associationTick)}`;
    const detail = useLazyCachedSummary({
        open,
        sessionId,
        fetchKey: panelFetchKey,
        readCache: readDetailCache,
        writeCache: writeDetailCache,
        fetcher: fetchDetailSummary,
    });
    const hasServerDerived = (summary?.sessionIds?.length ?? 0) > 1;
    const hasDerived = scopeIds.length > 1 || hasServerDerived;
    const selfSummary = useLazyCachedSummary({
        open: open && hasDerived,
        sessionId,
        fetchKey: panelFetchKey,
        readCache: readSelfCache,
        writeCache: writeSelfCache,
        fetcher: fetchSelfSummary,
    });
    // Session switches close the panel — the split it explains no longer holds.
    useEffect(() => {
        setOpen(false);
    }, [sessionId]);
    const peakSchedule = summary?.peakSchedule;
    // Evaluated before the timer effect: when idle has not yet reached
    // `missFromMs`, `nextCheckAtMs` drives a single boundary-aligned wake.
    const cachePrediction = evaluatePreSendCacheStatus(summary?.cacheSurvival, nowMs ?? clockMs, chipSelection);
    const cacheNextCheckAtMs = cachePrediction?.nextCheckAtMs;
    // Run a boundary-aligned timer when either a peak schedule or a cache
    // verdict flip timestamp is active (and no deterministic `nowMs` override
    // was passed). Peak-scheduled models keep the 30s countdown cadence clamped
    // to the earlier of the peak boundary and `cacheNextCheckAtMs`; cache-only
    // sessions schedule a single wake at `cacheNextCheckAtMs` (zero polling).
    // Focus / visibility regain resyncs immediately against throttled tabs.
    useEffect(() => {
        if (nowMs !== undefined || (peakSchedule === undefined && cacheNextCheckAtMs === undefined))
            return;
        let timer;
        const clear = () => {
            if (timer !== undefined) {
                window.clearTimeout(timer);
                timer = undefined;
            }
        };
        const tick = () => {
            clear();
            const now = Date.now();
            setClockMs(now);
            const peakBoundaryMs = peakSchedule !== undefined
                ? peakScheduleStatus(peakSchedule, now).nextTransition?.atMs
                : undefined;
            const activeCacheCheckMs = cacheNextCheckAtMs !== undefined && cacheNextCheckAtMs > now
                ? cacheNextCheckAtMs
                : undefined;
            const nextBoundaryMs = peakBoundaryMs !== undefined && activeCacheCheckMs !== undefined
                ? Math.min(peakBoundaryMs, activeCacheCheckMs)
                : (peakBoundaryMs ?? activeCacheCheckMs);
            if (peakSchedule !== undefined) {
                const delayMs = nextBoundaryMs !== undefined
                    ? Math.max(0, Math.min(PEAK_CLOCK_TICK_MS, nextBoundaryMs - now))
                    : PEAK_CLOCK_TICK_MS;
                timer = window.setTimeout(tick, delayMs);
            }
            else if (nextBoundaryMs !== undefined) {
                const delayMs = Math.max(0, Math.min(2_147_483_647, nextBoundaryMs - now));
                timer = window.setTimeout(tick, delayMs);
            }
        };
        const resync = () => {
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden')
                return;
            tick();
        };
        tick();
        window.addEventListener('focus', resync);
        document.addEventListener('visibilitychange', resync);
        return () => {
            clear();
            window.removeEventListener('focus', resync);
            document.removeEventListener('visibilitychange', resync);
        };
    }, [nowMs, peakSchedule, cacheNextCheckAtMs]);
    // Refresh the local clock whenever the panel opens (and while it stays open
    // for non-peak sessions with a cache anchor) so elapsed `已静默 {idle}` copy
    // stays current even after `cacheNextCheckAtMs` has already passed, without
    // adding any background polling while the panel is closed.
    const hasCacheAnchor = summary?.cacheSurvival?.anchor !== undefined;
    useEffect(() => {
        if (nowMs !== undefined || !open)
            return;
        const refreshClock = () => {
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden')
                return;
            setClockMs(Date.now());
        };
        setClockMs(Date.now());
        if (peakSchedule !== undefined || !hasCacheAnchor)
            return;
        const timer = window.setInterval(refreshClock, PEAK_CLOCK_TICK_MS);
        window.addEventListener('focus', refreshClock);
        document.addEventListener('visibilitychange', refreshClock);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener('focus', refreshClock);
            document.removeEventListener('visibilitychange', refreshClock);
        };
    }, [nowMs, open, peakSchedule, hasCacheAnchor]);
    // Body-portaled fixed placement (escapes composerSeat's `will-change: transform`
    // and `z-index: 9` stacking context), outside-pointer/Escape dismissal, and
    // dark-mode color-scheme mirroring.
    const panelStyle = useComposerPortalPanel({
        open,
        anchorRef: rootRef,
        panelRef,
        maxWidth: PANEL_MAX_WIDTH,
        onClose: () => { setOpen(false); },
        margin: PANEL_VIEWPORT_MARGIN,
    });
    if (summary === null || summary.total.requests === 0)
        return null;
    const effectiveNowMs = nowMs ?? clockMs;
    const cacheAnchor = summary.cacheSurvival?.anchor;
    const isCacheMiss = cachePrediction?.verdict === 'miss';
    const isDeterministicCacheMiss = isCacheMiss && cachePrediction?.tier === 'deterministic';
    const cacheMissText = isCacheMiss
        ? t(isDeterministicCacheMiss ? 'panel.cache.deterministicMiss' : 'panel.cache.likelyMiss')
        : null;
    const cacheWindowMs = cachePrediction !== undefined
        ? cachePredictionWindowMs(cachePrediction)
        : undefined;
    const cacheReasonText = isCacheMiss && cachePrediction !== undefined
        ? cachePredictionReasonText(cachePrediction, t)
        : null;
    const cacheRightText = !isCacheMiss || cachePrediction === undefined
        ? null
        : cachePrediction.reason === 'idle-expired' && cacheWindowMs !== undefined
            ? formatCacheMissThreshold(cacheWindowMs)
            : cacheReasonText;
    const cacheHintText = isCacheMiss && cachePrediction !== undefined
        ? cachePredictionHintText(cachePrediction, cacheAnchor, effectiveNowMs, chipSelection, t)
        : '';
    const peakTz = peakSchedule !== undefined
        ? (peakSchedule.tzOffsetHours ?? slotTzOffsetHours(peakSchedule.slots[0], SLOT_TZ_OFFSET_HOURS))
        : SLOT_TZ_OFFSET_HOURS;
    const peakTzHintText = peakTz === SLOT_TZ_OFFSET_HOURS
        ? t('panel.peak.tzHint')
        : t('panel.peak.tzHintCustom', { offset: formatUtcOffset(peakTz) });
    const peakStatus = peakSchedule !== undefined && costsAvailable(summary.costState)
        ? peakScheduleStatus(peakSchedule, effectiveNowMs)
        : undefined;
    const peakTransitionText = peakStatus !== undefined
        ? peakTransitionSummary(peakStatus, effectiveNowMs, t, peakTz)
        : null;
    const view = currencyViewOf(summary);
    const costText = costsAvailable(summary.costState) ? formatCost(summary.totalCost, view) : '—';
    const totalDisplay = costCardDisplay({
        totalCost: summary.totalCost,
        excludedCost: summary.excludedCost,
        excludedProviderCount: summary.excludedProviderCount,
        costState: summary.costState,
        view,
    });
    const excludedSubline = excludedCostSubline(summary.excludedCost, summary.excludedProviderCount, summary.costState, view, t);
    const tokensValue = formatTokens(totalTokens(summary.total));
    const hit = hitRateDisplay(summary.total);
    // Separate subagent descendants from direct side conversations, merging
    // server-authoritative rosters from `detail` so archived side chats are
    // recognized and unused blank side tabs (0 requests) are omitted.
    const detailSideIds = detail?.sideConversations?.map(item => item.id) ?? [];
    const sideIdSet = new Set([...localSideIds, ...detailSideIds]);
    const detailSubagentIds = detail?.subagents?.children
        .filter(item => item.mode !== 'external')
        .map(item => item.id) ?? [];
    const subagentIdSet = new Set([...subagentIds, ...detailSubagentIds]);
    for (const id of sideIdSet)
        subagentIdSet.delete(id);
    const detailChildren = detail?.children;
    const hasChildActivity = (child) => child !== undefined && (child.total.requests > 0 || (child.total.failures ?? 0) > 0);
    const serverSessionIdSet = summary.sessionIds !== undefined ? new Set(summary.sessionIds) : null;
    const isConfirmedBlankLocal = (id) => {
        if (serverSessionIdSet !== null && serverSessionIdSet.has(id))
            return false;
        const row = byId[id];
        return row?.blank === true;
    };
    let sideCount = detail === null
        ? [...sideIdSet].filter(id => !isConfirmedBlankLocal(id)).length
        : sideIdSet.size;
    let sideCostFromDetail = 0;
    let sideTokensFromDetail = 0;
    if (detailChildren !== undefined && sideIdSet.size > 0) {
        let activeSideCount = 0;
        for (const id of sideIdSet) {
            const child = detailChildren[id];
            if (hasChildActivity(child)) {
                activeSideCount += 1;
                sideCostFromDetail += child.totalCost;
                sideTokensFromDetail += totalTokens(child.total);
            }
        }
        sideCount = activeSideCount;
    }
    let subCount = detail === null
        ? [...subagentIdSet].filter(id => !isConfirmedBlankLocal(id)).length
        : subagentIdSet.size;
    if (detailChildren !== undefined && subagentIdSet.size > 0) {
        const hasAnySubagentUsage = [...subagentIdSet].some(id => hasChildActivity(detailChildren[id]));
        if (!hasAnySubagentUsage)
            subCount = 0;
    }
    if (detail === null && subCount === 0 && sideCount === 0 && hasServerDerived) {
        subCount = (summary.sessionIds?.length ?? 1) - 1;
    }
    const hasSubagents = subCount > 0;
    const hasSideChats = sideCount > 0;
    const showSplitSection = hasSubagents || hasSideChats;
    const scopeTagText = hasSubagents && hasSideChats
        ? t('pill.scopeTagBoth')
        : hasSideChats
            ? t('pill.scopeTagSide')
            : hasSubagents
                ? t('pill.scopeTag')
                : null;
    const baseAriaLabel = hasSubagents && hasSideChats
        ? t('pill.costWithBoth', { value: costText })
        : hasSideChats
            ? t('pill.costWithSide', { value: costText })
            : hasSubagents
                ? t('pill.costWithSubs', { value: costText })
                : t('pill.cost', { value: costText });
    const budget = summary.budget;
    const selectedProvider = chipSelection?.provider !== undefined && chipSelection.provider !== ''
        ? chipSelection.provider
        : undefined;
    const activeProviderKey = selectedProvider
        ?? summary.activeProvider
        ?? detail?.byProvider?.find(row => row.provider !== '')?.provider;
    const activeProviderBudget = activeProviderKey !== undefined
        ? budget?.providers?.find(item => item.provider === activeProviderKey)
        : undefined;
    const budgetAlertState = budget?.overall === 'exceeded' || activeProviderBudget?.overall === 'exceeded'
        ? 'exceeded'
        : budget?.overall === 'warn' || activeProviderBudget?.overall === 'warn'
            ? 'warn'
            : null;
    const panelBudgetTone = budgetAlertState !== null
        ? budgetAlertState
        : (budget?.overall ?? activeProviderBudget?.overall ?? null);
    const budgetStateLabel = budgetAlertState === 'exceeded'
        ? t('pill.budget.exceeded')
        : budgetAlertState === 'warn'
            ? t('pill.budget.warn')
            : null;
    const budgetTriggeredByProviderOnly = budgetAlertState !== null
        && budget?.overall !== budgetAlertState
        && activeProviderBudget?.overall === budgetAlertState;
    const budgetTitleLabel = budgetStateLabel !== null && budgetTriggeredByProviderOnly && activeProviderBudget !== undefined
        ? `${localizedProviderLabel(activeProviderBudget.provider, activeProviderBudget.displayName ?? detail?.providerNames?.[activeProviderBudget.provider], t)} · ${budgetStateLabel}`
        : budgetStateLabel;
    const ariaLabelParts = [
        baseAriaLabel,
        peakStatus !== undefined ? t(peakStatus.isPeak ? 'pill.peak.ariaPeak' : 'pill.peak.ariaOffPeak') : null,
        isCacheMiss ? t(isDeterministicCacheMiss ? 'pill.cache.ariaDeterministicMiss' : 'pill.cache.ariaLikelyMiss') : null,
        budgetStateLabel,
    ].filter((part) => part !== null && part !== '');
    const ariaLabel = ariaLabelParts.join(' · ');
    const peakTitleParts = peakStatus !== undefined
        ? [
            `${t(peakStatus.isPeak ? 'panel.peak.activePeak' : 'panel.peak.activeOffPeak')}${peakStatus.isPeak && peakStatus.multiplier !== undefined ? ` ×${peakStatus.multiplier}` : ''}`,
            peakTransitionText,
            peakTzHintText,
        ]
        : [];
    const cacheTitleLabel = isCacheMiss && cacheMissText !== null
        ? (cacheReasonText !== null ? `${cacheMissText} · ${cacheReasonText}` : cacheMissText)
        : null;
    const pillTitleParts = [...peakTitleParts, cacheTitleLabel, budgetTitleLabel]
        .filter((part) => part !== null && part !== '');
    const pillTitle = pillTitleParts.length > 0 ? pillTitleParts.join(' · ') : undefined;
    // Panel shares: the split waits on the solo read; when both subagents and
    // side chats coexist, separating their shares also waits on `detail`.
    const split = selfSummary !== null ? splitUsage(summary, selfSummary) : null;
    const bothBreakdownReady = split !== null && detail !== null;
    const subagentsRowCost = hasSubagents && hasSideChats
        ? (split !== null ? Math.max(0, split.subsCost - sideCostFromDetail) : 0)
        : (split?.subsCost ?? 0);
    const subagentsRowTokens = hasSubagents && hasSideChats
        ? (split !== null ? Math.max(0, split.subsTokens - sideTokensFromDetail) : 0)
        : (split?.subsTokens ?? 0);
    const sideRowCost = hasSubagents && hasSideChats
        ? sideCostFromDetail
        : (split?.subsCost ?? 0);
    const sideRowTokens = hasSubagents && hasSideChats
        ? sideTokensFromDetail
        : (split?.subsTokens ?? 0);
    const detailPeak = detail?.peakBreakdown;
    const showDetailPeakShare = detailPeak !== undefined
        && detailPeak.peakCost > 0
        && costsAvailable(summary.costState)
        && summary.totalCost > 0;
    const detailPeakPct = showDetailPeakShare
        ? Math.max(1, Math.min(100, Math.round((detailPeak.peakCost / summary.totalCost) * 100)))
        : null;
    const detailByModel = detail?.byModel ?? [];
    const detailCostsReady = detail !== null && costsAvailable(detail.costState);
    const unpricedSet = new Set(detailCostsReady ? (detail?.unpricedModels ?? []) : []);
    const showModelSection = detail !== null && (detailByModel.length > 1
        || (detailByModel.length === 1 && (unpricedSet.has(detailByModel[0].model)
            || hasModelAssociation(detailByModel[0].model, detail.modelResolutions)))
        || (detailCostsReady && detail.unpricedModels.length > 0));
    const panel = open
        ? (_jsxs("div", { ref: panelRef, className: styles.panel, role: "dialog", "aria-label": t('panel.title'), style: panelStyle, children: [_jsxs("div", { className: styles.panelBody, children: [_jsxs("span", { className: styles.panelHead, children: [_jsxs("span", { className: styles.panelTitle, children: [t('panel.self'), scopeTagText !== null && _jsx("span", { className: styles.scopeTag, children: scopeTagText })] }), _jsx("span", { className: totalDisplay.valueMuted ? `${styles.panelTotal} ${styles.panelTotalMuted}` : styles.panelTotal, children: totalDisplay.value })] }), _jsxs("span", { className: styles.usageLine, children: [_jsxs("span", { className: styles.usageItem, children: [_jsx("span", { className: styles.lineIcon, "aria-hidden": "true", children: KPI_ICONS.tokens }), t('panel.tokens', { value: tokensValue })] }), _jsx("span", { className: styles.dot, children: "\u00B7" }), _jsxs("span", { className: styles.usageItem, children: [_jsx("span", { className: styles.lineIcon, "aria-hidden": "true", children: KPI_ICONS.hit }), t('panel.hitRate', { value: hit.text })] })] }), excludedSubline !== undefined && (_jsx("div", { className: styles.excludedSubline, "data-excluded-subline": "true", children: excludedSubline })), (summary.associationStorageError !== undefined
                            || summary.customPricingStorageError !== undefined
                            || (summary.cloudCoveredCustomPrices !== undefined && summary.cloudCoveredCustomPrices.length > 0)
                            || !costsAvailable(summary.costState)) && (_jsx("div", { className: styles.pricingStatus, children: _jsx(PricingStatus, { costState: summary.costState, pricingUnavailableReason: summary.pricingUnavailableReason, associationStorageError: summary.associationStorageError, customPricingStorageError: summary.customPricingStorageError, cloudCoveredCustomPrices: summary.cloudCoveredCustomPrices, t: t }) })), peakStatus !== undefined && (_jsxs("div", { className: `${styles.peakBanner} ${peakStatus.isPeak ? styles.peakBannerPeak : styles.peakBannerOffPeak}`, title: peakTzHintText, "data-peak-banner": peakStatus.isPeak ? 'peak' : 'off-peak', children: [_jsxs("div", { className: styles.peakBannerMain, children: [_jsxs("span", { className: styles.peakBannerState, children: [_jsx("span", { className: styles.peakDot, "aria-hidden": "true" }), _jsx("span", { children: t(peakStatus.isPeak ? 'panel.peak.activePeak' : 'panel.peak.activeOffPeak') }), peakStatus.isPeak && peakStatus.multiplier !== undefined && (_jsxs("span", { className: styles.peakMult, children: ["\u00D7", peakStatus.multiplier] }))] }), peakTransitionText !== null && (_jsx("span", { className: styles.peakBannerNext, children: peakTransitionText }))] }), showDetailPeakShare && detailPeakPct !== null && (_jsxs("div", { className: styles.peakBannerSub, children: [_jsx("span", { children: t('panel.peak.share', { pct: String(detailPeakPct) }) }), detailPeak.offPeakSaving > 0 && (_jsx("span", { className: styles.peakBannerSaving, children: t('panel.peak.saving', { amount: formatCost(detailPeak.offPeakSaving, view) }) }))] }))] })), isCacheMiss && cachePrediction !== undefined && cacheMissText !== null && (_jsx("div", { className: `${styles.cacheBanner} ${styles.cacheBannerMiss}`, "data-cache-banner": "miss", "data-cache-tier": cachePrediction.tier, children: _jsxs("div", { className: styles.peakBannerMain, children: [_jsxs("span", { className: styles.peakBannerState, children: [_jsx("span", { className: styles.peakDot, "aria-hidden": "true" }), _jsx("span", { children: cacheMissText })] }), (cacheRightText !== null || cacheHintText !== '') && (_jsxs("span", { className: styles.cacheBannerRight, children: [cacheRightText !== null && (_jsx("span", { className: styles.peakBannerNext, children: cacheRightText })), cacheHintText !== '' && (_jsx(HoverHint, { label: cacheHintText, side: "top", maxWidth: 260, children: _jsx("button", { type: "button", className: styles.cacheHintBtn, "aria-label": t('card.hintBadgeAria'), onClick: event => { event.stopPropagation(); }, children: "?" }) }))] }))] }) })), showSplitSection && (_jsx("div", { className: styles.sectionSep, children: _jsxs("div", { className: styles.rows, children: [_jsxs("span", { className: styles.row, children: [_jsx("span", { className: styles.rowLabel, children: t('panel.main') }), _jsx("span", { className: styles.rowValue, children: split === null
                                                    ? _jsx("span", { className: styles.pending, children: "\u2026" })
                                                    : _jsxs(_Fragment, { children: [costsAvailable(summary.costState) && costsAvailable(selfSummary?.costState) ? formatCost(split.selfCost, view) : '—', _jsx("span", { className: styles.tok, children: t('panel.tokens', { value: formatTokens(split.selfTokens) }) })] }) })] }), hasSubagents && (_jsxs("span", { className: `${styles.row} ${styles.rowSub}`, children: [_jsx("span", { className: styles.rowLabel, children: t('panel.subs', { count: subCount }) }), _jsx("span", { className: styles.rowValue, children: (hasSideChats ? !bothBreakdownReady : split === null)
                                                    ? _jsx("span", { className: styles.pending, children: "\u2026" })
                                                    : _jsxs(_Fragment, { children: [costsAvailable(summary.costState) && costsAvailable(selfSummary?.costState) ? formatCost(subagentsRowCost, view) : '—', _jsx("span", { className: styles.tok, children: t('panel.tokens', { value: formatTokens(subagentsRowTokens) }) })] }) })] })), hasSideChats && (_jsxs("span", { className: `${styles.row} ${styles.rowSub}`, children: [_jsx("span", { className: styles.rowLabel, children: t('panel.side', { count: sideCount }) }), _jsx("span", { className: styles.rowValue, children: (hasSubagents ? !bothBreakdownReady : split === null)
                                                    ? _jsx("span", { className: styles.pending, children: "\u2026" })
                                                    : _jsxs(_Fragment, { children: [costsAvailable(summary.costState) && costsAvailable(selfSummary?.costState) ? formatCost(sideRowCost, view) : '—', _jsx("span", { className: styles.tok, children: t('panel.tokens', { value: formatTokens(sideRowTokens) }) })] }) })] }))] }) })), showModelSection && detail !== null && (_jsxs("div", { className: styles.sectionSep, children: [_jsx("div", { className: styles.groupLabel, children: t('panel.byModel') }), _jsxs("div", { className: styles.rows, children: [detail.byModel.map(row => (_jsx(ModelRow, { row: row, view: view, t: t, unpriced: unpricedSet.has(row.model), costReady: costsAvailable(detail.costState), available: costsAvailable(detail.costState) && !unpricedSet.has(row.model) }, row.model))), costsAvailable(detail.costState) && detail.unpricedModels.length > 0 && (_jsxs("span", { className: `${styles.row} ${styles.unpriced}`, children: [_jsx("span", { className: styles.rowLabel, children: t('panel.unpriced', { count: detail.unpricedModels.length }) }), _jsx("span", { className: styles.rowValue, children: t('panel.unpricedNote') })] }))] })] }))] }), budget !== undefined && (budget.periods.length > 0 || activeProviderBudget !== undefined) && (_jsxs("div", { className: `${styles.budgetFooter} ${budgetFooterToneClass(panelBudgetTone)}`, "data-budget-panel": true, children: [budget.periods.map(item => {
                            const ready = budget.costReady && item.spent !== null && item.ratio !== null;
                            const pairText = formatBudgetPair(ready ? item.spent : null, item.limit, budget.currency, false);
                            const pctText = ready && item.ratio !== null ? `${String(Math.round(item.ratio * 100))}%` : null;
                            return (_jsxs("div", { className: styles.budgetFooterRow, "data-budget-period": item.period, children: [_jsxs("span", { className: styles.budgetFooterLabel, children: [_jsx("span", { className: `${styles.budgetDot} ${budgetPeriodDotClass(item.level, ready)}`, "aria-hidden": "true" }), t(item.period === 'daily' ? 'panel.budget.daily' : 'panel.budget.monthly')] }), _jsx("span", { className: budgetFooterValClass(item.level, ready), children: pairText }), pctText !== null && (_jsx("span", { className: budgetFooterPctClass(item.level, ready), children: pctText }))] }, item.period));
                        }), budget.blocked === true && (_jsx("div", { className: styles.budgetBlockedNote, children: t('panel.budget.blocked') })), activeProviderBudget !== undefined && (() => {
                            const providerBudgetHeaderText = t('panel.budget.providerHeader', {
                                provider: localizedProviderLabel(activeProviderBudget.provider, activeProviderBudget.displayName ?? detail?.providerNames?.[activeProviderBudget.provider], t),
                            });
                            return (_jsxs(_Fragment, { children: [_jsx("div", { className: styles.budgetFooterHeaderRow, "data-budget-provider-header": activeProviderBudget.provider, title: providerBudgetHeaderText, children: _jsx("span", { className: styles.budgetFooterHeaderLabel, children: providerBudgetHeaderText }) }), activeProviderBudget.periods.map(item => {
                                        const ready = budget.costReady && item.spent !== null && item.ratio !== null;
                                        const pairText = formatBudgetPair(ready ? item.spent : null, item.limit, budget.currency, false);
                                        const pctText = ready && item.ratio !== null ? `${String(Math.round(item.ratio * 100))}%` : null;
                                        return (_jsxs("div", { className: styles.budgetFooterRow, "data-budget-provider-period": item.period, children: [_jsxs("span", { className: styles.budgetFooterLabel, children: [_jsx("span", { className: `${styles.budgetDot} ${budgetPeriodDotClass(item.level, ready)}`, "aria-hidden": "true" }), t(item.period === 'daily' ? 'panel.budget.daily' : 'panel.budget.monthly')] }), _jsx("span", { className: budgetFooterValClass(item.level, ready), children: pairText }), pctText !== null && (_jsx("span", { className: budgetFooterPctClass(item.level, ready), children: pctText }))] }, `provider-${item.period}`));
                                    }), activeProviderBudget.excludedFromCost && (_jsx("div", { className: styles.budgetBlockedNote, children: t('panel.budget.providerExcluded') })), activeProviderBudget.blocked && !activeProviderBudget.excludedFromCost && (_jsx("div", { className: styles.budgetBlockedNote, children: t('panel.budget.providerBlocked') }))] }));
                        })()] }))] }))
        : null;
    return (_jsx("div", { ref: rootRef, className: styles.root, children: _jsxs(PricingAssociationProvider, { resolutions: detail?.modelResolutions, feedVersion: detail?.feedVersion ?? summary.feedVersion, view: view, t: t, children: [_jsxs("button", { type: "button", className: budgetAlertState === 'exceeded' ? `${styles.pill} ${styles.pillExceeded}` : styles.pill, "aria-haspopup": "dialog", "aria-expanded": open, "aria-label": `${ariaLabel}，${t('panel.openHint')}`, title: pillTitle, onClick: () => { setOpen(!open); }, children: [_jsxs("svg", { className: styles.glyph, viewBox: "0 0 14 14", width: "14", height: "14", "aria-hidden": true, children: [_jsx("circle", { cx: "7", cy: "7", r: "5.5", fill: "none", stroke: "currentColor", strokeWidth: "1.2" }), _jsx("path", { d: "M4.8 4.5 L7 7.2 L9.2 4.5 M7 7.2 V10 M5.2 8 H8.8 M5.2 9.4 H8.8", fill: "none", stroke: "currentColor", strokeWidth: "1.2" })] }), _jsx("span", { ref: costRef, className: styles.cost, children: costText }), budgetAlertState !== null && (_jsx("span", { className: `${styles.budgetDot} ${budgetAlertState === 'exceeded' ? styles.budgetDotExceeded : styles.budgetDotWarn}`, "data-budget-state": budgetAlertState, "aria-hidden": "true" })), peakStatus !== undefined && (_jsxs("span", { className: peakStatus.isPeak ? styles.peakBadge : styles.offPeakBadge, "data-peak-state": peakStatus.isPeak ? 'peak' : 'off-peak', children: [_jsx("span", { className: styles.peakDot, "aria-hidden": "true" }), _jsx("span", { className: styles.peakLabel, children: t(peakStatus.isPeak ? 'pill.peak.badge' : 'pill.offPeak.badge') })] })), isCacheMiss && (_jsxs("span", { className: styles.cacheMissBadge, "data-cache-state": "miss", children: [_jsx("span", { className: styles.peakDot, "aria-hidden": "true" }), _jsx("span", { className: styles.peakLabel, children: t('pill.cache.missBadge') })] }))] }), panel !== null && (typeof document !== 'undefined' ? createPortal(panel, document.body) : panel)] }) }));
}
function budgetFooterToneClass(overall) {
    if (overall === 'exceeded')
        return styles.budgetFooterExceeded ?? '';
    if (overall === 'warn')
        return styles.budgetFooterWarn ?? '';
    return styles.budgetFooterOk ?? '';
}
function budgetPeriodDotClass(level, ready) {
    if (!ready || level === null)
        return styles.budgetDotUnavailable ?? '';
    if (level === 'exceeded')
        return styles.budgetDotExceeded ?? '';
    if (level === 'warn')
        return styles.budgetDotWarn ?? '';
    return styles.budgetDotOk ?? '';
}
function budgetFooterValClass(level, ready) {
    const base = styles.budgetFooterVal ?? '';
    if (!ready || level === null)
        return base;
    if (level === 'exceeded')
        return `${base} ${styles.budgetFooterValExceeded ?? ''}`;
    if (level === 'warn')
        return `${base} ${styles.budgetFooterValWarn ?? ''}`;
    return base;
}
function budgetFooterPctClass(level, ready) {
    const base = styles.budgetFooterPct ?? '';
    if (!ready || level === null)
        return base;
    if (level === 'exceeded')
        return `${base} ${styles.budgetFooterPctExceeded ?? ''}`;
    if (level === 'warn')
        return `${base} ${styles.budgetFooterPctWarn ?? ''}`;
    return base;
}
/** One per-model breakdown row: model id + request count, billed cost, tokens. */
function ModelRow({ row, view, costReady, available, unpriced, t, }) {
    return (_jsxs("span", { className: styles.row, children: [_jsxs("span", { className: styles.rowLabel, children: [_jsx("span", { className: styles.modelName, title: row.model, children: row.model }), unpriced && _jsx(UnpricedModelTag, { model: row.model, t: t }), _jsx(ModelAssociationBadge, { model: row.model, t: t }), _jsxs("span", { className: styles.requests, children: ["\u00D7 ", row.totals.requests] })] }), _jsxs("span", { className: styles.rowValue, children: [costReady && row.allCostExcluded === true
                        ? _jsx(ExcludedCostValue, { excludedCost: row.excludedCost, view: view, t: t, compact: true })
                        : available ? formatCost(row.cost, view) : '—', _jsx("span", { className: styles.tok, children: formatTokens(totalTokens(row.totals)) })] })] }));
}
function readDetailCache(sessionId) {
    return getUsageViewCache(sessionId, 'tree')?.summary;
}
function writeDetailCache(sessionId, summary) {
    setUsageViewCache(sessionId, 'tree', summary);
}
function readSelfCache(sessionId) {
    return (getCostPillSelfCache(sessionId) ?? getUsageViewCache(sessionId, 'session'))?.summary;
}
function writeSelfCache(sessionId, summary) {
    setCostPillSelfCache(sessionId, summary);
}
function fetchDetailSummary(sessionId, signal) {
    if (sessionId === '')
        return Promise.resolve(null);
    return fetchStats({ intent: 'session', root: sessionId, scope: 'subtree' }, { signal });
}
function fetchSelfSummary(sessionId, signal) {
    return fetchChipSummary(sessionId, 'self', signal);
}
function fetchChipSummary(root, scope, signal) {
    if (root === '')
        return Promise.resolve(null);
    return fetchStats({ intent: 'chip', root, scope }, { signal });
}
/**
 * Manage one lazy-loaded, module-cached summary for the CostPill detail panel.
 * Closing the panel preserves the last resolved snapshot instead of resetting to
 * `null`, and reopening with an unchanged `fetchKey` skips redundant fetches.
 */
function useLazyCachedSummary(options) {
    const { open, sessionId, fetchKey, readCache, writeCache, fetcher } = options;
    const [entry, setEntry] = useState(() => ({
        sessionId,
        value: sessionId === '' ? null : (readCache(sessionId) ?? null),
    }));
    const settledRef = useRef({ sessionId, key: null });
    useEffect(() => {
        if (settledRef.current.sessionId !== sessionId) {
            settledRef.current = { sessionId, key: null };
            setEntry({ sessionId, value: sessionId === '' ? null : (readCache(sessionId) ?? null) });
        }
        if (!open || sessionId === '') {
            if (settledRef.current.key !== null && settledRef.current.key !== fetchKey && readCache(sessionId) === undefined) {
                settledRef.current = { sessionId, key: null };
                setEntry({ sessionId, value: null });
            }
            return;
        }
        if (settledRef.current.key === fetchKey)
            return;
        const controller = new AbortController();
        const requestSessionId = sessionId;
        const requestKey = fetchKey;
        const pricingRevision = getPricingRevision();
        fetcher(requestSessionId, controller.signal)
            .then(value => {
            if (controller.signal.aborted || value === null || pricingRevision !== getPricingRevision())
                return;
            settledRef.current = { sessionId: requestSessionId, key: requestKey };
            writeCache(requestSessionId, value);
            setEntry({ sessionId: requestSessionId, value });
        })
            .catch(() => {
            // Keep the prior snapshot on screen (or `null` before the first load)
            // and leave `settledRef.current.key` unchanged so reopening retries.
        });
        return () => { controller.abort(); };
    }, [open, sessionId, fetchKey, readCache, writeCache, fetcher]);
    const cachedForSession = useMemo(() => (sessionId === '' ? null : (readCache(sessionId) ?? null)), [sessionId, open, readCache]);
    if (sessionId === '')
        return null;
    return entry.sessionId === sessionId ? (entry.value ?? cachedForSession) : cachedForSession;
}
//# sourceMappingURL=CostPill.js.map