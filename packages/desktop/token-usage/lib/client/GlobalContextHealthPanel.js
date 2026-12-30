import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Global context health summary panel (Step 2A): renders cross-session health
 * distribution, currency-separated extra overhead breakdown, structural
 * averages, and a triage list of heavy / action-advised sessions. Shared by
 * the main page's full-width 6th card and Settings → Context tab.
 *
 * Strictly read-only — never mutates compaction config, never mixes currencies,
 * and never triggers automatic full scans on load.
 *
 * @module token-usage/client/GlobalContextHealthPanel
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useFloatingOverlay } from "./use-floating-overlay.js";
import { formatTimeOfDay, formatTokens } from "./format.js";
import { HoverHint } from "./HoverHint.js";
import { formatCompactBytes } from "./ImageCompressedViews.js";
import { belongedCwdOf, dirTailOf } from "./project-rows.js";
import { ToolAttributionPanel } from "./ToolAttributionPanel.js";
import shared from './PricingDialog.module.css';
import surface from './surface.module.css';
import styles from './GlobalContextHealthPanel.module.css';
function advisoryTriggerText(trigger, t) {
    switch (trigger) {
        case 'host-prune-only': return t('advisory.trigger.host-prune-only');
        case 'intra-turn-step-rot': return t('advisory.trigger.intra-turn-step-rot');
        case 'axis-rot': return t('advisory.trigger.axis-rot');
        case 'axis-pressure': return t('advisory.trigger.axis-pressure');
        case 'multiplier-pressure-x-locality': return t('advisory.trigger.multiplier-pressure-x-locality');
        case 'model-initiated': return t('advisory.trigger.model-initiated');
        case 'model-deferred': return t('advisory.trigger.model-deferred');
        default: return trigger;
    }
}
function formatAdvisoryStamp(ts) {
    const date = new Date(ts);
    const now = new Date();
    const sameDay = date.getFullYear() === now.getFullYear()
        && date.getMonth() === now.getMonth()
        && date.getDate() === now.getDate();
    if (sameDay)
        return formatTimeOfDay(ts);
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    return `${mm}-${dd} ${formatTimeOfDay(ts)}`;
}
function advisoryResultText(row, t) {
    if (row.outcome === 'accepted') {
        if (row.compactionStatus === 'succeeded' && row.savedTokens !== undefined && row.savedTokens > 0) {
            return { text: t('advisory.tail.saved', { tokens: formatTokens(row.savedTokens) }), tone: 'success' };
        }
        if (row.compactionStatus === 'failed')
            return { text: t('advisory.tail.failed'), tone: 'muted' };
        if (row.compactionStatus === 'skipped')
            return { text: t('advisory.tail.skipped'), tone: 'muted' };
        return { text: t('advisory.tail.scheduled', { mode: row.retainMode ?? 'normal' }), tone: 'muted' };
    }
    if (row.outcome === 'declined' && row.cooldownSteps !== undefined && row.cooldownSteps > 0) {
        return { text: t('advisory.tail.cooldown', { steps: String(row.cooldownSteps) }), tone: 'muted' };
    }
    if (row.outcome === 'advisory-only')
        return { text: t('advisory.tail.advisoryOnly'), tone: 'muted' };
    if (row.outcome === 'turn-ended')
        return { text: t('advisory.tail.turnEnded'), tone: 'muted' };
    if (row.outcome === 'ignored')
        return { text: t('advisory.tail.ignored'), tone: 'muted' };
    return { text: t('advisory.outcome.pending'), tone: 'muted' };
}
const ADVISORY_GROUP_PAGE_SIZE = 6;
function formatAdvisoryFullStamp(ts) {
    const date = new Date(ts);
    const yyyy = String(date.getFullYear());
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd} ${formatTimeOfDay(ts)}`;
}
function groupAdvisoriesBySession(rows) {
    const map = new Map();
    for (const row of rows) {
        const existing = map.get(row.sessionId);
        if (existing !== undefined) {
            existing.rows.push(row);
            if (row.ts > existing.latestTs)
                existing.latestTs = row.ts;
            if (existing.sessionTitle === shortSessionId(row.sessionId) && row.sessionTitle !== undefined && row.sessionTitle !== '') {
                existing.sessionTitle = row.sessionTitle;
            }
        }
        else {
            map.set(row.sessionId, {
                sessionId: row.sessionId,
                sessionTitle: row.sessionTitle !== undefined && row.sessionTitle !== '' ? row.sessionTitle : shortSessionId(row.sessionId),
                latestTs: row.ts,
                rows: [row],
            });
        }
    }
    return Array.from(map.values())
        .map(group => ({
        ...group,
        rows: group.rows.sort((a, b) => b.ts - a.ts),
    }))
        .sort((a, b) => b.latestTs - a.latestTs);
}
function GlobalImageCompressionSection({ overview, compact, t, }) {
    const totalOps = overview.compressedCount + overview.reusedCount;
    if (totalOps === 0 && compact)
        return null;
    const reusePct = overview.reuseRatio !== null ? `${Math.round(overview.reuseRatio * 100)}%` : '—';
    const userBytes = overview.bySource.user.totalSavedBytes;
    const toolBytes = overview.bySource.tool.totalSavedBytes;
    const totalSourceBytes = userBytes + toolBytes;
    const userShare = totalSourceBytes > 0 ? Math.round((userBytes / totalSourceBytes) * 100) : 0;
    const toolShare = totalSourceBytes > 0 ? 100 - userShare : 0;
    return (_jsxs("section", { className: `${surface['surface']} ${styles['card']}`, "data-global-image-compression-section": true, "aria-label": t('globalContext.imageCompression.title'), children: [_jsxs("div", { className: styles['imgCompHeader'], children: [_jsxs("div", { className: styles['imgCompTitleRow'], children: [_jsx("span", { className: styles['imgCompTitle'], children: t('globalContext.imageCompression.title') }), _jsx(HoverHint, { label: t('globalContext.imageCompression.helpTip'), side: "top", align: "start", maxWidth: 380, children: _jsx("span", { className: styles['imgCompHelpBadge'], tabIndex: 0, role: "note", "aria-label": t('globalContext.imageCompression.helpLabel'), "data-image-compression-help": true, children: "?" }) })] }), _jsx("span", { className: styles['imgCompSub'], children: totalOps > 0
                            ? t('globalContext.imageCompression.subtitle', { sessions: String(overview.sessionCount) })
                            : t('globalContext.imageCompression.empty') })] }), totalOps > 0 && (_jsxs("div", { className: styles['imgCompGrid'], children: [_jsxs("div", { className: styles['imgCompMetric'], children: [_jsx("span", { className: styles['imgCompLabel'], children: t('globalContext.imageCompression.kpi.saved') }), _jsx("strong", { className: `${styles['imgCompValue']} ${styles['imgCompAccent']}`, children: formatCompactBytes(overview.totalSavedBytes) }), _jsx("span", { className: styles['imgCompHint'], children: t('globalContext.imageCompression.kpi.savedSplit', {
                                    first: formatCompactBytes(overview.firstSavedBytes),
                                    reused: formatCompactBytes(overview.reusedSavedBytes),
                                }) })] }), _jsxs("div", { className: styles['imgCompMetric'], children: [_jsx("span", { className: styles['imgCompLabel'], children: t('globalContext.imageCompression.kpi.reuse') }), _jsx("strong", { className: styles['imgCompValue'], children: reusePct }), _jsx("span", { className: styles['imgCompHint'], children: t('globalContext.imageCompression.kpi.reuseSplit', {
                                    compressed: String(overview.compressedCount),
                                    reused: String(overview.reusedCount),
                                }) })] }), _jsxs("div", { className: styles['imgCompMetric'], children: [_jsx("span", { className: styles['imgCompLabel'], children: t('globalContext.imageCompression.kpi.source') }), _jsxs("div", { className: styles['imgCompSourceBar'], "aria-hidden": "true", children: [userShare > 0 && (_jsx("div", { className: styles['imgCompSourceUser'], style: { width: `${userShare}%` } })), toolShare > 0 && (_jsx("div", { className: styles['imgCompSourceTool'], style: { width: `${toolShare}%` } }))] }), _jsxs("div", { className: styles['imgCompSourceLegend'], children: [_jsxs("span", { children: [_jsx("span", { className: `${styles['imgCompSwatch']} ${styles['imgCompSwatchUser']}`, "aria-hidden": "true" }), t('globalContext.imageCompression.source.user', {
                                                bytes: formatCompactBytes(userBytes),
                                                count: String(overview.bySource.user.compressedCount),
                                            })] }), _jsxs("span", { children: [_jsx("span", { className: `${styles['imgCompSwatch']} ${styles['imgCompSwatchTool']}`, "aria-hidden": "true" }), t('globalContext.imageCompression.source.tool', {
                                                bytes: formatCompactBytes(toolBytes),
                                                count: String(overview.bySource.tool.compressedCount),
                                            })] })] })] })] }))] }));
}
function AdvisoryDetailPopover({ row, anchorEl, canOpen, onSessionOpen, onClose, t, }) {
    const popoverRef = useRef(null);
    const overlay = useFloatingOverlay({
        open: true,
        anchor: anchorEl,
        panelRef: popoverRef,
        preferredSide: 'bottom',
        align: 'center',
        gap: 8,
        margin: 12,
        estimatedWidth: 380,
        estimatedHeight: 260,
        constrainHeight: true,
        maxHeightCap: 420,
        onOutsideScroll: 'reposition',
        dismissOnOutsidePointer: true,
        restoreFocusOnDismiss: true,
        onDismiss: onClose,
        layoutDeps: [row],
    });
    const label = row.sessionTitle !== undefined && row.sessionTitle !== ''
        ? row.sessionTitle
        : shortSessionId(row.sessionId);
    const res = advisoryResultText(row, t);
    const badgeTone = row.outcome === 'accepted'
        ? styles['advBadgeAccepted'] ?? ''
        : row.outcome === 'declined'
            ? styles['advBadgeDeclined'] ?? ''
            : styles['advBadgeMuted'] ?? '';
    const levelBadgeTone = row.level === 'critical'
        ? styles['advLevelBadgeCritical'] ?? ''
        : styles['advLevelBadgeWarn'] ?? '';
    const triggerDetail = `${advisoryTriggerText(row.triggerReason, t)}${row.occupancyPct > 0 ? ` · ${String(row.occupancyPct)}%` : ''}`;
    const hasReason = row.reason !== undefined && row.reason.trim() !== '';
    const popover = (_jsxs("div", { ref: popoverRef, role: "dialog", "aria-modal": "false", "aria-label": t('globalContext.advisories.detail.title'), className: styles['advDetailPopover'], style: {
            left: `${overlay.left}px`,
            top: `${overlay.top}px`,
            ...(overlay.maxHeight !== undefined ? { maxHeight: `${overlay.maxHeight}px` } : {}),
        }, "data-advisory-detail-dialog": true, children: [_jsxs("div", { className: styles['advDetailHead'], children: [_jsx("span", { className: styles['advDetailTitle'], children: t('globalContext.advisories.detail.title') }), _jsx("button", { type: "button", className: shared['dialogClose'], "aria-label": t('globalContext.advisories.detail.close'), onClick: overlay.dismissWithFocus, children: "\u2715" })] }), _jsxs("div", { className: styles['advDetailHeader'], children: [_jsxs("div", { className: styles['advDetailSessionRow'], children: [_jsx("span", { className: styles['advDetailSession'], title: label, children: label }), canOpen && (_jsx("button", { type: "button", className: styles['openBtn'], onClick: () => {
                                    onClose();
                                    onSessionOpen?.(row.sessionId);
                                }, children: t('globalContext.list.openSession') }))] }), _jsxs("div", { className: styles['advDetailTags'], children: [_jsx("span", { className: `${styles['advLevelBadge']} ${levelBadgeTone}`, children: t(row.level === 'critical' ? 'advisory.level.critical' : 'advisory.level.warn') }), _jsx("span", { className: `${styles['advBadge']} ${badgeTone}`, children: t(`advisory.outcome.${row.outcome}`) }), row.proactive === true && (_jsx("span", { className: `${styles['advBadge']} ${styles['advBadgeMuted']}`, children: t('globalContext.advisories.detail.proactive') })), _jsx("span", { className: styles['advDetailStamp'], children: formatAdvisoryFullStamp(row.ts) })] })] }), _jsxs("dl", { className: styles['advDetailList'], children: [_jsxs("div", { className: styles['advDetailRow'], children: [_jsx("dt", { className: styles['advDetailLabel'], children: t('globalContext.advisories.detail.trigger') }), _jsx("dd", { className: styles['advDetailValue'], children: triggerDetail })] }), _jsxs("div", { className: styles['advDetailRow'], children: [_jsx("dt", { className: styles['advDetailLabel'], children: t('globalContext.advisories.detail.result') }), _jsx("dd", { className: res.tone === 'success' ? `${styles['advDetailValue']} ${styles['advToneAccepted']} ${styles['advMono']}` : styles['advDetailValue'], children: res.text })] }), _jsxs("div", { className: styles['advDetailRow'], children: [_jsx("dt", { className: styles['advDetailLabel'], children: t('globalContext.advisories.detail.reason') }), _jsx("dd", { className: hasReason ? `${styles['advDetailValue']} ${styles['advDetailReason']}` : `${styles['advDetailValue']} ${styles['advMuted']}`, children: hasReason ? row.reason : t('globalContext.advisories.detail.reasonEmpty') })] }), row.activeTokens > 0 && (_jsxs("div", { className: styles['advDetailRow'], children: [_jsx("dt", { className: styles['advDetailLabel'], children: t('globalContext.advisories.detail.context') }), _jsxs("dd", { className: `${styles['advDetailValue']} ${styles['advMono']}`, children: [formatTokens(row.activeTokens), " tokens", row.occupancyPct > 0 ? ` (${String(row.occupancyPct)}%)` : ''] })] })), row.model !== undefined && row.model !== '' && (_jsxs("div", { className: styles['advDetailRow'], children: [_jsx("dt", { className: styles['advDetailLabel'], children: t('globalContext.advisories.detail.model') }), _jsx("dd", { className: styles['advDetailValue'], children: row.model })] })), row.cwd !== undefined && row.cwd !== '' && (_jsxs("div", { className: styles['advDetailRow'], children: [_jsx("dt", { className: styles['advDetailLabel'], children: t('globalContext.advisories.detail.project') }), _jsx("dd", { className: styles['advDetailValue'], title: row.cwd, children: dirTailOf(belongedCwdOf(row.cwd)) })] }))] })] }));
    return overlay.portalTarget !== null ? createPortal(popover, overlay.portalTarget) : popover;
}
export function GlobalAdvisorySection({ advisories, compact, canOpen, onSessionOpen, t, }) {
    const [filter, setFilter] = useState('all');
    const [page, setPage] = useState(1);
    const [collapsedSessions, setCollapsedSessions] = useState(() => new Set());
    const [detailState, setDetailState] = useState(null);
    useEffect(() => {
        setPage(1);
        setDetailState(null);
    }, [filter, advisories.total]);
    const filtered = useMemo(() => {
        if (filter === 'all')
            return advisories.rows;
        return advisories.rows.filter(row => row.outcome === filter);
    }, [advisories.rows, filter]);
    const groups = useMemo(() => groupAdvisoriesBySession(filtered), [filtered]);
    if (compact && advisories.total === 0)
        return null;
    const totalPages = Math.max(1, Math.ceil(groups.length / ADVISORY_GROUP_PAGE_SIZE));
    const currentPage = Math.min(page, totalPages);
    const visibleGroups = groups.slice((currentPage - 1) * ADVISORY_GROUP_PAGE_SIZE, currentPage * ADVISORY_GROUP_PAGE_SIZE);
    const acceptPctText = advisories.acceptanceRate !== null
        ? `${String(Math.round(advisories.acceptanceRate * 100))}%`
        : '—';
    const toggleGroup = (sessionId) => {
        setCollapsedSessions(prev => {
            const next = new Set(prev);
            if (next.has(sessionId)) {
                next.delete(sessionId);
            }
            else {
                next.add(sessionId);
                setDetailState(curr => (curr?.row.sessionId === sessionId ? null : curr));
            }
            return next;
        });
    };
    const filterChips = [
        { key: 'all', label: t('globalContext.advisories.filter.all'), count: advisories.total },
        { key: 'accepted', label: t('advisory.outcome.accepted'), count: advisories.accepted },
        { key: 'declined', label: t('advisory.outcome.declined'), count: advisories.declined },
        { key: 'ignored', label: t('advisory.outcome.ignored'), count: advisories.ignored },
        ...((advisories.turnEnded ?? 0) > 0
            ? [{ key: 'turn-ended', label: t('advisory.outcome.turn-ended'), count: advisories.turnEnded ?? 0 }]
            : []),
        ...(advisories.advisoryOnly > 0
            ? [{ key: 'advisory-only', label: t('advisory.outcome.advisory-only'), count: advisories.advisoryOnly }]
            : []),
    ];
    const badgeToneClass = (outcome) => {
        if (outcome === 'accepted')
            return styles['advBadgeAccepted'] ?? '';
        if (outcome === 'declined')
            return styles['advBadgeDeclined'] ?? '';
        return styles['advBadgeMuted'] ?? '';
    };
    return (_jsxs("section", { className: `${surface['surface']} ${styles['card']} ${styles['advisorySection']}`, "data-global-advisory-section": true, children: [_jsxs("div", { className: styles['advisoryHead'], children: [_jsxs("div", { className: styles['advisoryTitleGroup'], children: [_jsx("span", { className: styles['advisoryTitle'], children: t('globalContext.advisories.title') }), _jsx("span", { className: styles['advisorySub'], children: t('globalContext.advisories.subtitle') })] }), advisories.total > 0 && (_jsx("div", { className: styles['advisoryFilters'], role: "group", "aria-label": t('globalContext.advisories.title'), children: filterChips.map(chip => (_jsxs("button", { type: "button", className: filter === chip.key ? `${styles['advFilterBtn']} ${styles['advFilterBtnActive']}` : styles['advFilterBtn'], "aria-pressed": filter === chip.key, onClick: () => setFilter(chip.key), children: [chip.label, " (", chip.count, ")"] }, chip.key))) }))] }), _jsxs("div", { className: styles['advKpiGrid'], children: [_jsxs("div", { className: styles['advKpiCard'], children: [_jsx("span", { className: styles['advKpiLabel'], children: t('globalContext.advisories.kpi.total') }), _jsxs("div", { className: styles['advKpiValueRow'], children: [_jsx("strong", { className: styles['advKpiValue'], children: advisories.total.toLocaleString() }), _jsx("span", { className: styles['advKpiMeta'], children: t('globalContext.advisories.kpi.split', {
                                            warn: String(advisories.warnCount),
                                            critical: String(advisories.criticalCount),
                                        }) })] })] }), _jsxs("div", { className: styles['advKpiCard'], children: [_jsx("span", { className: styles['advKpiLabel'], children: t('globalContext.advisories.kpi.accepted') }), _jsxs("div", { className: styles['advKpiValueRow'], children: [_jsx("strong", { className: `${styles['advKpiValue']} ${styles['advToneAccepted']}`, children: advisories.accepted.toLocaleString() }), _jsx("span", { className: styles['advKpiMeta'], children: t('globalContext.advisories.kpi.rate', { rate: acceptPctText }) })] })] }), _jsxs("div", { className: styles['advKpiCard'], children: [_jsx("span", { className: styles['advKpiLabel'], children: t('globalContext.advisories.kpi.declined') }), _jsxs("div", { className: styles['advKpiValueRow'], children: [_jsx("strong", { className: `${styles['advKpiValue']} ${styles['advToneDeclined']}`, children: advisories.declined.toLocaleString() }), _jsx("span", { className: styles['advKpiMeta'], children: t('globalContext.advisories.kpi.ignoredCount', { count: String(advisories.ignored) }) })] })] }), _jsxs("div", { className: styles['advKpiCard'], children: [_jsx("span", { className: styles['advKpiLabel'], children: t('globalContext.advisories.kpi.saved') }), _jsxs("div", { className: styles['advKpiValueRow'], children: [_jsx("strong", { className: styles['advKpiValue'], children: advisories.totalSavedTokens > 0 ? formatTokens(advisories.totalSavedTokens) : '—' }), _jsx("span", { className: styles['advKpiMeta'], children: "tokens" })] })] })] }), visibleGroups.length === 0
                ? (_jsx("div", { className: styles['advEmpty'], children: t(advisories.total === 0 ? 'globalContext.advisories.empty' : 'globalContext.advisories.emptyFilter') }))
                : (_jsxs(_Fragment, { children: [_jsx("div", { className: styles['advGroups'], role: "list", "aria-label": t('globalContext.advisories.title'), children: visibleGroups.map(group => {
                                const openable = canOpen(group.sessionId);
                                const collapsed = collapsedSessions.has(group.sessionId);
                                return (_jsxs("div", { className: styles['advGroup'], role: "listitem", "data-advisory-session-group": group.sessionId, children: [_jsxs("div", { className: styles['advGroupHead'], children: [_jsxs("button", { type: "button", className: styles['advGroupToggle'], "aria-expanded": !collapsed, onClick: () => toggleGroup(group.sessionId), children: [_jsx("span", { className: styles['advGroupArrow'], "aria-hidden": "true", children: collapsed ? '▸' : '▾' }), _jsx("span", { className: styles['advGroupTitle'], title: group.sessionTitle, children: group.sessionTitle }), _jsx("span", { className: styles['advGroupCount'], children: t('globalContext.advisories.groupCount', { count: String(group.rows.length) }) })] }), openable && (_jsx("button", { type: "button", className: styles['openBtn'], onClick: () => onSessionOpen?.(group.sessionId), children: t('globalContext.list.openSession') }))] }), !collapsed && (_jsx("div", { className: styles['advGroupRows'], children: group.rows.map(row => {
                                                const levelBadgeTone = row.level === 'critical'
                                                    ? styles['advLevelBadgeCritical'] ?? ''
                                                    : styles['advLevelBadgeWarn'] ?? '';
                                                const isSelected = detailState?.row.id === row.id;
                                                return (_jsxs("button", { type: "button", className: isSelected ? `${styles['advRowBtn']} ${styles['advRowBtnActive']}` : styles['advRowBtn'], "aria-haspopup": "dialog", "aria-expanded": isSelected, "data-advisory-row": row.id, onClick: event => {
                                                        const anchorEl = event.currentTarget;
                                                        setDetailState(prev => (prev?.row.id === row.id ? null : { row, anchorEl }));
                                                    }, children: [_jsxs("span", { className: styles['advRowLeft'], children: [_jsx("span", { className: `${styles['advLevelBadge']} ${levelBadgeTone}`, children: t(row.level === 'critical' ? 'advisory.level.critical' : 'advisory.level.warn') }), _jsx("span", { className: `${styles['advBadge']} ${badgeToneClass(row.outcome)}`, children: t(`advisory.outcome.${row.outcome}`) })] }), _jsxs("span", { className: styles['advRowRight'], children: [_jsx("span", { className: styles['advMono'], children: formatAdvisoryStamp(row.ts) }), _jsx("span", { className: styles['advRowChevron'], "aria-hidden": "true", children: "\u203A" })] })] }, row.id));
                                            }) }))] }, group.sessionId));
                            }) }), totalPages > 1 && (_jsxs("div", { className: styles['pagination'], children: [_jsx("span", { className: styles['paginationInfo'], children: t('globalContext.advisories.groupSummary', {
                                        from: String((currentPage - 1) * ADVISORY_GROUP_PAGE_SIZE + 1),
                                        to: String((currentPage - 1) * ADVISORY_GROUP_PAGE_SIZE + visibleGroups.length),
                                        total: String(groups.length),
                                    }) }), _jsxs("div", { className: styles['paginationControls'], children: [_jsx("button", { type: "button", className: styles['pageBtn'], disabled: currentPage <= 1, onClick: () => {
                                                setDetailState(null);
                                                setPage(p => Math.max(1, p - 1));
                                            }, children: t('globalContext.list.prevPage') }), _jsx("button", { type: "button", className: styles['pageBtn'], disabled: currentPage >= totalPages, onClick: () => {
                                                setDetailState(null);
                                                setPage(p => Math.min(totalPages, p + 1));
                                            }, children: t('globalContext.list.nextPage') })] })] }))] })), detailState !== null && (_jsx(AdvisoryDetailPopover, { row: detailState.row, anchorEl: detailState.anchorEl, canOpen: canOpen(detailState.row.sessionId), onSessionOpen: onSessionOpen, onClose: () => setDetailState(null), t: t }))] }));
}
/** Page size for the abnormal sessions triage list. */
export const ABNORMAL_REVIEW_PAGE_SIZE = 10;
const REVIEW_SORTS = ['loss', 'pressure', 'rot', 'recent'];
function buildPageItems(currentPage, totalPages) {
    if (totalPages <= 7) {
        return Array.from({ length: totalPages }, (_, idx) => idx + 1);
    }
    if (currentPage <= 4) {
        return [1, 2, 3, 4, 5, 'ellipsis-right', totalPages];
    }
    if (currentPage >= totalPages - 3) {
        return [1, 'ellipsis-left', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
    }
    return [1, 'ellipsis-left', currentPage - 1, currentPage, currentPage + 1, 'ellipsis-right', totalPages];
}
/** Format a monetary figure already denominated in `currency` (no FX division). */
export function formatHealthAmount(amount, currency) {
    const symbol = currency === 'USD' ? '$' : '￥';
    if (amount > 0 && amount < 0.005)
        return `<${symbol}0.01`;
    return `${symbol}${amount.toFixed(2)}`;
}
function shortSessionId(sessionId) {
    return sessionId.length > 8 ? `${sessionId.slice(0, 8)}…` : sessionId;
}
function pctInt(ratio) {
    return String(Math.round(Math.max(0, ratio) * 100));
}
function reasonCopy(reason, pageFaults, t) {
    switch (reason) {
        case 'healthy':
            return t('contextHealth.reason.healthy');
        case 'materiality-gated':
            return t('contextHealth.reason.materiality-gated');
        case 'axis-locality':
            return t('contextHealth.reason.axis-locality');
        case 'axis-rot':
            return t('contextHealth.reason.axis-rot');
        case 'axis-pressure':
            return t('contextHealth.reason.axis-pressure');
        case 'multiplier-pressure-x-locality':
            return t('contextHealth.reason.multiplier-pressure-x-locality');
        case 'compaction-page-fault':
            return t('contextHealth.reason.compaction-page-fault', { count: String(Math.max(1, pageFaults)) });
    }
}
function reasonTagCopy(reason, pageFaults, t) {
    switch (reason) {
        case 'healthy':
            return t('globalContext.reasonTag.healthy');
        case 'materiality-gated':
            return t('globalContext.reasonTag.materiality-gated');
        case 'axis-locality':
            return t('globalContext.reasonTag.axis-locality');
        case 'axis-rot':
            return t('globalContext.reasonTag.axis-rot');
        case 'axis-pressure':
            return t('globalContext.reasonTag.axis-pressure');
        case 'multiplier-pressure-x-locality':
            return t('globalContext.reasonTag.multiplier-pressure-x-locality');
        case 'compaction-page-fault':
            return t('globalContext.reasonTag.compaction-page-fault', { count: String(Math.max(1, pageFaults)) });
    }
}
function reasonFilterOf(reason) {
    switch (reason) {
        case 'axis-rot':
        case 'axis-pressure':
        case 'axis-locality':
        case 'multiplier-pressure-x-locality':
        case 'compaction-page-fault':
            return reason;
        case 'healthy':
        case 'materiality-gated':
            return null;
    }
}
function formatAbnormalRowModelDisplay(row, t) {
    const trail = row.modelTrail;
    if (trail !== undefined && trail.length > 0) {
        const buildStepTooltip = (seg) => {
            const provenance = seg.rawModel !== seg.model
                ? seg.rawModel
                : seg.provider !== undefined && seg.provider !== ''
                    ? seg.provider
                    : undefined;
            const turnsLabel = t('globalContext.list.switchStepTurns', { count: String(seg.turns) });
            return provenance !== undefined
                ? `${seg.model} (${t('globalContext.list.sourceModelShort', { model: provenance })} · ${turnsLabel})`
                : `${seg.model} (${turnsLabel})`;
        };
        const latest = trail[trail.length - 1];
        if (trail.length >= 2 || (row.modelSwitchCount ?? 0) > 0) {
            const distinctSuppliers = new Set(trail.map(seg => `${seg.model}\0${seg.rawModel}\0${seg.provider ?? ''}`)).size;
            const extraCount = Math.max(1, distinctSuppliers - 1);
            const modelText = `${latest.model} +${String(extraCount)}`;
            const switchTitle = trail.length >= 2
                ? `${t('globalContext.list.switchTooltipHeader')}${trail.map(buildStepTooltip).join(' → ')}`
                : t('globalContext.list.switchRescanHint');
            const modelTitle = latest.rawModel !== latest.model
                ? `${t('globalContext.list.sourceModelHover', { model: latest.rawModel })} · ${t('globalContext.list.modelClickHint')}`
                : t('globalContext.list.modelClickHint');
            return {
                modelText,
                modelTitle,
                hasSwitchDetails: true,
                switchTitle,
            };
        }
        const singleSourceTitle = latest.rawModel !== latest.model
            ? t('globalContext.list.sourceModelHover', { model: latest.rawModel })
            : latest.provider !== undefined && latest.provider !== ''
                ? t('globalContext.list.sourceModelHover', { model: `${latest.provider}/${latest.rawModel}` })
                : undefined;
        return {
            modelText: latest.model,
            ...(singleSourceTitle !== undefined ? { modelTitle: singleSourceTitle } : {}),
            hasSwitchDetails: false,
            switchTitle: t('globalContext.list.switchRescanHint'),
        };
    }
    const hasSwitches = (row.modelSwitchCount ?? 0) > 0 || row.modelSummary.includes(' +');
    const fallbackTitle = row.rawModelSummary !== undefined && row.rawModelSummary !== row.modelSummary
        ? (hasSwitches
            ? `${t('globalContext.list.sourceModelHover', { model: row.rawModelSummary })} · ${t('globalContext.list.modelClickHint')}`
            : t('globalContext.list.sourceModelHover', { model: row.rawModelSummary }))
        : (hasSwitches ? t('globalContext.list.modelClickHint') : undefined);
    return {
        modelText: row.modelSummary,
        ...(fallbackTitle !== undefined ? { modelTitle: fallbackTitle } : {}),
        hasSwitchDetails: hasSwitches,
        switchTitle: t('globalContext.list.switchRescanHint'),
    };
}
function ModelSwitchTrailDialog({ row, onClose, t }) {
    const dialogRef = useRef(null);
    const backdropPress = useRef(false);
    useEffect(() => {
        const dialog = dialogRef.current;
        if (dialog === null)
            return;
        if (typeof dialog.showModal === 'function') {
            if (!dialog.open)
                dialog.showModal();
        }
        else {
            dialog.setAttribute('open', '');
        }
    }, []);
    const closeDialog = () => {
        const dialog = dialogRef.current;
        if (dialog !== null && typeof dialog.close === 'function' && dialog.open) {
            dialog.close();
        }
        else {
            onClose();
        }
    };
    const trail = row.modelTrail ?? [];
    const isTruncated = row.modelTrailSource === 'persisted'
        && trail.length > 0
        && (row.modelSwitchCount ?? 0) + 1 > trail.length;
    const isExactTurns = row.modelTrailSource === 'persisted'
        && trail.length > 0
        && !isTruncated;
    const totalMainTurns = isExactTurns
        ? trail.reduce((sum, seg) => sum + seg.turns, 0)
        : undefined;
    const omittedSteps = isTruncated
        ? Math.max(1, (row.modelSwitchCount ?? 0) + 1 - trail.length)
        : 0;
    const switchDisplayCount = Math.max(row.modelSwitchCount ?? 0, trail.length > 1 ? trail.length - 1 : 0);
    let cumTurns = 0;
    return (_jsxs("dialog", { ref: dialogRef, className: `${shared['dialog']} ${styles['switchDialog']}`, "aria-label": t('globalContext.list.switchModalTitle'), "data-model-switch-dialog": true, onClose: event => { if (event.target === dialogRef.current)
            onClose(); }, onMouseDown: event => { backdropPress.current = event.target === dialogRef.current; }, onClick: event => {
            if (event.target === dialogRef.current && backdropPress.current)
                closeDialog();
        }, onKeyDown: event => { if (event.key === 'Escape')
            event.stopPropagation(); }, children: [_jsxs("div", { className: shared['dialogHead'], children: [_jsx("span", { className: shared['dialogTitle'], children: t('globalContext.list.switchModalTitle') }), _jsx("button", { type: "button", className: shared['dialogClose'], "aria-label": t('globalContext.list.switchModalClose'), onClick: closeDialog, children: "\u2715" })] }), _jsx("div", { className: styles['switchSessionName'], children: row.title ?? shortSessionId(row.sessionId) }), _jsx("div", { className: styles['switchSub'], children: totalMainTurns !== undefined
                    ? t('globalContext.list.switchModalSub', {
                        switches: String(switchDisplayCount),
                        turns: String(totalMainTurns),
                    })
                    : t('globalContext.list.switchModalSubApprox', {
                        switches: String(switchDisplayCount),
                    }) }), row.modelTrailSource === 'fallback' && (_jsx("p", { className: styles['switchNote'], children: t('globalContext.list.switchModalFallbackNote') })), isTruncated && (_jsx("p", { className: styles['switchNote'], children: t('globalContext.list.switchModalTruncatedNote') })), trail.length === 0
                ? _jsx("p", { className: styles['switchNote'], children: t('globalContext.list.switchModalNoTrail') })
                : (_jsx("div", { className: styles['switchTimeline'], role: "list", children: trail.map((seg, idx) => {
                        const startTurn = cumTurns + 1;
                        const endTurn = cumTurns + seg.turns;
                        cumTurns = endTurn;
                        const isLatest = idx === trail.length - 1;
                        const timingLabel = isExactTurns
                            ? (idx === 0
                                ? (endTurn === 1
                                    ? t('globalContext.list.switchModalStepInitSingle')
                                    : t('globalContext.list.switchModalStepInit', {
                                        end: String(endTurn),
                                        turns: String(seg.turns),
                                    }))
                                : (seg.turns === 1
                                    ? t('globalContext.list.switchModalStepAtSingle', { start: String(startTurn) })
                                    : t('globalContext.list.switchModalStepAt', {
                                        start: String(startTurn),
                                        end: String(endTurn),
                                        turns: String(seg.turns),
                                    })))
                            : (idx === 0 && isTruncated
                                ? t('globalContext.list.switchModalStepInit', {
                                    end: String(endTurn),
                                    turns: String(seg.turns),
                                })
                                : t('globalContext.list.switchModalStepTurnsOnly', { turns: String(seg.turns) }));
                        const showProviderSeparate = seg.provider !== undefined
                            && seg.provider !== ''
                            && !seg.rawModel.startsWith(`${seg.provider}/`);
                        return (_jsxs("div", { children: [isTruncated && idx === 1 && (_jsx("div", { className: styles['switchOmitted'], children: t('globalContext.list.switchModalOmitted', { count: String(omittedSteps) }) })), _jsxs("div", { className: isLatest ? `${styles['switchStep']} ${styles['switchStepLatest']}` : styles['switchStep'], role: "listitem", children: [_jsx("span", { className: styles['switchStepIdx'], children: idx + 1 }), _jsxs("div", { className: styles['switchStepBody'], children: [_jsxs("div", { className: styles['switchStepHead'], children: [_jsx("span", { className: styles['switchStepModel'], children: seg.model }), isLatest && (_jsx("span", { className: styles['switchStepCurrent'], children: t('globalContext.list.switchModalCurrent') }))] }), _jsx("div", { className: styles['switchStepTiming'], children: timingLabel }), (seg.rawModel !== seg.model || showProviderSeparate) && (_jsxs("div", { className: styles['switchStepSource'], children: [t('globalContext.list.sourceModelHover', { model: seg.rawModel }), showProviderSeparate ? ` · ${t('globalContext.list.switchModalProvider', { provider: seg.provider })}` : ''] }))] })] })] }, `${seg.rawModel}-${String(idx)}`));
                    }) }))] }));
}
export function GlobalContextHealthPanel({ overview, t, compact = false, fullPage = false, reasonFilter = '', onReasonFilterChange, sessionListed, onSessionOpen, onOpenPluginSettings, }) {
    const [severityFilter, setSeverityFilter] = useState('all');
    const [reviewSort, setReviewSort] = useState('loss');
    const [page, setPage] = useState(1);
    const [switchDialogRow, setSwitchDialogRow] = useState(null);
    const listSectionRef = useRef(null);
    useEffect(() => {
        setPage(1);
    }, [overview, reasonFilter, severityFilter, reviewSort]);
    const total = overview?.totalSessions ?? 0;
    const scanned = overview?.scannedSessions ?? 0;
    const unscanned = overview?.unscannedSessions ?? 0;
    const dist = overview?.distribution ?? { ok: 0, warn: 0, critical: 0 };
    const abnormalTotal = overview?.abnormalTotalCount ?? (dist.warn + dist.critical);
    const abnormalRows = overview?.abnormalSessions ?? [];
    const buckets = overview?.extraLossByCurrency ?? [];
    const unpricedAbnormal = overview?.unpricedAbnormalCount ?? 0;
    const aggregates = overview?.aggregates ?? {
        avgOldToolRatio: null,
        avgCacheReuseRate: null,
        highPressureSessionCount: 0,
    };
    const reasonMatchedRows = useMemo(() => {
        if (reasonFilter === '')
            return abnormalRows;
        if (reasonFilter === 'model-switch') {
            return abnormalRows.filter(row => (row.modelSwitchCount ?? 0) > 0);
        }
        return abnormalRows.filter(row => row.triggerReason === reasonFilter);
    }, [abnormalRows, reasonFilter]);
    const filteredRows = useMemo(() => {
        const base = severityFilter === 'all'
            ? reasonMatchedRows
            : reasonMatchedRows.filter(row => row.healthLevel === severityFilter);
        if (reviewSort === 'loss')
            return base;
        const copy = [...base];
        if (reviewSort === 'pressure') {
            return copy.sort((a, b) => b.effectivePressure - a.effectivePressure || b.lastTime - a.lastTime);
        }
        if (reviewSort === 'rot') {
            return copy.sort((a, b) => (b.oldToolRatio ?? -1) - (a.oldToolRatio ?? -1) || b.lastTime - a.lastTime);
        }
        return copy.sort((a, b) => b.lastTime - a.lastTime);
    }, [reasonMatchedRows, severityFilter, reviewSort]);
    const totalPages = Math.max(1, Math.ceil(filteredRows.length / ABNORMAL_REVIEW_PAGE_SIZE));
    const currentPage = Math.min(page, totalPages);
    const pageStartIndex = (currentPage - 1) * ABNORMAL_REVIEW_PAGE_SIZE;
    const visibleRows = filteredRows.slice(pageStartIndex, pageStartIndex + ABNORMAL_REVIEW_PAGE_SIZE);
    const rangeFrom = filteredRows.length > 0 ? pageStartIndex + 1 : 0;
    const rangeTo = pageStartIndex + visibleRows.length;
    const pageItems = useMemo(() => buildPageItems(currentPage, totalPages), [currentPage, totalPages]);
    const goToPage = (next) => {
        const clamped = Math.min(Math.max(1, next), totalPages);
        if (clamped === currentPage)
            return;
        setPage(clamped);
        listSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    };
    const hasRatioData = aggregates.avgOldToolRatio !== null
        || aggregates.avgCacheReuseRate !== null
        || aggregates.highPressureSessionCount > 0;
    const toggleSeverity = (next) => {
        setSeverityFilter(current => (current === next ? 'all' : next));
    };
    const canOpen = (sessionId) => onSessionOpen !== undefined && (sessionListed === undefined || sessionListed(sessionId));
    const showAdvisories = overview?.advisories !== undefined
        && (!compact || overview.advisories.total > 0);
    return (_jsxs("div", { className: compact ? `${styles['root']} ${styles['compact']}` : styles['root'], "data-global-context-health-panel": true, children: [_jsxs("section", { className: `${surface['surface']} ${styles['card']} ${styles['summaryCard']}`, "data-context-health-summary-card": true, children: [_jsxs("div", { className: styles['header'], children: [_jsxs("div", { className: styles['headerLeft'], children: [_jsx("span", { className: styles['title'], children: t('globalContext.title') }), _jsx("span", { className: styles['scannedBadge'], children: t('globalContext.scannedBadge', {
                                            scanned: scanned.toLocaleString(),
                                            total: total.toLocaleString(),
                                        }) })] }), _jsx("span", { className: styles['basisNote'], children: t('globalContext.basisNote') })] }), unscanned > 0 && (overview?.unscannedReason === 'unavailable-logs'
                        ? (_jsx("div", { className: `${styles['noticeBar']} ${styles['noticeBarNeutral']}`, "data-unscanned-notice": "unavailable-logs", children: _jsxs("span", { className: styles['noticeText'], children: [_jsx("span", { className: `${styles['noticeDot']} ${styles['noticeDotNeutral']}`, "aria-hidden": true }), t('globalContext.unavailableNotice', { count: unscanned.toLocaleString() })] }) }))
                        : (_jsxs("div", { className: styles['noticeBar'], "data-unscanned-notice": "needs-scan", children: [_jsxs("span", { className: styles['noticeText'], children: [_jsx("span", { className: styles['noticeDot'], "aria-hidden": true }), t('globalContext.unscannedNotice', { count: unscanned.toLocaleString() })] }), onOpenPluginSettings !== undefined && (_jsx("button", { type: "button", className: styles['noticeAction'], onClick: onOpenPluginSettings, children: t('globalContext.goScan') }))] }))), total > 0 && (_jsxs("div", { className: styles['distBlock'], children: [_jsxs("div", { className: styles['distTrack'], role: "img", "aria-label": t('globalContext.dist.title'), children: [dist.ok > 0 && _jsx("span", { className: styles['segOk'], style: { flexGrow: dist.ok } }), dist.warn > 0 && _jsx("span", { className: styles['segWarn'], style: { flexGrow: dist.warn } }), dist.critical > 0 && _jsx("span", { className: styles['segCritical'], style: { flexGrow: dist.critical } }), unscanned > 0 && _jsx("span", { className: styles['segUnscanned'], style: { flexGrow: unscanned } })] }), _jsxs("div", { className: styles['distLegend'], children: [_jsxs("span", { className: styles['legendItem'], children: [_jsx("span", { className: `${styles['dot']} ${styles['dotOk']}`, "aria-hidden": true }), t('globalContext.dist.ok', { count: dist.ok.toLocaleString() })] }), _jsxs("button", { type: "button", className: [
                                            styles['legendItem'],
                                            styles['legendClickable'],
                                            severityFilter === 'warn' ? styles['legendActive'] : '',
                                        ].filter(Boolean).join(' '), "aria-pressed": severityFilter === 'warn', onClick: () => toggleSeverity('warn'), children: [_jsx("span", { className: `${styles['dot']} ${styles['dotWarn']}`, "aria-hidden": true }), t('globalContext.dist.warn', { count: dist.warn.toLocaleString() })] }), _jsxs("button", { type: "button", className: [
                                            styles['legendItem'],
                                            styles['legendClickable'],
                                            severityFilter === 'critical' ? styles['legendActive'] : '',
                                        ].filter(Boolean).join(' '), "aria-pressed": severityFilter === 'critical', onClick: () => toggleSeverity('critical'), children: [_jsx("span", { className: `${styles['dot']} ${styles['dotCritical']}`, "aria-hidden": true }), t('globalContext.dist.critical', { count: dist.critical.toLocaleString() })] }), unscanned > 0 && (_jsxs("span", { className: styles['legendItem'], children: [_jsx("span", { className: `${styles['dot']} ${styles['dotUnscanned']}`, "aria-hidden": true }), t('globalContext.dist.unscanned', { count: unscanned.toLocaleString() })] }))] })] })), _jsxs("div", { className: styles['kpiGrid'], children: [_jsxs("div", { className: styles['kpiCard'], "data-kpi": "extra-loss", children: [_jsx("span", { className: styles['kpiLabel'], children: t('globalContext.kpi.extraLoss') }), buckets.length === 0
                                        ? (_jsxs(_Fragment, { children: [_jsx("span", { className: styles['kpiValueMuted'], children: t('globalContext.kpi.extraLossEmpty') }), _jsx("span", { className: styles['kpiMuted'], children: scanned > 0 ? t('globalContext.kpi.extraLossUnpricedSub') : t('globalContext.kpi.noStructureData') })] }))
                                        : (_jsxs("div", { className: styles['currencyBuckets'], children: [buckets.map(bucket => {
                                                    const sharePct = bucket.scannedSessionCost > 0
                                                        ? Math.round((bucket.total / bucket.scannedSessionCost) * 100)
                                                        : null;
                                                    return (_jsxs("div", { className: styles['currencyRow'], "data-currency-bucket": bucket.currency, children: [_jsxs("div", { className: styles['currencyTop'], children: [_jsx("span", { className: styles['kpiValue'], children: formatHealthAmount(bucket.total, bucket.currency) }), sharePct !== null && (_jsx("span", { className: styles['kpiMuted'], children: t('globalContext.kpi.extraLossShare', { pct: String(sharePct) }) }))] }), _jsx("span", { className: styles['kpiSub'], children: t('globalContext.kpi.extraLossBreak', {
                                                                    stale: formatHealthAmount(bucket.oldToolReread, bucket.currency),
                                                                    cache: formatHealthAmount(bucket.cacheMissDiff, bucket.currency),
                                                                    retry: formatHealthAmount(bucket.retry, bucket.currency),
                                                                }) })] }, bucket.currency));
                                                }), buckets.length > 1 && (_jsx("span", { className: styles['kpiMuted'], children: t('globalContext.kpi.extraLossMultiCurrencyNote') }))] }))] }), _jsxs("div", { className: styles['kpiCard'], "data-kpi": "attention", children: [_jsx("span", { className: styles['kpiLabel'], children: t('globalContext.kpi.attention') }), _jsx("span", { className: [
                                            styles['kpiValue'],
                                            dist.critical > 0 ? styles['kpiValueCritical'] : dist.warn > 0 ? styles['kpiValueWarn'] : '',
                                        ].filter(Boolean).join(' '), children: t('globalContext.kpi.attentionCount', { count: abnormalTotal.toLocaleString() }) }), abnormalTotal > 0
                                        ? (_jsxs(_Fragment, { children: [_jsx("span", { className: styles['kpiSub'], children: t('globalContext.kpi.attentionBreak', {
                                                        critical: dist.critical.toLocaleString(),
                                                        warn: dist.warn.toLocaleString(),
                                                    }) }), unpricedAbnormal > 0 && (_jsx("span", { className: styles['kpiMuted'], children: t('globalContext.kpi.attentionUnpriced', { count: unpricedAbnormal.toLocaleString() }) }))] }))
                                        : (_jsx("span", { className: styles['kpiMuted'], children: scanned > 0 ? t('globalContext.kpi.attentionClean') : t('globalContext.kpi.noStructureData') }))] }), _jsxs("div", { className: styles['kpiCard'], "data-kpi": "structure", children: [_jsx("span", { className: styles['kpiLabel'], children: t('globalContext.kpi.structure') }), scanned === 0 || !hasRatioData
                                        ? (_jsx("span", { className: styles['kpiMuted'], children: t('globalContext.kpi.noStructureData') }))
                                        : (_jsxs(_Fragment, { children: [_jsxs("span", { className: styles['kpiSub'], children: [aggregates.avgOldToolRatio !== null
                                                            ? t('globalContext.kpi.avgOldTool', { pct: pctInt(aggregates.avgOldToolRatio) })
                                                            : '—', ' · ', aggregates.avgCacheReuseRate !== null
                                                            ? t('globalContext.kpi.avgCacheReuse', { pct: pctInt(aggregates.avgCacheReuseRate) })
                                                            : '—'] }), _jsxs("span", { className: styles['kpiMuted'], children: [t('globalContext.kpi.highPressure', {
                                                            count: aggregates.highPressureSessionCount.toLocaleString(),
                                                        }), (aggregates.modelSwitchSessionCount ?? 0) > 0
                                                            ? t('globalContext.kpi.modelSwitches', {
                                                                count: (aggregates.modelSwitchSessionCount ?? 0).toLocaleString(),
                                                            })
                                                            : ''] })] }))] })] })] }), _jsxs("div", { className: showAdvisories ? styles['detailGrid'] : `${styles['detailGrid']} ${styles['detailGridSingle']}`, "data-context-health-detail-grid": true, children: [_jsxs("section", { className: `${surface['surface']} ${styles['card']} ${styles['listSection']}`, ref: listSectionRef, "data-abnormal-review-card": true, children: [_jsxs("div", { className: styles['listHead'], children: [_jsxs("div", { className: styles['listHeadLeft'], children: [_jsx("span", { className: styles['listTitle'], children: t('globalContext.list.title') }), totalPages > 1 && (_jsx("span", { className: styles['listCap'], children: t('globalContext.list.rangeSummary', {
                                                    from: rangeFrom.toLocaleString(),
                                                    to: rangeTo.toLocaleString(),
                                                    total: filteredRows.length.toLocaleString(),
                                                }) }))] }), abnormalTotal > 0 && (_jsxs("div", { className: styles['listControls'], children: [_jsxs("div", { className: styles['filterGroup'], role: "group", "aria-label": t('globalContext.list.title'), children: [_jsx("button", { type: "button", className: severityFilter === 'all' ? `${styles['filterBtn']} ${styles['filterBtnActive']}` : styles['filterBtn'], "aria-pressed": severityFilter === 'all', onClick: () => setSeverityFilter('all'), children: t('globalContext.list.filterAll', { count: String(reasonMatchedRows.length) }) }), _jsx("button", { type: "button", className: severityFilter === 'critical' ? `${styles['filterBtn']} ${styles['filterBtnActive']}` : styles['filterBtn'], "aria-pressed": severityFilter === 'critical', onClick: () => setSeverityFilter('critical'), children: t('globalContext.list.filterCritical', {
                                                            count: String(reasonMatchedRows.filter(r => r.healthLevel === 'critical').length),
                                                        }) }), _jsx("button", { type: "button", className: severityFilter === 'warn' ? `${styles['filterBtn']} ${styles['filterBtnActive']}` : styles['filterBtn'], "aria-pressed": severityFilter === 'warn', onClick: () => setSeverityFilter('warn'), children: t('globalContext.list.filterWarn', {
                                                            count: String(reasonMatchedRows.filter(r => r.healthLevel === 'warn').length),
                                                        }) })] }), _jsx("div", { className: styles['filterGroup'], role: "group", "aria-label": t('globalContext.sort.label'), children: REVIEW_SORTS.map(sortOption => (_jsx("button", { type: "button", className: reviewSort === sortOption ? `${styles['filterBtn']} ${styles['filterBtnActive']}` : styles['filterBtn'], "aria-pressed": reviewSort === sortOption, onClick: () => setReviewSort(sortOption), children: t(`globalContext.sort.${sortOption}`) }, sortOption))) })] }))] }), scanned === 0
                                ? _jsx("div", { className: styles['empty'], children: t('globalContext.empty.noneScanned') })
                                : abnormalTotal === 0
                                    ? _jsx("div", { className: styles['empty'], children: t('globalContext.empty.allHealthy') })
                                    : filteredRows.length === 0
                                        ? _jsx("div", { className: styles['empty'], children: t('globalContext.empty.filteredNone') })
                                        : (_jsxs(_Fragment, { children: [_jsx("div", { className: fullPage ? `${styles['rows']} ${styles['rowsExpanded']}` : styles['rows'], role: "list", "aria-label": t('globalContext.list.title'), children: visibleRows.map(row => {
                                                        const openable = canOpen(row.sessionId);
                                                        const levelLabel = row.healthLevel === 'critical'
                                                            ? t('globalContext.level.critical')
                                                            : t('globalContext.level.warn');
                                                        const levelClass = row.healthLevel === 'critical'
                                                            ? `${styles['levelBadge']} ${styles['levelCritical']}`
                                                            : `${styles['levelBadge']} ${styles['levelWarn']}`;
                                                        const occupancy = row.contextWindow > 0
                                                            ? t('globalContext.list.contextOccupancy', {
                                                                active: formatTokens(row.activeContextTokens),
                                                                window: formatTokens(row.contextWindow),
                                                                pct: pctInt(row.effectivePressure),
                                                            })
                                                            : t('globalContext.list.contextOccupancyNoWindow', {
                                                                active: formatTokens(row.activeContextTokens),
                                                                pct: pctInt(row.effectivePressure),
                                                            });
                                                        const hasLoss = row.pricingReliable && row.currency !== null && row.extraLossTotal !== null;
                                                        const structuralFallback = row.oldToolRatio !== null && row.oldToolRatio > 0
                                                            ? t('globalContext.list.oldToolShare', { pct: pctInt(row.oldToolRatio) })
                                                            : row.prefixRetention !== null
                                                                ? t('globalContext.list.cacheReuse', { pct: pctInt(row.prefixRetention) })
                                                                : `${pctInt(row.effectivePressure)}%`;
                                                        const reasonFilterVal = reasonFilterOf(row.triggerReason);
                                                        const reasonTagActive = reasonFilterVal !== null && reasonFilter === reasonFilterVal;
                                                        const reasonInteractive = onReasonFilterChange !== undefined && reasonFilterVal !== null;
                                                        const switchInteractive = onReasonFilterChange !== undefined;
                                                        const switchActive = reasonFilter === 'model-switch';
                                                        const modelDisplay = formatAbnormalRowModelDisplay(row, t);
                                                        return (_jsxs("div", { className: styles['item'], role: "listitem", "data-abnormal-session": row.sessionId, children: [_jsxs("div", { className: styles['itemMain'], children: [_jsxs("div", { className: styles['itemTop'], children: [_jsx("span", { className: levelClass, children: levelLabel }), _jsx("span", { className: styles['itemTitle'], title: row.title ?? row.sessionId, children: row.title ?? shortSessionId(row.sessionId) }), _jsx("button", { type: "button", className: [
                                                                                        styles['reasonTagBtn'],
                                                                                        reasonInteractive ? styles['reasonTagClickable'] : '',
                                                                                        reasonTagActive ? styles['reasonTagActive'] : '',
                                                                                    ].filter(Boolean).join(' '), "aria-pressed": reasonInteractive ? reasonTagActive : undefined, title: reasonCopy(row.triggerReason, row.latestCompactionPageFaults, t), "data-reason-tag": row.triggerReason, onClick: reasonInteractive
                                                                                        ? () => onReasonFilterChange(reasonTagActive ? '' : reasonFilterVal)
                                                                                        : undefined, children: reasonTagCopy(row.triggerReason, row.latestCompactionPageFaults, t) }), (row.modelSwitchCount ?? 0) > 0 && (_jsx("button", { type: "button", className: [
                                                                                        styles['reasonTagBtn'],
                                                                                        switchInteractive ? styles['reasonTagClickable'] : '',
                                                                                        switchActive ? styles['reasonTagActive'] : '',
                                                                                    ].filter(Boolean).join(' '), "aria-pressed": switchInteractive ? switchActive : undefined, title: modelDisplay.switchTitle, "data-model-switch-tag": true, onClick: switchInteractive
                                                                                        ? () => onReasonFilterChange(switchActive ? '' : 'model-switch')
                                                                                        : undefined, children: t('globalContext.list.modelSwitches', { count: String(row.modelSwitchCount) }) }))] }), _jsxs("div", { className: styles['itemMeta'], children: [_jsx("span", { children: row.cwd === undefined ? t('session.untitledDir') : dirTailOf(belongedCwdOf(row.cwd)) }), modelDisplay.modelText !== '' && (modelDisplay.hasSwitchDetails
                                                                                    ? (_jsxs("span", { className: styles['modelMetaGroup'], children: [_jsx("span", { children: "\u00B7" }), _jsx("button", { type: "button", className: styles['modelTriggerBtn'], "aria-haspopup": "dialog", title: modelDisplay.modelTitle, "data-row-model-summary": true, onClick: () => setSwitchDialogRow(row), children: modelDisplay.modelText })] }))
                                                                                    : (_jsxs("span", { className: modelDisplay.modelTitle !== undefined ? styles['modelMetaHover'] : undefined, title: modelDisplay.modelTitle, "data-row-model-summary": true, children: ["\u00B7 ", modelDisplay.modelText] }))), _jsxs("span", { children: ["\u00B7 ", occupancy] })] })] }), _jsxs("div", { className: styles['itemRight'], children: [_jsx("div", { className: styles['itemMetric'], children: hasLoss
                                                                                ? (_jsx("span", { className: [
                                                                                        styles['lossAmount'],
                                                                                        row.healthLevel === 'critical' ? styles['lossAmountCritical'] : styles['lossAmountWarn'],
                                                                                    ].join(' '), children: formatHealthAmount(row.extraLossTotal, row.currency) }))
                                                                                : (_jsxs(_Fragment, { children: [_jsx("span", { className: styles['unpricedMetric'], children: structuralFallback }), _jsx("span", { className: styles['metricSub'], children: t('globalContext.list.unpricedTag') })] })) }), openable && (_jsx("button", { type: "button", className: styles['openBtn'], onClick: () => onSessionOpen?.(row.sessionId), children: t('globalContext.list.openSession') }))] })] }, row.sessionId));
                                                    }) }), totalPages > 1 && (_jsxs("nav", { className: styles['pagination'], "aria-label": t('globalContext.list.paginationAria'), children: [_jsx("span", { className: styles['paginationInfo'], children: t('globalContext.list.rangeSummary', {
                                                                from: rangeFrom.toLocaleString(),
                                                                to: rangeTo.toLocaleString(),
                                                                total: filteredRows.length.toLocaleString(),
                                                            }) }), _jsxs("div", { className: styles['paginationControls'], children: [_jsx("button", { type: "button", className: styles['pageBtn'], disabled: currentPage <= 1, onClick: () => goToPage(currentPage - 1), children: t('globalContext.list.prevPage') }), pageItems.map(item => (typeof item === 'number'
                                                                    ? (_jsx("button", { type: "button", className: item === currentPage ? `${styles['pageBtn']} ${styles['pageBtnActive']}` : styles['pageBtn'], "aria-label": t('globalContext.list.pageLabel', { page: String(item) }), "aria-current": item === currentPage ? 'page' : undefined, onClick: () => goToPage(item), children: item }, item))
                                                                    : (_jsx("span", { className: styles['pageEllipsis'], "aria-hidden": "true", children: "\u2026" }, item)))), _jsx("button", { type: "button", className: styles['pageBtn'], disabled: currentPage >= totalPages, onClick: () => goToPage(currentPage + 1), children: t('globalContext.list.nextPage') })] })] }))] }))] }), showAdvisories && overview?.advisories !== undefined && (_jsx(GlobalAdvisorySection, { advisories: overview.advisories, compact: compact, canOpen: canOpen, onSessionOpen: onSessionOpen, t: t }))] }), (() => {
                const showImageCompression = overview?.imageCompressions !== undefined
                    && (!compact || (overview.imageCompressions.compressedCount + overview.imageCompressions.reusedCount) > 0);
                const showToolAttribution = overview?.toolAttribution !== undefined
                    && (!compact || overview.toolAttribution.totalCalls > 0 || overview.toolAttribution.rereadTokens > 0);
                if (!showImageCompression && !showToolAttribution)
                    return null;
                const gridClass = showImageCompression && showToolAttribution
                    ? styles['detailGrid']
                    : `${styles['detailGrid']} ${styles['detailGridSingle']}`;
                return (_jsxs("div", { className: gridClass, "data-global-tool-attribution-row": true, children: [showImageCompression && overview?.imageCompressions !== undefined && (_jsx(GlobalImageCompressionSection, { overview: overview.imageCompressions, compact: compact, t: t })), showToolAttribution && overview?.toolAttribution !== undefined && (_jsx("section", { className: `${surface['surface']} ${styles['card']}`, "data-global-tool-attribution-section": true, children: _jsx(ToolAttributionPanel, { variant: "global", currency: overview.toolAttribution.currency, items: overview.toolAttribution.items, rereadTokens: overview.toolAttribution.rereadTokens, ...(overview.toolAttribution.schemaTokensBySource !== undefined
                                    ? { schemaTokensBySource: overview.toolAttribution.schemaTokensBySource }
                                    : {}), ...(overview.toolAttribution.sourceTopSessions !== undefined
                                    ? { sourceTopSessions: overview.toolAttribution.sourceTopSessions }
                                    : {}), ...(sessionListed !== undefined ? { sessionListed } : {}), ...(onSessionOpen !== undefined ? { onSessionOpen } : {}), t: t }) }))] }));
            })(), switchDialogRow !== null && (_jsx(ModelSwitchTrailDialog, { row: switchDialogRow, onClose: () => setSwitchDialogRow(null), t: t }))] }));
}
//# sourceMappingURL=GlobalContextHealthPanel.js.map