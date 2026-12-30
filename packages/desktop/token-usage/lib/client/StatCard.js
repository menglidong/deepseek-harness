import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Shared "stat card" primitive: label on top, value underneath. Used by the
 * settings section (primary cards + four token-bucket cards) and the Usage
 * view tab (six cards: requests-with-failure-pill / cost / total tokens /
 * hit rate / TTFT / token speed). Centralising the markup + styling means
 * the two surfaces read as one family without each one carrying its own
 * copy of the label-on-top / value-below rule.
 *
 * {@link FailurePill} is the compact failed-count chip the requests card
 * uses; {@link OverheadPill} is its neutral sibling for the recorded
 * auxiliary-request count, wired to jump to the runtime-overhead section.
 * Per-model tables use {@link RequestsCell} (`A/B`, B in the error
 * color) instead — a pill is too much chrome for a numeric column.
 *
 * @module token-usage/client/StatCard
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { failuresTooltip, formatCost, formatTokens, overheadTooltip } from "./format.js";
import { HoverHint } from "./HoverHint.js";
import { useFloatingOverlay } from "./use-floating-overlay.js";
import styles from './StatCard.module.css';
import surface from './surface.module.css';
/** Shared 12px linear icons for headline KPI cards across both the session
 * view and the cross-session overview board (inline SVG, theme-inherited). */
const KPI_ICON_PROPS = {
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: '1.5',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
};
export const KPI_ICONS = {
    requests: _jsx("svg", { ...KPI_ICON_PROPS, children: _jsx("path", { d: "M2 8h2.5l1.8-4.2 3.2 8.4L11.5 8H14" }) }),
    cost: _jsxs("svg", { ...KPI_ICON_PROPS, children: [_jsx("circle", { cx: "8", cy: "8", r: "5.5" }), _jsx("path", { d: "M8 5v6M6.2 6.8h3.1a1.2 1.2 0 0 1 0 2.4H6.5" })] }),
    tokens: _jsxs("svg", { ...KPI_ICON_PROPS, children: [_jsx("path", { d: "M8 2.5 13.5 5.5 8 8.5 2.5 5.5 8 2.5Z" }), _jsx("path", { d: "M2.5 8.5 8 11.5l5.5-3" }), _jsx("path", { d: "M2.5 11.2 8 14.2l5.5-3" })] }),
    hit: _jsx("svg", { ...KPI_ICON_PROPS, children: _jsx("path", { d: "M9 1.8 3.5 9h4.2L7 14.2 12.5 7H8.3L9 1.8Z" }) }),
    ttft: _jsxs("svg", { ...KPI_ICON_PROPS, children: [_jsx("circle", { cx: "8", cy: "9", r: "5" }), _jsx("path", { d: "M8 6.5V9l1.8 1.2M6.2 2h3.6" })] }),
    speed: _jsxs("svg", { ...KPI_ICON_PROPS, children: [_jsx("path", { d: "M3 11.5a5.5 5.5 0 1 1 10 0" }), _jsx("path", { d: "m8 9.5 2.6-2.8" }), _jsx("circle", { cx: "8", cy: "10", r: "1", fill: "currentColor", stroke: "none" })] }),
};
/** Quiet 5px semantic dots for the four token-bucket cards on the overview board. */
export const BUCKET_DOTS = {
    input: _jsx("span", { className: `${styles['bucketDot']} ${styles['bucketDotInput']}` }),
    output: _jsx("span", { className: `${styles['bucketDot']} ${styles['bucketDotOutput']}` }),
    cacheRead: _jsx("span", { className: `${styles['bucketDot']} ${styles['bucketDotCacheRead']}` }),
    cacheWrite: _jsx("span", { className: `${styles['bucketDot']} ${styles['bucketDotCacheWrite']}` }),
};
/**
 * Render one stat card. The value uses the standard label-primary color.
 * The label clamps to one line and ellipsizes if the column is squeezed.
 */
