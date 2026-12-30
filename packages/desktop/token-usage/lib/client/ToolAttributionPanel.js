import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Minimal Tool / MCP context re-read token ranking panel with on-demand
 * deep-dive modal on row click.
 *
 * Shared by the Global Context Checkup overview and single-session
 * `ContextHealthCard`. The card itself renders only sanitized tool/source names
 * and cumulative context re-read tokens; clicking any row opens a compact
 * `<dialog>` showing single-call peak re-read, output/retention stats, size
 * distribution, and top contributing sessions or turns.
 *
 * @module token-usage/client/ToolAttributionPanel
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatTokens } from "./format.js";
import { HoverHint } from "./HoverHint.js";
import { useFloatingOverlay } from "./use-floating-overlay.js";
import shared from './PricingDialog.module.css';
import styles from './ToolAttributionPanel.module.css';
const FILTER_OPTIONS = ['all', 'mcp', 'builtin', 'plugin'];
const BUCKET_LABELS = ['<2K', '2–8K', '8–20K', '20K+'];
const GLOBAL_DEFAULT_LIMIT = 10;
const SESSION_DEFAULT_LIMIT = 8;
function formatCostAmount(amount, currency, preciseSmall) {
    if (amount === null || currency === null || !Number.isFinite(amount))
        return null;
    const symbol = currency === 'USD' ? '$' : '￥';
    const abs = Math.abs(amount);
    if (!preciseSmall && abs > 0 && abs < 0.005)
        return `<${symbol}0.01`;
    const digits = preciseSmall && abs > 0 && abs < 0.1 ? 3 : 2;
    return `${symbol}${abs.toFixed(digits)}`;
}
function formatOneDecimal(value) {
    if (!Number.isFinite(value) || value <= 0)
        return '0';
    const fixed = value.toFixed(1);
    return fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed;
}
function shortSessionId(sessionId) {
    return sessionId.length > 8 ? `${sessionId.slice(0, 8)}…` : sessionId;
}
function sourceLabelOf(row, t) {
    if (row.sourceKind === 'mcp') {
        return row.serverName !== undefined && row.serverName !== ''
            ? t('toolAttr.source.mcpPrefix', { server: row.serverName })
            : t('toolAttr.source.mcpUnknown');
    }
    if (row.sourceKind === 'builtin')
        return t('toolAttr.source.builtin');
    return t('toolAttr.source.plugin');
}
function sourceDotClassOf(kind) {
    if (kind === 'mcp')
        return styles['dotMcp'] ?? '';
    if (kind === 'plugin')
        return styles['dotPlugin'] ?? '';
    return styles['dotBuiltin'] ?? '';
}
function sourceBarClassOf(kind) {
    if (kind === 'mcp')
        return styles['barMcp'] ?? '';
    if (kind === 'plugin')
        return styles['barPlugin'] ?? '';
    return styles['barBuiltin'] ?? '';
}
function foldItemsBySource(items, schemaTokensBySource, sourceTopSessions, t) {
    const bySource = new Map();
    for (const item of items) {
        let acc = bySource.get(item.sourceId);
        if (acc === undefined) {
            acc = {
                sourceId: item.sourceId,
                sourceKind: item.sourceKind,
                ...(item.serverName !== undefined ? { serverName: item.serverName } : {}),
                calls: 0,
                schemaSum: 0,
                rereadTokens: 0,
                pricedCostSum: 0,
                hasPricedCost: false,
                totalOutTokens: 0,
                peakOutTokens: 0,
                retainedTurnsSum: 0,
                buckets: [0, 0, 0, 0],
                callsList: [],
                sessionMap: new Map(),
            };
            bySource.set(item.sourceId, acc);
        }
        acc.calls += item.calls;
        acc.schemaSum += item.schemaTokens ?? 0;
        acc.rereadTokens += item.rereadTokens;
        if (item.rereadCost !== null) {
            acc.pricedCostSum += item.rereadCost;
            acc.hasPricedCost = true;
        }
        if (item.peakRereadTokens !== undefined && (acc.peakRereadTokens === undefined
            || item.peakRereadTokens > acc.peakRereadTokens
            || (item.peakRereadTokens === acc.peakRereadTokens && (item.peakRereadOutTokens ?? 0) > (acc.peakRereadOutTokens ?? 0)))) {
            acc.peakRereadTokens = item.peakRereadTokens;
            if (item.peakRereadOutTokens !== undefined) {
                acc.peakRereadOutTokens = item.peakRereadOutTokens;
            }
            else {
                delete acc.peakRereadOutTokens;
            }
            if (item.peakRereadTurns !== undefined) {
                acc.peakRereadTurns = item.peakRereadTurns;
            }
            else {
                delete acc.peakRereadTurns;
            }
        }
        acc.totalOutTokens += item.totalOutTokens;
        if (item.peakOutTokens > acc.peakOutTokens)
            acc.peakOutTokens = item.peakOutTokens;
        acc.retainedTurnsSum += item.retainedTurnsSum;
        if (item.peakRetainedTurns !== undefined && (acc.peakRetainedTurns === undefined || item.peakRetainedTurns > acc.peakRetainedTurns)) {
            acc.peakRetainedTurns = item.peakRetainedTurns;
        }
        acc.buckets[0] += item.sizeBuckets[0];
        acc.buckets[1] += item.sizeBuckets[1];
        acc.buckets[2] += item.sizeBuckets[2];
        acc.buckets[3] += item.sizeBuckets[3];
        if (item.topCalls !== undefined) {
            for (const call of item.topCalls) {
                acc.callsList.push({ ...call, toolName: item.toolName });
            }
        }
        if (item.topSessions !== undefined) {
            for (const ref of item.topSessions) {
                const prev = acc.sessionMap.get(ref.sessionId);
                if (prev === undefined) {
                    acc.sessionMap.set(ref.sessionId, {
                        sessionId: ref.sessionId,
                        ...(ref.title !== undefined ? { title: ref.title } : {}),
                        calls: ref.calls,
                        rereadTokens: ref.rereadTokens,
                        ...(ref.peakRereadTokens !== undefined ? { peakRereadTokens: ref.peakRereadTokens } : {}),
                        pricedCostSum: ref.rereadCost ?? 0,
                        hasPricedCost: ref.rereadCost !== null,
                    });
                }
                else {
                    prev.calls += ref.calls;
                    prev.rereadTokens += ref.rereadTokens;
                    if (ref.peakRereadTokens !== undefined && (prev.peakRereadTokens === undefined || ref.peakRereadTokens > prev.peakRereadTokens)) {
                        prev.peakRereadTokens = ref.peakRereadTokens;
                    }
                    if (ref.rereadCost !== null) {
                        prev.pricedCostSum += ref.rereadCost;
                        prev.hasPricedCost = true;
                    }
                }
            }
        }
    }
    return [...bySource.values()].map((acc) => {
        const label = sourceLabelOf({ sourceKind: acc.sourceKind, serverName: acc.serverName }, t);
        const schemaOverride = schemaTokensBySource?.[acc.sourceId];
        const resolvedSchema = schemaOverride !== undefined && schemaOverride > 0
            ? schemaOverride
            : (acc.schemaSum > 0 ? acc.schemaSum : undefined);
        const topCalls = acc.callsList.length > 0
            ? acc.callsList
                .slice()
                .sort((a, b) => (b.rereadTokens - a.rereadTokens) || (b.outTokens - a.outTokens))
                .slice(0, 3)
            : undefined;
        const authoritativeSessions = sourceTopSessions?.[acc.sourceId];
        const topSessions = authoritativeSessions !== undefined && authoritativeSessions.length > 0
            ? authoritativeSessions
            : acc.sessionMap.size > 0
                ? [...acc.sessionMap.values()]
                    .map((s) => ({
                    sessionId: s.sessionId,
                    ...(s.title !== undefined ? { title: s.title } : {}),
                    calls: s.calls,
                    rereadTokens: s.rereadTokens,
                    ...(s.peakRereadTokens !== undefined ? { peakRereadTokens: s.peakRereadTokens } : {}),
                    rereadCost: s.hasPricedCost ? s.pricedCostSum : null,
                }))
                    .sort((a, b) => (b.rereadTokens - a.rereadTokens) || (b.calls - a.calls))
                    .slice(0, 3)
                : undefined;
        return {
            key: `src:${acc.sourceId}`,
            displayName: label,
            sourceKind: acc.sourceKind,
            sourceLabel: label,
            calls: acc.calls,
            ...(resolvedSchema !== undefined ? { schemaTokens: resolvedSchema } : {}),
            rereadTokens: acc.rereadTokens,
            rereadCost: acc.hasPricedCost ? acc.pricedCostSum : null,
            ...(acc.peakRereadTokens !== undefined ? { peakRereadTokens: acc.peakRereadTokens } : {}),
            ...(acc.peakRereadOutTokens !== undefined ? { peakRereadOutTokens: acc.peakRereadOutTokens } : {}),
            ...(acc.peakRereadTurns !== undefined ? { peakRereadTurns: acc.peakRereadTurns } : {}),
            totalOutTokens: acc.totalOutTokens,
            avgOutTokens: acc.calls > 0 ? Math.round(acc.totalOutTokens / acc.calls) : 0,
            peakOutTokens: acc.peakOutTokens,
            avgRetainedTurns: acc.calls > 0 ? acc.retainedTurnsSum / acc.calls : 0,
            ...(acc.peakRetainedTurns !== undefined ? { peakRetainedTurns: acc.peakRetainedTurns } : {}),
            sizeBuckets: [acc.buckets[0], acc.buckets[1], acc.buckets[2], acc.buckets[3]],
            ...(topCalls !== undefined ? { topCalls } : {}),
            ...(topSessions !== undefined ? { topSessions } : {}),
        };
    });
}
function sortByRereadTokens(rows) {
    return rows.slice().sort((left, right) => {
        if (right.rereadTokens !== left.rereadTokens)
            return right.rereadTokens - left.rereadTokens;
        if (right.totalOutTokens !== left.totalOutTokens)
            return right.totalOutTokens - left.totalOutTokens;
        if (right.calls !== left.calls)
            return right.calls - left.calls;
        return left.displayName < right.displayName ? -1 : left.displayName > right.displayName ? 1 : 0;
    });
}
const MIX_SEG_CLASSES = [
    styles['mixSeg0'] ?? '',
    styles['mixSeg1'] ?? '',
    styles['mixSeg2'] ?? '',
    styles['mixSeg3'] ?? '',
];
/** Uniform reference height (px) so sibling rows flip monotonically instead of alternating by per-row card height. */
const UNIFORM_POPOVER_FLIP_HEIGHT = 320;
function resolveComposerClearance(anchorEl, variant) {
    if (variant !== 'session' || typeof window === 'undefined')
        return 0;
    const overlayHost = anchorEl.closest('[data-usage-view-host], [data-conversation-composer-overlay]');
    if (overlayHost === null
        || overlayHost.getAttribute('data-dock-mode') === 'rail'
        || overlayHost.getAttribute('data-usage-view-host') === 'rail') {
        return 0;
    }
    const raw = window.getComputedStyle(overlayHost).getPropertyValue('--dsh-composer-height').trim();
    const parsed = Number.parseFloat(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 152;
}
function resolveUniformPopoverSide(anchorEl, variant) {
    if (anchorEl === null || typeof window === 'undefined')
        return 'bottom';
    const rect = anchorEl.getBoundingClientRect();
    const vh = window.innerHeight || 768;
    const bottomOcclusion = resolveComposerClearance(anchorEl, variant);
    const spaceAbove = rect.top - 18;
    const spaceBelow = vh - bottomOcclusion - rect.bottom - 18;
    if (spaceBelow >= UNIFORM_POPOVER_FLIP_HEIGHT || spaceBelow >= spaceAbove)
        return 'bottom';
    return 'top';
}
function ToolDetailPopover({ row, anchorEl, variant, currency, sessionListed, onSessionOpen, onInspectCall, onClose, t, }) {
    const popoverRef = useRef(null);
    const preferredSide = resolveUniformPopoverSide(anchorEl, variant);
    const overlay = useFloatingOverlay({
        open: true,
        anchor: anchorEl,
        panelRef: popoverRef,
        preferredSide,
        align: 'start',
        gap: 6,
        margin: 12,
        estimatedWidth: 352,
        estimatedHeight: 280,
        constrainHeight: true,
        maxHeightCap: 440,
        onOutsideScroll: 'close',
        dismissOnOutsidePointer: true,
        restoreFocusOnDismiss: true,
        onDismiss: onClose,
        layoutDeps: [row, preferredSide],
    });
    const preciseSmall = variant === 'session';
    const costText = formatCostAmount(row.rereadCost, currency, preciseSmall);
    const topCallFallback = row.topCalls?.[0];
    const peakReread = row.peakRereadTokens ?? topCallFallback?.rereadTokens;
    const peakRereadOut = row.peakRereadOutTokens ?? (row.peakRereadTokens === undefined ? topCallFallback?.outTokens : undefined);
    const peakRereadTurns = row.peakRereadTurns ?? (row.peakRereadTokens === undefined ? topCallFallback?.retainedTurns : undefined);
    const isPriorCarryOver = row.calls === 0 && row.rereadTokens > 0;
    // When a date-filtered window includes re-reads of prior-day tool results alongside fresh calls,
    // `retainedTurnsSum / calls` and `rereadTokens / totalOutTokens` mix denominators across cohorts.
    const hasMixedPriorCarryOver = !isPriorCarryOver
        && row.calls > 0
        && row.peakRetainedTurns !== undefined
        && row.peakRetainedTurns > 0
        && (row.avgRetainedTurns > row.peakRetainedTurns + 0.05
            || (row.totalOutTokens > 0 && row.rereadTokens > row.totalOutTokens * row.peakRetainedTurns * 1.05));
    const ampRatio = !hasMixedPriorCarryOver && row.totalOutTokens > 0 && row.rereadTokens > 0
        ? `×${formatOneDecimal(row.rereadTokens / row.totalOutTokens)}`
        : null;
    const singleTurns = row.peakRetainedTurns ?? row.avgRetainedTurns;
    const ampDisplay = hasMixedPriorCarryOver && row.peakRetainedTurns !== undefined
        ? t('toolAttr.modal.mixedRetentionValue', { max: String(row.peakRetainedTurns) })
        : row.calls === 1
            ? ampRatio !== null
                ? singleTurns > 0
                    ? t('toolAttr.modal.ampWithSingleTurns', { ratio: ampRatio, turns: formatOneDecimal(singleTurns) })
                    : ampRatio
                : singleTurns > 0
                    ? t('toolAttr.modal.ampSubSingle', { turns: formatOneDecimal(singleTurns) })
                    : '—'
            : ampRatio !== null
                ? row.peakRetainedTurns !== undefined && row.peakRetainedTurns > 0
                    ? t('toolAttr.modal.ampWithMaxTurns', { ratio: ampRatio, max: String(row.peakRetainedTurns) })
                    : ampRatio
                : row.peakRetainedTurns !== undefined && row.peakRetainedTurns > 0
                    ? t('toolAttr.modal.ampSubMaxOnly', { max: String(row.peakRetainedTurns) })
                    : '—';
    const peakRereadWasPruned = peakReread !== undefined
        && peakRereadOut !== undefined
        && peakRereadTurns !== undefined
        && peakRereadTurns > 0
        && peakRereadOut > 0
        && peakReread < peakRereadOut * peakRereadTurns * 0.9;
    const bucketTotal = row.sizeBuckets[0] + row.sizeBuckets[1] + row.sizeBuckets[2] + row.sizeBuckets[3];
    const canOpenSession = (sessionId) => onSessionOpen !== undefined && (sessionListed === undefined || sessionListed(sessionId));
    const popover = (_jsxs("div", { ref: popoverRef, role: "dialog", "aria-modal": "false", "aria-label": row.displayName, className: styles['detailPopover'], "data-source-kind": row.sourceKind, "data-tool-attr-dialog": true, style: {
            left: `${overlay.left}px`,
            top: `${overlay.top}px`,
            ...(overlay.maxHeight !== undefined ? { maxHeight: `${overlay.maxHeight}px` } : {}),
        }, children: [_jsxs("div", { className: styles['popoverHead'], children: [_jsxs("div", { className: styles['dialogTitleWrap'], children: [_jsx("span", { className: `${styles['sourceDot']} ${sourceDotClassOf(row.sourceKind)}`, "aria-hidden": "true" }), _jsx("span", { className: styles['popoverTitle'], title: row.displayName, children: row.displayName }), row.sourceLabel !== row.displayName && (_jsx("span", { className: styles['dialogSourceTag'], children: row.sourceLabel }))] }), _jsx("button", { type: "button", className: shared['dialogClose'], "aria-label": t('toolAttr.modal.close'), onClick: overlay.dismissWithFocus, children: "\u2715" })] }), _jsxs("div", { className: styles['detailBody'], children: [_jsxs("div", { className: styles['heroStrip'], children: [_jsxs("div", { className: styles['heroCol'], "data-tool-metric": "reread-total", children: [_jsx("span", { className: styles['metricLabel'], children: t('toolAttr.modal.rereadTotal') }), _jsxs("div", { className: styles['metricValRow'], children: [_jsxs("strong", { className: styles['metricVal'], children: [formatTokens(row.rereadTokens), " tok"] }), costText !== null && _jsx("span", { className: styles['metricSub'], children: costText })] })] }), _jsxs("div", { className: `${styles['heroCol']} ${styles['heroColPeak']}`, "data-tool-metric": "peak-reread", children: [_jsx("span", { className: styles['metricLabel'], children: t('toolAttr.modal.peakReread') }), _jsx("strong", { className: peakReread !== undefined ? `${styles['metricVal']} ${styles['metricValPeak']}` : styles['metricVal'], children: peakReread !== undefined ? `${formatTokens(peakReread)} tok` : '—' }), peakReread !== undefined && peakRereadOut !== undefined && peakRereadTurns !== undefined && peakRereadTurns > 0 && (_jsx("span", { className: styles['metricSub'], children: t(peakRereadWasPruned ? 'toolAttr.modal.peakRereadSubPruned' : 'toolAttr.modal.peakRereadSub', {
                                            out: formatTokens(peakRereadOut),
                                            turns: String(peakRereadTurns),
                                        }) }))] })] }), _jsxs("dl", { className: styles['kvList'], children: [isPriorCarryOver
                                ? (_jsxs(_Fragment, { children: [_jsxs("div", { className: styles['kvRow'], "data-tool-metric": "prior-source", children: [_jsx("dt", { className: styles['kvLabel'], children: t('toolAttr.modal.priorSourceLabel') }), _jsx("dd", { className: `${styles['kvValue']} ${styles['kvMuted']}`, children: t('toolAttr.modal.priorSourceValue') })] }), row.peakRetainedTurns !== undefined && row.peakRetainedTurns > 0 && (_jsxs("div", { className: styles['kvRow'], "data-tool-metric": "amp", children: [_jsx("dt", { className: styles['kvLabel'], children: t('toolAttr.modal.priorRetentionLabel') }), _jsx("dd", { className: styles['kvValue'], children: t('toolAttr.modal.priorRetentionValue', { max: String(row.peakRetainedTurns) }) })] }))] }))
                                : (_jsxs(_Fragment, { children: [_jsxs("div", { className: styles['kvRow'], "data-tool-metric": "output-total", children: [_jsx("dt", { className: styles['kvLabel'], children: t('toolAttr.modal.outputTotal') }), _jsx("dd", { className: styles['kvValue'], children: row.calls === 1
                                                        ? t('toolAttr.modal.outputSummarySingle', { total: formatTokens(row.totalOutTokens) })
                                                        : t('toolAttr.modal.outputSummary', {
                                                            total: formatTokens(row.totalOutTokens),
                                                            calls: row.calls.toLocaleString(),
                                                            avg: formatTokens(row.avgOutTokens),
                                                            peak: formatTokens(row.peakOutTokens),
                                                        }) })] }), _jsxs("div", { className: styles['kvRow'], "data-tool-metric": "amp", children: [_jsx("dt", { className: styles['kvLabel'], children: t(hasMixedPriorCarryOver ? 'toolAttr.modal.priorRetentionLabel' : 'toolAttr.modal.amp') }), _jsx("dd", { className: styles['kvValue'], children: ampDisplay })] })] })), row.schemaTokens !== undefined && row.schemaTokens > 0 && (_jsxs("div", { className: styles['kvRow'], "data-tool-metric": "schema", children: [_jsx("dt", { className: styles['kvLabel'], children: t('toolAttr.modal.schema') }), _jsxs("dd", { className: `${styles['kvValue']} ${styles['kvMuted']}`, children: ["~", formatTokens(row.schemaTokens), " tok"] })] }))] }), bucketTotal > 0 && (_jsxs("div", { className: styles['detailSection'], "data-tool-attr-buckets": true, children: [_jsx("span", { className: styles['detailSectionTitle'], children: t('toolAttr.modal.bucketsTitle') }), _jsx("div", { className: styles['mixBar'], "aria-hidden": "true", children: row.sizeBuckets.map((count, idx) => {
                                    if (count <= 0)
                                        return null;
                                    const pct = (count / bucketTotal) * 100;
                                    return (_jsx("div", { className: `${styles['mixSeg']} ${MIX_SEG_CLASSES[idx]}`, style: { width: `${pct.toFixed(2)}%` } }, idx));
                                }) }), _jsx("div", { className: styles['mixLegend'], children: row.sizeBuckets.map((count, idx) => (_jsxs("span", { className: count > 0 ? styles['mixItem'] : `${styles['mixItem']} ${styles['mixItemZero']}`, "data-size-bucket": String(idx), children: [_jsx("span", { children: BUCKET_LABELS[idx] }), _jsx("span", { className: idx === 3 && count > 0 ? `${styles['mixItemCount']} ${styles['mixItemSpike']}` : styles['mixItemCount'], children: t('toolAttr.modal.bucketCount', { count: String(count) }) })] }, idx))) })] })), variant === 'global' && row.topSessions !== undefined && row.topSessions.length > 0 && (_jsxs("div", { className: styles['detailSection'], "data-tool-attr-top-sessions": true, children: [_jsx("span", { className: styles['detailSectionTitle'], children: t('toolAttr.modal.topSessions', { count: String(row.topSessions.length) }) }), _jsx("div", { className: styles['refList'], children: row.topSessions.map((ref) => {
                                    const displayTitle = ref.title !== undefined && ref.title !== ''
                                        ? ref.title
                                        : shortSessionId(ref.sessionId);
                                    const openable = canOpenSession(ref.sessionId);
                                    const hasPeak = ref.peakRereadTokens !== undefined && ref.peakRereadTokens > 0;
                                    const metaText = ref.calls === 0
                                        ? (hasPeak
                                            ? t('toolAttr.modal.sessionMetaPriorPeak', { peak: formatTokens(ref.peakRereadTokens) })
                                            : t('toolAttr.modal.sessionMetaPrior'))
                                        : (hasPeak
                                            ? t('toolAttr.modal.sessionMetaPeak', { calls: String(ref.calls), peak: formatTokens(ref.peakRereadTokens) })
                                            : t('toolAttr.modal.sessionMeta', { calls: String(ref.calls) }));
                                    return (_jsxs("div", { className: styles['refRow'], "data-tool-attr-session": ref.sessionId, children: [_jsxs("div", { className: styles['refMain'], children: [_jsx("span", { className: styles['refTitle'], title: displayTitle, children: displayTitle }), _jsx("span", { className: styles['refMeta'], children: metaText })] }), _jsxs("div", { className: styles['refRight'], children: [_jsxs("span", { className: styles['refVal'], children: [formatTokens(ref.rereadTokens), " tok"] }), openable && (_jsx("button", { type: "button", className: styles['refActionBtn'], onClick: () => {
                                                            onClose();
                                                            onSessionOpen?.(ref.sessionId);
                                                        }, children: t('toolAttr.modal.openSession') }))] })] }, ref.sessionId));
                                }) })] })), variant === 'session' && row.topCalls !== undefined && row.topCalls.length > 0 && (_jsxs("div", { className: styles['detailSection'], "data-tool-attr-top-calls": true, children: [_jsx("span", { className: styles['detailSectionTitle'], children: t('toolAttr.modal.topCalls', { count: String(row.topCalls.length) }) }), _jsx("div", { className: styles['refList'], children: row.topCalls.map((call, cIdx) => {
                                    const inspectable = onInspectCall !== undefined && call.callId !== undefined && call.callId !== '';
                                    return (_jsxs("div", { className: styles['refRow'], "data-tool-attr-call": call.callId ?? String(call.turnNumber), children: [_jsxs("div", { className: styles['refMain'], children: [_jsx("span", { className: styles['refTitle'], children: call.toolName !== undefined && call.toolName !== row.displayName
                                                            ? t('toolAttr.modal.turnLabelWithTool', { turn: String(call.turnNumber), tool: call.toolName })
                                                            : t('toolAttr.modal.turnLabel', { turn: String(call.turnNumber) }) }), _jsx("span", { className: styles['refMeta'], children: t('toolAttr.modal.callMeta', {
                                                            out: formatTokens(call.outTokens),
                                                            turns: String(call.retainedTurns),
                                                        }) })] }), _jsxs("div", { className: styles['refRight'], children: [_jsxs("span", { className: styles['refVal'], children: [formatTokens(call.rereadTokens), " tok"] }), inspectable && (_jsx("button", { type: "button", className: styles['refActionBtn'], onClick: () => {
                                                            onClose();
                                                            onInspectCall(call.callId, call.seq);
                                                        }, children: t('toolAttr.modal.inspectCall') }))] })] }, `${call.callId ?? String(call.seq ?? cIdx)}-${String(cIdx)}`));
                                }) })] }))] })] }));
    return overlay.portalTarget !== null ? createPortal(popover, overlay.portalTarget) : popover;
}
/**
 * Compact Tool / MCP context re-read token ranking list with on-demand modal analysis.
 */
export function ToolAttributionPanel(props) {
    const { variant, items, rereadTokens, currency = null, schemaTokensBySource, sourceTopSessions, resetKey, sessionListed, onSessionOpen, onInspectCall, t, } = props;
    const [groupBy, setGroupBy] = useState('tool');
    const [sourceFilter, setSourceFilter] = useState('all');
    const [expanded, setExpanded] = useState(false);
    const [activeDetail, setActiveDetail] = useState(null);
    useEffect(() => {
        setSourceFilter('all');
        setExpanded(false);
        setActiveDetail(null);
    }, [resetKey]);
    const toolRows = useMemo(() => items.map((item) => ({
        key: `tool:${item.toolName}`,
        displayName: item.toolName,
        sourceKind: item.sourceKind,
        sourceLabel: sourceLabelOf({ sourceKind: item.sourceKind, serverName: item.serverName }, t),
        calls: item.calls,
        ...(item.schemaTokens !== undefined ? { schemaTokens: item.schemaTokens } : {}),
        rereadTokens: item.rereadTokens,
        rereadCost: item.rereadCost,
        ...(item.peakRereadTokens !== undefined ? { peakRereadTokens: item.peakRereadTokens } : {}),
        ...(item.peakRereadOutTokens !== undefined ? { peakRereadOutTokens: item.peakRereadOutTokens } : {}),
        ...(item.peakRereadTurns !== undefined ? { peakRereadTurns: item.peakRereadTurns } : {}),
        totalOutTokens: item.totalOutTokens,
        avgOutTokens: item.avgOutTokens,
        peakOutTokens: item.peakOutTokens,
        avgRetainedTurns: item.avgRetainedTurns,
        ...(item.peakRetainedTurns !== undefined ? { peakRetainedTurns: item.peakRetainedTurns } : {}),
        sizeBuckets: item.sizeBuckets,
        ...(item.topCalls !== undefined ? { topCalls: item.topCalls } : {}),
        ...(item.topSessions !== undefined ? { topSessions: item.topSessions } : {}),
    })), [items, t]);
    const sourceRows = useMemo(() => (foldItemsBySource(items, schemaTokensBySource, sourceTopSessions, t)), [items, schemaTokensBySource, sourceTopSessions, t]);
    const activeCollection = groupBy === 'tool' ? toolRows : sourceRows;
    const availableKinds = useMemo(() => {
        const kinds = new Set();
        for (const row of activeCollection)
            kinds.add(row.sourceKind);
        return kinds;
    }, [activeCollection]);
    const effectiveSourceFilter = sourceFilter !== 'all' && !availableKinds.has(sourceFilter) ? 'all' : sourceFilter;
    useEffect(() => {
        if (sourceFilter !== 'all' && !availableKinds.has(sourceFilter)) {
            setSourceFilter('all');
            setExpanded(false);
        }
    }, [availableKinds, sourceFilter]);
    const visibleRows = useMemo(() => {
        const filtered = effectiveSourceFilter === 'all'
            ? activeCollection
            : activeCollection.filter(row => row.sourceKind === effectiveSourceFilter);
        return sortByRereadTokens(filtered);
    }, [activeCollection, effectiveSourceFilter]);
    const activeRow = useMemo(() => (activeDetail !== null ? activeCollection.find(r => r.key === activeDetail.key) ?? null : null), [activeCollection, activeDetail]);
    const defaultLimit = variant === 'session' ? SESSION_DEFAULT_LIMIT : GLOBAL_DEFAULT_LIMIT;
    const renderedRows = expanded ? visibleRows : visibleRows.slice(0, defaultLimit);
    const hasMore = visibleRows.length > defaultLimit;
    const totalDisplayedTokens = useMemo(() => visibleRows.reduce((sum, row) => sum + row.rereadTokens, 0), [visibleRows]);
    const headerTotalTokens = effectiveSourceFilter === 'all' ? rereadTokens : totalDisplayedTokens;
    const shareDenominator = totalDisplayedTokens > 0 ? totalDisplayedTokens : rereadTokens;
    const maxRereadTokens = visibleRows[0]?.rereadTokens ?? 1;
    const rootClass = variant === 'session' ? styles['sessionEmbed'] : styles['panel'];
    return (_jsxs("div", { className: rootClass, "data-tool-attribution-panel": variant, children: [_jsxs("div", { className: styles['head'], children: [_jsxs("div", { className: styles['titleGroup'], children: [_jsx("span", { className: styles['title'], children: t('toolAttr.title') }), _jsx(HoverHint, { label: t('toolAttr.helpTip'), side: "top", align: "start", maxWidth: 380, children: _jsx("span", { className: styles['helpBadge'], tabIndex: 0, role: "note", "aria-label": t('toolAttr.helpLabel'), "data-tool-attr-help": true, children: "?" }) }), items.length > 0 && (_jsxs("span", { className: styles['totalBadge'], "data-tool-attr-total": true, children: [formatTokens(headerTotalTokens), " tok"] }))] }), items.length > 0 && (_jsxs("div", { className: styles['segmented'], role: "group", "aria-label": t('toolAttr.title'), children: [_jsx("button", { type: "button", className: groupBy === 'tool' ? `${styles['segBtn']} ${styles['segBtnActive']}` : styles['segBtn'], "aria-pressed": groupBy === 'tool', "data-tool-attr-group": "tool", onClick: () => {
                                    setGroupBy('tool');
                                    setActiveDetail(null);
                                }, children: t('toolAttr.group.tool') }), _jsx("button", { type: "button", className: groupBy === 'source' ? `${styles['segBtn']} ${styles['segBtnActive']}` : styles['segBtn'], "aria-pressed": groupBy === 'source', "data-tool-attr-group": "source", onClick: () => {
                                    setGroupBy('source');
                                    setActiveDetail(null);
                                }, children: t('toolAttr.group.source') })] }))] }), items.length === 0
                ? (_jsx("div", { className: styles['empty'], children: t('toolAttr.empty.noTools') }))
                : (_jsxs(_Fragment, { children: [availableKinds.size > 1 && (_jsx("div", { className: styles['filterGroup'], role: "group", "aria-label": t('toolAttr.filter.all'), children: FILTER_OPTIONS.map((filterKey) => {
                                if (filterKey !== 'all' && !availableKinds.has(filterKey))
                                    return null;
                                return (_jsx("button", { type: "button", className: effectiveSourceFilter === filterKey ? `${styles['chipBtn']} ${styles['chipBtnActive']}` : styles['chipBtn'], "aria-pressed": effectiveSourceFilter === filterKey, "data-tool-attr-filter": filterKey, onClick: () => {
                                        setSourceFilter(filterKey);
                                        setExpanded(false);
                                    }, children: t(`toolAttr.filter.${filterKey}`) }, filterKey));
                            }) })), visibleRows.length === 0
                            ? (_jsx("div", { className: styles['empty'], children: t('toolAttr.empty.noMatch') }))
                            : (_jsxs(_Fragment, { children: [_jsx("div", { className: styles['rankList'], role: "list", "aria-label": t('toolAttr.title'), children: renderedRows.map((row, index) => {
                                            const rank = index + 1;
                                            const barPct = maxRereadTokens > 0 && row.rereadTokens > 0
                                                ? Math.max(3, Math.min(100, Math.round((row.rereadTokens / maxRereadTokens) * 100)))
                                                : 0;
                                            const sharePct = shareDenominator > 0
                                                ? Math.round((row.rereadTokens / shareDenominator) * 100)
                                                : 0;
                                            const isActive = activeDetail?.key === row.key;
                                            return (_jsxs("button", { type: "button", role: "listitem", className: isActive ? `${styles['rowBtn']} ${styles['rowBtnActive']}` : styles['rowBtn'], "aria-haspopup": "dialog", "aria-expanded": isActive, "data-tool-attr-row": row.key, onClick: (event) => {
                                                    const target = event.currentTarget;
                                                    setActiveDetail(curr => (curr?.key === row.key ? null : { key: row.key, anchor: target }));
                                                }, children: [_jsxs("div", { className: styles['rowLine'], children: [_jsxs("div", { className: styles['rowLeft'], children: [_jsx("span", { className: styles['rankNum'], children: rank }), _jsx("span", { className: `${styles['sourceDot']} ${sourceDotClassOf(row.sourceKind)}`, "aria-hidden": "true" }), _jsx("span", { className: styles['rowName'], title: groupBy === 'tool' ? `${row.displayName} (${row.sourceLabel})` : row.displayName, children: row.displayName })] }), _jsxs("div", { className: styles['rowRight'], children: [_jsxs("span", { className: styles['tokenVal'], children: [formatTokens(row.rereadTokens), " tok"] }), _jsxs("span", { className: styles['shareVal'], children: [sharePct, "%"] })] })] }), _jsx("div", { className: styles['barTrack'], "aria-hidden": "true", children: _jsx("div", { className: `${styles['barFill']} ${sourceBarClassOf(row.sourceKind)}`, style: { width: `${String(barPct)}%` } }) })] }, row.key));
                                        }) }), hasMore && (_jsx("button", { type: "button", className: styles['moreBtn'], "data-tool-attr-toggle-more": true, onClick: () => setExpanded(prev => !prev), children: expanded
                                            ? t('toolAttr.showLess')
                                            : t('toolAttr.showAll', { count: String(visibleRows.length) }) }))] }))] })), activeRow !== null && (_jsx(ToolDetailPopover, { row: activeRow, anchorEl: activeDetail?.anchor ?? null, variant: variant, currency: currency, sessionListed: sessionListed, onSessionOpen: onSessionOpen, onInspectCall: onInspectCall, onClose: () => setActiveDetail(null), t: t }))] }));
}
//# sourceMappingURL=ToolAttributionPanel.js.map