export function StatCard({ label, value, size, labelExtra, icon, accent, subline, sublineTooltip, valueMuted }) {
    const sizeClass = size === 'lg' ? styles['cardLg']
        : size === 'sm' ? styles['cardSm'] : undefined;
    const accentClass = accent === 'cost' ? styles['cardAccentCost']
        : accent === 'hit' ? styles['cardAccentHit'] : undefined;
    const card = [surface['surface'], styles['card'], sizeClass, accentClass].filter(Boolean).join(' ');
    const valueClass = valueMuted === true ? `${styles['cardValue']} ${styles['cardValueMuted']}` : styles['cardValue'];
    const labelNode = (_jsxs("span", { className: styles['cardLabel'], children: [icon !== undefined && _jsx("span", { className: styles['cardLabelIcon'], "data-kpi-label-icon": "true", "aria-hidden": "true", children: icon }), label] }));
    const sublineNode = subline === undefined
        ? null
        : sublineTooltip !== undefined && sublineTooltip !== ''
            ? (_jsx(HoverHint, { label: sublineTooltip, side: "bottom", tone: "neutral", children: _jsx("span", { className: `${styles['cardSubline']} ${styles['cardSublineHint']}`, children: subline }) }))
            : _jsx("span", { className: styles['cardSubline'], children: subline });
    return (_jsxs("div", { className: card, children: [labelExtra === undefined
                ? labelNode
                : (_jsxs("span", { className: styles['cardLabelRow'], children: [labelNode, labelExtra] })), _jsx("span", { className: valueClass, children: value }), sublineNode] }));
}
export function FailureHint({ label, children, className, accessibleName, side = 'bottom', tone = 'error' }) {
    const anchor = useRef(null);
    const bubble = useRef(null);
    const hovered = useRef(false);
    const focused = useRef(false);
    const id = useId();
    const [open, setOpen] = useState(false);
    const visible = open && label !== '';
    const dismiss = useCallback(() => {
        hovered.current = false;
        setOpen(false);
    }, []);
    const overlay = useFloatingOverlay({
        open: visible,
        anchor,
        panelRef: bubble,
        preferredSide: side,
        align: 'center',
        gap: 8,
        margin: 12,
        estimatedWidth: 260,
        estimatedHeight: 40,
        onOutsideScroll: 'close',
        onResize: 'close',
        onDismiss: dismiss,
        layoutDeps: [label],
    });
    return (_jsxs("span", { ref: anchor, className: [className, label && styles['failureAnchor']].filter(Boolean).join(' '), tabIndex: label ? 0 : undefined, "aria-label": accessibleName, "aria-describedby": visible ? id : undefined, onMouseEnter: () => {
            hovered.current = true;
            setOpen(true);
        }, onMouseLeave: () => {
            hovered.current = false;
            if (!focused.current)
                setOpen(false);
        }, onFocus: () => {
            focused.current = true;
            setOpen(true);
        }, onBlur: () => {
            focused.current = false;
            if (!hovered.current)
                setOpen(false);
        }, children: [children, visible && overlay.portalTarget !== null && createPortal(_jsx("div", { ref: bubble, id: id, role: "tooltip", "data-side": overlay.side, className: styles['failurePopover'], "data-tone": tone, style: { left: `${overlay.left}px`, top: `${overlay.top}px` }, children: label }), overlay.portalTarget)] }));
}
/**
 * Compact "失败 n" chip for the requests **card** only. Hovering or focusing
 * it lists `限流 ×count` per class. Zero failures render nothing. Per-model
 * tables do not use this — they print `A/B` via {@link RequestsCell}.
 */
export function FailurePill({ failures, failuresByCode, t, bare = false, }) {
    if (failures === 0)
        return null;
    return (_jsx("span", { className: styles['pillWrap'], children: _jsx(FailureHint, { label: failuresTooltip(failuresByCode, t), className: bare ? styles['failBare'] : styles['pill'], accessibleName: t('stat.failuresPill', { count: failures.toLocaleString() }), children: t('stat.failuresPill', { count: failures.toLocaleString() }) }) }));
}
/**
 * The requests tile both dashboards share: hero figure is the successful
 * count; a compact pill to its right carries the failure count, and — when
 * auxiliary requests were recorded — a neutral pill carries the runtime-
 * overhead count (hover for the per-kind split, click to jump there).
 */
export function RequestsStatCard({ requests, failures, failuresByCode, t, overheadRequests, overheadByKind, onOverheadActivate, size, labelExtra, failureBare = false, icon, subline, sublineTooltip, }) {
    return (_jsx(StatCard, { label: t('stat.requests'), size: size, labelExtra: labelExtra, icon: icon, subline: subline, sublineTooltip: sublineTooltip, value: (_jsxs(_Fragment, { children: [_jsx("span", { className: styles['cardValueMain'], children: requests.toLocaleString() }), _jsx(FailurePill, { failures: failures, failuresByCode: failuresByCode, t: t, ...(failureBare ? { bare: true } : {}) }), _jsx(OverheadPill, { requests: overheadRequests, byKind: overheadByKind, onActivate: onOverheadActivate, t: t })] })) }));
}
/**
 * Compact "开销 n" chip beside the hero request count. Mirrors
 * {@link FailurePill} in neutral ink and is a real button — the dashboards
 * wire it to scroll-to (page) or switch-to (panel) the runtime-overhead
 * section. Zero recorded overhead renders nothing.
 */
export function OverheadPill({ requests, byKind, onActivate, t, }) {
    if (requests === undefined || requests === 0)
        return null;
    return (_jsx("span", { className: styles['pillWrap'], children: _jsx(HoverHint, { label: overheadTooltip(byKind, t), side: "bottom", tone: "neutral", children: _jsx("button", { type: "button", className: styles['pillNeutral'], onClick: onActivate, children: t('stat.overheadPill', { count: requests.toLocaleString() }) }) }) }));
}
const PEAK_POPOVER_WIDTH = 276;
const PEAK_POPOVER_MARGIN = 12;
const PEAK_POPOVER_GAP = 8;
/**
 * Compact amber "峰 74%" pill parked on the cost card's label row (same height
 * budget as the compact lead card's overhead pill so sibling cards never grow).
 * Hovering, focusing, or clicking opens a rich body-portaled card with the
 * two-tone peak/off-peak split bar, cost breakdown, call volume, and estimated
 * off-peak saving — avoiding a redundant full-width strip beneath the KPI row.
 */
export function PeakCostPill({ breakdown, totalCost, view, t }) {
    if (breakdown === undefined || breakdown.peakCost <= 0 || totalCost <= 0)
        return null;
    return _jsx(PeakCostPillInner, { breakdown: breakdown, totalCost: totalCost, view: view, t: t });
}
function PeakCostPillInner({ breakdown, totalCost, view, t, }) {
    const popoverId = useId();
    const anchorRef = useRef(null);
    const popoverRef = useRef(null);
    const closeTimerRef = useRef(null);
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);
    const [pinned, setPinned] = useState(false);
    const open = hovered || focused || pinned;
    const cancelClose = useCallback(() => {
        if (closeTimerRef.current !== null) {
            clearTimeout(closeTimerRef.current);
            closeTimerRef.current = null;
        }
    }, []);
    const scheduleClose = useCallback(() => {
        cancelClose();
        closeTimerRef.current = setTimeout(() => {
            closeTimerRef.current = null;
            setHovered(false);
        }, 140);
    }, [cancelClose]);
    useEffect(() => cancelClose, [cancelClose]);
    const dismiss = useCallback(() => {
        cancelClose();
        setHovered(false);
        setFocused(false);
        setPinned(false);
    }, [cancelClose]);
    const overlay = useFloatingOverlay({
        open,
        anchor: anchorRef,
        panelRef: popoverRef,
        preferredSide: 'bottom',
        align: 'center',
        gap: PEAK_POPOVER_GAP,
        margin: PEAK_POPOVER_MARGIN,
        estimatedWidth: PEAK_POPOVER_WIDTH,
        estimatedHeight: 196,
        constrainHeight: true,
        onOutsideScroll: pinned || focused ? 'reposition' : 'close',
        dismissOnOutsidePointer: pinned,
        onDismiss: dismiss,
        layoutDeps: [breakdown, totalCost],
    });
    const ratio = Math.min(1, Math.max(0, breakdown.peakCost / totalCost));
    const pct = Math.round(ratio * 100);
    const pillLabel = pct < 1 ? t('peak.pillLt1') : t('peak.pill', { pct: String(pct) });
    const peakPctText = pct < 1 ? '<1%' : `${String(pct)}%`;
    const offPctText = pct < 1 ? '>99%' : `${String(Math.max(0, 100 - pct))}%`;
    const showOffPeakSeg = ratio < 0.995;
    const peakSegWidth = `${Math.max(4, Math.min(100, ratio * 100)).toFixed(1)}%`;
    const popover = open
        ? (_jsxs("div", { ref: popoverRef, id: popoverId, role: "tooltip", "data-placement": overlay.side, className: styles['peakPopover'], style: {
                left: `${overlay.left}px`,
                top: `${overlay.top}px`,
                ...(overlay.maxHeight !== undefined ? { maxHeight: `${overlay.maxHeight}px` } : {}),
            }, onMouseEnter: () => {
                cancelClose();
                setHovered(true);
            }, onMouseLeave: scheduleClose, children: [_jsxs("div", { className: styles['peakPopHead'], children: [_jsx("span", { className: styles['peakPopTitle'], children: t('peak.popover.title') }), _jsx("span", { className: styles['peakPopTotal'], children: formatCost(totalCost, view) })] }), _jsxs("div", { className: styles['peakPopTrack'], "aria-hidden": "true", children: [_jsx("span", { className: styles['peakPopSegPeak'], style: { width: showOffPeakSeg ? peakSegWidth : '100%' } }), showOffPeakSeg ? _jsx("span", { className: styles['peakPopSegOffPeak'] }) : null] }), _jsxs("div", { className: styles['peakPopRows'], children: [_jsxs("div", { className: styles['peakPopRowGroup'], children: [_jsxs("div", { className: styles['peakPopRow'], children: [_jsxs("span", { className: styles['peakPopLabel'], children: [_jsx("span", { className: `${styles['peakDot']} ${styles['peakDotPeak']}`, "aria-hidden": "true" }), _jsx("span", { className: styles['peakPopName'], children: t('peak.popover.peak') }), _jsx("span", { className: styles['peakPopPctPeak'], children: peakPctText })] }), _jsx("span", { className: styles['peakPopCost'], children: formatCost(breakdown.peakCost, view) })] }), _jsx("div", { className: styles['peakPopMeta'], children: t('peak.popover.peakMeta', {
                                        requests: breakdown.peakRequests.toLocaleString(),
                                        tokens: formatTokens(breakdown.peakTokens),
                                    }) })] }), _jsxs("div", { className: styles['peakPopRow'], children: [_jsxs("span", { className: styles['peakPopLabel'], children: [_jsx("span", { className: `${styles['peakDot']} ${styles['peakDotOffPeak']}`, "aria-hidden": "true" }), _jsx("span", { className: styles['peakPopNameMuted'], children: t('peak.popover.offPeak') }), _jsx("span", { className: styles['peakPopPctMuted'], children: offPctText })] }), _jsx("span", { className: styles['peakPopCostMuted'], children: formatCost(breakdown.offPeakCost, view) })] })] }), breakdown.offPeakSaving > 0
                    ? (_jsxs("div", { className: styles['peakPopSaving'], children: [_jsxs("span", { className: styles['peakPopSavingLabel'], children: [_jsxs("svg", { className: styles['peakPopSavingIcon'], viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "1.6", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: [_jsx("path", { d: "M2.5 5.2 6.8 9.5 9.2 7.1 13.5 11.4" }), _jsx("path", { d: "M10.2 11.4h3.3V8.1" })] }), t('peak.popover.saving')] }), _jsx("span", { className: styles['peakPopSavingAmount'], children: formatCost(breakdown.offPeakSaving, view) })] }))
                    : null, _jsx("div", { className: styles['peakPopFoot'], children: t('pricing.tzNote') })] }))
        : null;
    return (_jsxs("span", { className: styles['pillWrap'], children: [_jsx("button", { ref: anchorRef, type: "button", className: styles['pillPeak'], "aria-expanded": open, "aria-describedby": open ? popoverId : undefined, onMouseEnter: () => {
                    cancelClose();
                    setHovered(true);
                }, onMouseLeave: scheduleClose, onFocus: () => {
                    cancelClose();
                    setFocused(true);
                }, onBlur: () => {
                    setFocused(false);
                }, onClick: () => {
                    cancelClose();
                    setPinned(prev => {
                        if (prev) {
                            setHovered(false);
                            setFocused(false);
                        }
                        return !prev;
                    });
                }, children: pillLabel }), popover !== null && (overlay.portalTarget !== null ? createPortal(popover, overlay.portalTarget) : popover)] }));
}
/** One table cell: the successful count, and when failures > 0 the
 * failure count after a slash, in the error color and hoverable for the
 * per-code breakdown.
 *
 * The column is ONE plain column: the figures are plain inline text, so
 * the head above them inherits the same alignment and the two share one
 * edge — no tracks, no grid, no placeholder. Zero failures print only
 * the successful count (no slash, no `0`). */
export function RequestsCell({ requests, failures, failuresByCode, t, }) {
    const ok = requests.toLocaleString();
    if (failures === 0) {
        return _jsx("span", { children: ok });
    }
    const fail = failures.toLocaleString();
    return (_jsxs("span", { children: [_jsx("span", { children: ok }), _jsx("span", { className: styles['splitSep'], "aria-hidden": true, children: "/" }), _jsx("span", { className: styles['failWrap'], children: _jsx(FailureHint, { label: failuresTooltip(failuresByCode, t), className: styles['splitFail'], accessibleName: t('stat.failuresPill', { count: fail }), children: fail }) })] }));
}
//# sourceMappingURL=StatCard.js.map