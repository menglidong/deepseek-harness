import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Second-level context composition UI (pure presentation on top of the
 * `composition.breakdown` contract):
 * - {@link LastStaticShiftBanner}: one-line explanation of the latest
 *   significant static-base / large-injection change;
 * - {@link ContextCompositionDetailPanel}: single-surface two-column breakdown
 *   separated by a 1px hairline — fixed startup overhead on the left (system
 *   prompt, tool-schema origin mix bar, top heaviest tools) and dynamic session
 *   content on the right (largest-first, aligned numeric columns, micro bars).
 *
 * Rows that carry concrete metadata lists (system prompt sections, tool origin
 * groups, loaded instruction paths, skill names, snapshot sections) open a
 * lightweight portal popover on click — never on hover — so the main panel
 * stays uncluttered while every item remains inspectable.
 *
 * @module token-usage/client/ContextCompositionBreakdown
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useFloatingOverlay } from "./use-floating-overlay.js";
import { formatTokens } from "./format.js";
import styles from './ContextHealthCard.module.css';
/** Window-share threshold from which the fixed-overhead header appends a window-share tag. */
const NOTABLE_FIXED_WINDOW_RATIO = 0.10;
/** Upper bound of merged all-tools entries shown in the top-level "Tool definitions" popover. */
const MAX_ALL_TOOLS_POPOVER_ENTRIES = 120;
/**
 * Share of `tokens` in `total` as display text. An empty or non-finite
 * denominator yields `0%`, so a cold session never renders `NaN` / `Infinity`.
 */
function sharePct(tokens, total) {
    if (!(total > 0) || !Number.isFinite(tokens) || !Number.isFinite(total))
        return '0%';
    const pct = (tokens / total) * 100;
    if (!Number.isFinite(pct))
        return '0%';
    const text = pct.toFixed(1);
    return `${text.endsWith('.0') ? text.slice(0, -2) : text}%`;
}
/** Numeric ratio (`0..1`) with safe guards against zero or non-finite inputs. */
function safeRatio(tokens, total) {
    if (!(total > 0) || !Number.isFinite(tokens) || !Number.isFinite(total))
        return 0;
    return Math.min(1, Math.max(0, tokens / total));
}
/** Micro bar width (`0%`..`100%`) of `tokens` in `total`; `0%` for an empty denominator. */
function barWidth(tokens, total) {
    return `${(safeRatio(tokens, total) * 100).toFixed(2)}%`;
}
/** Token delta with an explicit sign; negative deltas use the typographic minus (U+2212). */
function formatSignedTokens(delta) {
    if (delta > 0)
        return `+${formatTokens(delta)}`;
    if (delta < 0)
        return `−${formatTokens(Math.abs(delta))}`;
    return '0';
}
/** Tool-count delta with an explicit sign (`+14` / `−6` / `0`). */
function formatSignedCount(delta) {
    if (delta > 0)
        return `+${String(delta)}`;
    if (delta < 0)
        return `−${String(Math.abs(delta))}`;
    return '0';
}
/** Origin-group display name; the three `ToolDefGroupKind` values are exhaustively mapped. */
function groupLabelOf(group, t) {
    switch (group.kind) {
        case 'builtin':
            return t('contextHealth.breakdown.groupBuiltin');
        case 'mcp':
            return group.serverName !== undefined && group.serverName !== ''
                ? t('contextHealth.breakdown.groupMcp', { server: group.serverName })
                : t('contextHealth.breakdown.groupMcpUnknown');
        case 'plugin':
            return t('contextHealth.breakdown.groupPlugin');
        default: {
            const neverKind = group.kind;
            return neverKind;
        }
    }
}
/** Display name of one injected-context category; all six categories are exhaustively mapped. */
function injectedCategoryLabelOf(category, t) {
    switch (category) {
        case 'agent-instructions':
            return t('contextHealth.breakdown.injected.agent-instructions');
        case 'skill-catalog':
            return t('contextHealth.breakdown.injected.skill-catalog');
        case 'skill-invocation':
            return t('contextHealth.breakdown.injected.skill-invocation');
        case 'runtime-snapshot':
            return t('contextHealth.breakdown.injected.runtime-snapshot');
        case 'developer':
            return t('contextHealth.breakdown.injected.developer');
        case 'notice-and-other':
            return t('contextHealth.breakdown.injected.notice-and-other');
        default: {
            const neverCategory = category;
            return neverCategory;
        }
    }
}
/** Max items previewed inline inside {@link LastStaticShiftBanner}. */
const MAX_INLINE_SHIFT_ITEMS = 2;
/** Max characters per item label in the inline shift banner preview (full text lives in popover). */
const MAX_INLINE_SHIFT_LABEL_CHARS = 36;
function shiftActionSymbol(action) {
    switch (action) {
        case 'add': return '+';
        case 'remove': return '−';
        case 'update': return '~';
        default: {
            const neverAction = action;
            return neverAction;
        }
    }
}
function shiftActionLabel(action, t) {
    switch (action) {
        case 'add': return t('contextHealth.shift.action.add');
        case 'remove': return t('contextHealth.shift.action.remove');
        case 'update': return t('contextHealth.shift.action.update');
        default: {
            const neverAction = action;
            return neverAction;
        }
    }
}
function shiftDetailTitleOf(reason, t) {
    switch (reason) {
        case 'tools-changed': return t('contextHealth.shift.detailTitle.toolsChanged');
        case 'system-changed': return t('contextHealth.shift.detailTitle.systemChanged');
        case 'skill-injected': return t('contextHealth.shift.detailTitle.skillInjected');
        case 'skill-catalog-changed': return t('contextHealth.shift.detailTitle.skillCatalogChanged');
        case 'instructions-changed': return t('contextHealth.shift.detailTitle.instructionsChanged');
        case 'compaction': return t('contextHealth.shift.detailTitle.compaction');
        default: {
            const neverReason = reason;
            return neverReason;
        }
    }
}
function shortenInlineLabel(label) {
    if (label.length <= MAX_INLINE_SHIFT_LABEL_CHARS)
        return label;
    const normalized = label.replace(/\\/g, '/');
    if (normalized.includes('/')) {
        const parts = normalized.split('/').filter(Boolean);
        if (parts.length >= 2) {
            const tail = `…/${parts.slice(-2).join('/')}`;
            if (tail.length <= MAX_INLINE_SHIFT_LABEL_CHARS)
                return tail;
        }
        const last = parts[parts.length - 1];
        if (last !== undefined && last.length + 2 <= MAX_INLINE_SHIFT_LABEL_CHARS) {
            return `…/${last}`;
        }
    }
    return `${label.slice(0, MAX_INLINE_SHIFT_LABEL_CHARS - 1)}…`;
}
function formatInlineShiftItems(items, totalItemCount, t, withActionPrefix) {
    const preview = items.slice(0, MAX_INLINE_SHIFT_ITEMS).map((item) => {
        const label = shortenInlineLabel(item.label);
        return withActionPrefix ? `${shiftActionSymbol(item.action)}${label}` : label;
    });
    const total = Math.max(items.length, totalItemCount ?? items.length);
    const extra = total - preview.length;
    if (extra > 0) {
        return `${preview.join(', ')} ${t('contextHealth.shift.moreItems', { count: String(extra) })}`;
    }
    return preview.join(', ');
}
/**
 * Click-triggered popover showing every concrete added/removed/updated item
 * inside a {@link ContextStaticShift}. Shares the visual language and dismissal
 * semantics of {@link DetailPopover}.
 */
function ShiftDetailPopover(props) {
    const { anchor, shift, popoverId, onClose, t } = props;
    const items = shift.items ?? [];
    const popoverRef = useRef(null);
    const overlay = useFloatingOverlay({
        open: true,
        anchor,
        panelRef: popoverRef,
        preferredSide: 'bottom',
        align: 'start',
        gap: 6,
        margin: 12,
        estimatedWidth: 380,
        estimatedHeight: 240,
        constrainHeight: true,
        onOutsideScroll: 'reposition',
        dismissOnOutsidePointer: true,
        restoreFocusOnDismiss: true,
        onDismiss: onClose,
        layoutDeps: [shift.seq, items.length],
    });
    const title = shiftDetailTitleOf(shift.reason, t);
    const totalCount = Math.max(items.length, shift.totalItemCount ?? items.length);
    const omittedCount = Math.max(0, totalCount - items.length);
    const hasDeltas = items.some(item => item.deltaTokens !== undefined);
    const actionClass = (action) => {
        if (action === 'add')
            return styles['shiftActionAdd'] ?? '';
        if (action === 'remove')
            return styles['shiftActionRemove'] ?? '';
        return styles['shiftActionUpdate'] ?? '';
    };
    const dialog = (_jsxs("div", { ref: popoverRef, id: popoverId, role: "dialog", "aria-label": title, className: styles['detailPopover'], style: {
            left: `${overlay.left}px`,
            top: `${overlay.top}px`,
            ...(overlay.maxHeight !== undefined ? { maxHeight: `${overlay.maxHeight}px` } : {}),
        }, children: [_jsxs("div", { className: styles['detailPopHead'], children: [_jsxs("div", { className: styles['detailPopTitleGroup'], children: [_jsx("span", { className: styles['detailPopTitle'], children: title }), _jsx("span", { className: styles['detailPopMeta'], children: `· ${t('contextHealth.breakdown.popoverCount', { count: String(totalCount) })}` })] }), _jsxs("div", { className: styles['detailPopHeadRight'], children: [_jsx("span", { className: styles['detailPopTotal'], children: formatSignedTokens(shift.deltaTokens) }), _jsx("button", { type: "button", className: styles['detailPopClose'], "aria-label": t('contextHealth.breakdown.popoverClose'), onClick: overlay.dismissWithFocus, children: "\u00D7" })] })] }), _jsx("div", { className: styles['detailPopList'], children: items.map((item, idx) => (_jsxs("div", { className: hasDeltas ? styles['detailPopRowDelta'] : styles['detailPopRowPlain'], children: [_jsx("span", { className: `${styles['shiftActionBadge'] ?? ''} ${actionClass(item.action)}`, title: shiftActionLabel(item.action, t), "aria-label": shiftActionLabel(item.action, t), children: shiftActionSymbol(item.action) }), _jsx("span", { className: `${styles['detailPopLabel'] ?? ''} ${styles['detailPopMono'] ?? ''}`, title: item.label, children: item.label }), hasDeltas && (_jsx("span", { className: styles['bdSubNumCol'], children: item.deltaTokens !== undefined ? formatSignedTokens(item.deltaTokens) : '—' }))] }, `${item.action}-${item.label}-${String(idx)}`))) }), omittedCount > 0 && (_jsx("div", { className: styles['detailPopFoot'], children: t('contextHealth.breakdown.popoverOmitted', { count: String(omittedCount) }) }))] }));
    return overlay.portalTarget !== null ? createPortal(dialog, overlay.portalTarget) : dialog;
}
/**
 * One-line explanation of the latest significant static-base or live-injection
 * change. Rendered independently of the detail panel's fold state, right below
 * the main legend. When concrete changed items are available, previews them
 * inline and opens a click-triggered detail popover for the full list.
 */
export function LastStaticShiftBanner(props) {
    const { shift, t } = props;
    const popoverId = useId();
    const [openAnchor, setOpenAnchor] = useState(null);
    const items = shift.items;
    const hasItems = items !== undefined && items.length > 0;
    useEffect(() => {
        setOpenAnchor(null);
    }, [shift.seq, shift.reason]);
    const tokenDelta = formatSignedTokens(shift.deltaTokens);
    const countDelta = shift.toolCountDelta;
    let text;
    let inlineDetail;
    switch (shift.reason) {
        case 'tools-changed':
            text = countDelta !== undefined && countDelta !== 0
                ? t('contextHealth.shift.toolsChangedWithCount', {
                    countDelta: formatSignedCount(countDelta),
                    tokenDelta,
                })
                : t('contextHealth.shift.toolsChanged', { tokenDelta });
            if (hasItems)
                inlineDetail = formatInlineShiftItems(items, shift.totalItemCount, t, true);
            break;
        case 'system-changed':
            text = t('contextHealth.shift.systemChanged', { tokenDelta });
            if (hasItems)
                inlineDetail = formatInlineShiftItems(items, shift.totalItemCount, t, true);
            break;
        case 'skill-injected':
            text = hasItems
                ? t('contextHealth.shift.skillInjectedNamed', {
                    names: formatInlineShiftItems(items, shift.totalItemCount, t, false),
                    tokenDelta,
                })
                : t('contextHealth.shift.skillInjected', { tokenDelta });
            break;
        case 'skill-catalog-changed':
            text = t('contextHealth.shift.skillCatalogChanged', { tokenDelta });
            if (hasItems)
                inlineDetail = formatInlineShiftItems(items, shift.totalItemCount, t, true);
            break;
        case 'instructions-changed':
            text = t('contextHealth.shift.instructionsChanged', { tokenDelta });
            if (hasItems)
                inlineDetail = formatInlineShiftItems(items, shift.totalItemCount, t, true);
            break;
        case 'compaction':
            text = t('contextHealth.shift.compaction', { tokenDelta });
            break;
        default: {
            const neverReason = shift.reason;
            text = neverReason;
        }
    }
    const toneClass = shift.deltaTokens > 0
        ? (styles['shiftBannerGrow'] ?? '')
        : (styles['shiftBannerNeutral'] ?? '');
    const isOpen = hasItems && openAnchor !== null;
    const body = (_jsxs(_Fragment, { children: [_jsx("span", { className: styles['shiftDot'], "aria-hidden": "true" }), _jsxs("span", { className: styles['shiftText'], children: [text, inlineDetail !== undefined && (_jsxs(_Fragment, { children: [' · ', _jsx("span", { className: styles['shiftDetailSummary'], children: inlineDetail })] }))] }), hasItems && (_jsx("span", { className: `${styles['shiftChevron'] ?? ''} ${isOpen ? (styles['shiftChevronOpen'] ?? '') : ''}`, "aria-hidden": "true", children: "\u203A" }))] }));
    if (!hasItems) {
        return (_jsx("div", { className: `${styles['shiftBanner'] ?? ''} ${toneClass}`, children: body }));
    }
    return (_jsxs(_Fragment, { children: [_jsx("button", { type: "button", className: `${styles['shiftBanner'] ?? ''} ${styles['shiftBannerInteractive'] ?? ''} ${toneClass}`, "aria-expanded": isOpen, "aria-haspopup": "dialog", "aria-controls": isOpen ? popoverId : undefined, onClick: (event) => {
                    const el = event.currentTarget;
                    setOpenAnchor(prev => (prev !== null ? null : el));
                }, children: body }), isOpen && (_jsx(ShiftDetailPopover, { anchor: openAnchor, shift: shift, popoverId: popoverId, onClose: () => setOpenAnchor(null), t: t }))] }));
}
/**
 * Compact click-triggered detail popover (portal-mounted, viewport-clamped).
 * Dismissed via Escape, outside pointerdown, close button, or re-clicking its
 * trigger row. Never opens on hover so scanning the panel stays quiet.
 */
function DetailPopover(props) {
    const { anchor, payload, popoverId, onClose, t } = props;
    const popoverRef = useRef(null);
    const overlay = useFloatingOverlay({
        open: true,
        anchor,
        panelRef: popoverRef,
        preferredSide: 'bottom',
        align: 'start',
        gap: 6,
        margin: 12,
        estimatedWidth: 360,
        estimatedHeight: 240,
        constrainHeight: true,
        onOutsideScroll: 'reposition',
        dismissOnOutsidePointer: true,
        restoreFocusOnDismiss: true,
        onDismiss: onClose,
        layoutDeps: [payload.id, payload.entries.length],
    });
    const hasTokens = payload.entries.some(entry => entry.tokens !== undefined);
    const omittedCount = payload.totalCount !== undefined && payload.totalCount > payload.entries.length
        ? payload.totalCount - payload.entries.length
        : 0;
    const dialog = (_jsxs("div", { ref: popoverRef, id: popoverId, role: "dialog", "aria-label": payload.title, className: styles['detailPopover'], style: {
            left: `${overlay.left}px`,
            top: `${overlay.top}px`,
            ...(overlay.maxHeight !== undefined ? { maxHeight: `${overlay.maxHeight}px` } : {}),
        }, children: [_jsxs("div", { className: styles['detailPopHead'], children: [_jsxs("div", { className: styles['detailPopTitleGroup'], children: [_jsx("span", { className: styles['detailPopTitle'], children: payload.title }), payload.meta !== undefined && (_jsx("span", { className: styles['detailPopMeta'], children: `· ${payload.meta}` }))] }), _jsxs("div", { className: styles['detailPopHeadRight'], children: [_jsx("span", { className: styles['detailPopTotal'], children: formatTokens(payload.totalTokens) }), _jsx("button", { type: "button", className: styles['detailPopClose'], "aria-label": t('contextHealth.breakdown.popoverClose'), onClick: overlay.dismissWithFocus, children: "\u00D7" })] })] }), _jsx("div", { className: styles['detailPopList'], children: payload.entries.map((entry, idx) => (_jsxs("div", { className: hasTokens ? styles['detailPopRowWeighted'] : styles['detailPopRowPlain'], children: [_jsx("span", { className: styles['detailPopRank'], children: idx + 1 }), _jsx("span", { className: `${styles['detailPopLabel'] ?? ''} ${payload.mono ? (styles['detailPopMono'] ?? '') : ''}`, title: entry.label, children: entry.label }), hasTokens && (_jsxs(_Fragment, { children: [_jsx("span", { className: styles['bdSubNumCol'], children: entry.tokens !== undefined ? formatTokens(entry.tokens) : '—' }), _jsx("span", { className: styles['bdPctCol'], children: entry.tokens !== undefined ? sharePct(entry.tokens, payload.totalTokens) : '' })] }))] }, `${entry.label}-${String(idx)}`))) }), omittedCount > 0 && (_jsx("div", { className: styles['detailPopFoot'], children: t('contextHealth.breakdown.popoverOmitted', { count: String(omittedCount) }) }))] }));
    return overlay.portalTarget !== null ? createPortal(dialog, overlay.portalTarget) : dialog;
}
/** One primary row aligned to the shared right numeric grid (`[56px bar] [48px tokens] [44px pct]`). */
function PrimaryRow(props) {
    const { dotClass, label, meta, tokens, activeTokens, onToggleDetail, detailOpen, detailControls, children, } = props;
    const hasTokens = tokens > 0;
    const interactive = onToggleDetail !== undefined;
    const inner = (_jsxs(_Fragment, { children: [_jsxs("div", { className: styles['bdNameCell'], children: [_jsx("span", { className: `${styles['bdDot'] ?? ''} ${dotClass}`, "aria-hidden": "true" }), _jsx("span", { className: styles['bdLabel'], children: label }), meta !== undefined && (_jsx("span", { className: styles['bdInlineMeta'], children: `· ${meta}` })), interactive && (_jsx("span", { className: `${styles['bdChevron'] ?? ''} ${detailOpen === true ? (styles['bdChevronOpen'] ?? '') : ''}`, "aria-hidden": "true", children: "\u203A" }))] }), _jsx("span", { className: styles['bdMiniBar'], "aria-hidden": "true", children: _jsx("span", { className: `${styles['bdMiniBarFill'] ?? ''} ${dotClass} ${hasTokens ? (styles['bdMiniBarNonZero'] ?? '') : ''}`, style: { width: barWidth(tokens, activeTokens) } }) }), _jsx("span", { className: styles['bdNumCol'], children: formatTokens(tokens) }), _jsx("span", { className: styles['bdPctCol'], children: sharePct(tokens, activeTokens) })] }));
    return (_jsxs("div", { className: styles['bdGroup'], children: [interactive ? (_jsx("button", { type: "button", className: `${styles['bdPrimaryRow'] ?? ''} ${styles['bdRowBtn'] ?? ''} ${detailOpen === true ? (styles['bdRowActive'] ?? '') : ''}`, "aria-expanded": detailOpen === true, "aria-haspopup": "dialog", "aria-controls": detailOpen === true ? detailControls : undefined, onClick: event => onToggleDetail(event.currentTarget), children: inner })) : (_jsx("div", { className: styles['bdPrimaryRow'], children: inner })), children] }));
}
/**
 * Single-surface two-column composition breakdown panel:
 * - Left column: fixed startup overhead (system prompt + tool definition
 *   origin mix bar + top heaviest tools exposed immediately).
 * - Right column: dynamic session content ordered largest-first so the real
 *   context drivers lead visually, with aligned numeric columns and subtle
 *   tree hairlines for sub-items.
 * - Any row with concrete metadata entries opens a compact click popover.
 */
export function ContextCompositionDetailPanel(props) {
    const { composition, breakdown, staleCount, staleTokens, highlightColumn, onOpenStale, t } = props;
    const { buckets } = composition;
    const { fixed, dynamic } = breakdown;
    const activeTokens = composition.activeTokens;
    const windowTokens = composition.contextWindow;
    const tools = fixed.tools;
    const popoverId = useId();
    // The parent keys this panel by `sessionId`, so session switches dismiss any open popover.
    const [openPopover, setOpenPopover] = useState(null);
    const closePopover = useCallback(() => {
        setOpenPopover(null);
    }, []);
    const togglePopover = useCallback((id, anchor) => {
        setOpenPopover(prev => (prev?.id === id ? null : { id, anchor }));
    }, []);
    const fixedTotal = fixed.system.tokens + tools.tokens;
    const fixedWindowRatio = safeRatio(fixedTotal, windowTokens);
    const dynamicTotal = buckets.conversationAndInjectedTokens
        + buckets.activeReasoningTokens
        + buckets.toolCallsAndResultsTokens;
    const injectedNodeCount = dynamic.injectedByCategory.reduce((sum, item) => sum + item.count, 0);
    const skillCatalogTokens = fixed.system.skillCatalogTokens;
    const showSkillCatalog = skillCatalogTokens !== undefined && skillCatalogTokens > 0;
    const showSummary = dynamic.summaryCount > 0 || dynamic.summaryTokens > 0;
    // Build the live popover lookup map from the current snapshot so open popovers
    // reflect fresh data without freezing stale arrays in component state.
    const popovers = new Map();
    if (fixed.system.sections !== undefined && fixed.system.sections.length > 0) {
        popovers.set('system', {
            id: 'system',
            title: t('contextHealth.bar.systemPrompt'),
            meta: t('contextHealth.breakdown.popoverCount', { count: String(fixed.system.sections.length) }),
            totalTokens: fixed.system.tokens,
            entries: fixed.system.sections,
            mono: true,
        });
    }
    const allGroupTools = [];
    for (const group of tools.groups) {
        if (group.tools !== undefined && group.tools.length > 0) {
            allGroupTools.push(...group.tools);
            const id = `tool-group:${group.id}`;
            popovers.set(id, {
                id,
                title: groupLabelOf(group, t),
                meta: t('contextHealth.breakdown.groupCount', { count: String(group.count) }),
                totalTokens: group.tokens,
                totalCount: group.count,
                entries: group.tools,
                mono: true,
            });
        }
    }
    if (allGroupTools.length > 0) {
        const sortedAllTools = allGroupTools
            .sort((left, right) => ((right.tokens ?? 0) - (left.tokens ?? 0))
            || (left.label < right.label ? -1 : left.label > right.label ? 1 : 0))
            .slice(0, MAX_ALL_TOOLS_POPOVER_ENTRIES);
        popovers.set('tools-all', {
            id: 'tools-all',
            title: t('contextHealth.breakdown.toolsDefTitle'),
            meta: t('contextHealth.breakdown.toolCount', { count: String(tools.totalCount) }),
            totalTokens: tools.tokens,
            totalCount: tools.totalCount,
            entries: sortedAllTools,
            mono: true,
        });
    }
    for (const item of dynamic.injectedByCategory) {
        if (item.entries !== undefined && item.entries.length > 0) {
            const id = `injected:${item.category}`;
            popovers.set(id, {
                id,
                title: injectedCategoryLabelOf(item.category, t),
                meta: t('contextHealth.breakdown.popoverCount', { count: String(item.entries.length) }),
                totalTokens: item.tokens,
                entries: item.entries,
                mono: true,
            });
        }
    }
    const activePopoverPayload = openPopover !== null ? popovers.get(openPopover.id) : undefined;
    const dynamicEntries = [
        {
            key: 'tools',
            order: 0,
            tokens: buckets.toolCallsAndResultsTokens,
            render: () => (_jsx(PrimaryRow, { dotClass: styles['segTools'] ?? '', label: t('contextHealth.bar.tools'), tokens: buckets.toolCallsAndResultsTokens, activeTokens: activeTokens, children: staleCount > 0 && onOpenStale !== undefined && (_jsx("div", { className: styles['bdTree'], children: _jsxs("button", { type: "button", className: styles['staleLinkRow'], onClick: onOpenStale, children: [_jsx("span", { className: styles['staleLinkDot'], "aria-hidden": "true" }), _jsx("span", { className: styles['staleLinkLabel'], children: t('contextHealth.breakdown.staleLink', {
                                    count: String(staleCount),
                                    tokens: formatTokens(staleTokens),
                                }) }), _jsx("span", { className: styles['staleLinkArrow'], "aria-hidden": "true", children: "\u2193" })] }) })) }, "tools")),
        },
        {
            key: 'conversation',
            order: 2,
            tokens: dynamic.conversationTokens,
            render: () => (_jsx(PrimaryRow, { dotClass: styles['segChat'] ?? '', label: t('contextHealth.breakdown.conversation'), tokens: dynamic.conversationTokens, activeTokens: activeTokens }, "conversation")),
        },
        {
            key: 'injected',
            order: 3,
            tokens: dynamic.injectedTokens,
            render: () => (_jsx(PrimaryRow, { dotClass: styles['segInjected'] ?? '', label: t('contextHealth.breakdown.injected'), ...(injectedNodeCount > 0
                    ? { meta: t('contextHealth.breakdown.injectedCount', { count: String(injectedNodeCount) }) }
                    : {}), tokens: dynamic.injectedTokens, activeTokens: activeTokens, children: dynamic.injectedByCategory.length > 0 && (_jsx("div", { className: styles['bdTree'], children: dynamic.injectedByCategory.map((item) => {
                        const detailId = `injected:${item.category}`;
                        const hasDetail = popovers.has(detailId);
                        const isOpen = openPopover?.id === detailId;
                        const rowContent = (_jsxs(_Fragment, { children: [_jsxs("div", { className: styles['bdSubNameCell'], children: [_jsx("span", { className: styles['bdSubLabel'], children: injectedCategoryLabelOf(item.category, t) }), _jsx("span", { className: styles['bdInlineMeta'], children: `· ${t('contextHealth.breakdown.itemCount', { count: String(item.count) })}` }), hasDetail && (_jsx("span", { className: `${styles['bdChevron'] ?? ''} ${isOpen ? (styles['bdChevronOpen'] ?? '') : ''}`, "aria-hidden": "true", children: "\u203A" }))] }), _jsx("span", { className: styles['bdSubNumCol'], children: formatTokens(item.tokens) }), _jsx("span", { className: styles['bdPctCol'], children: sharePct(item.tokens, activeTokens) })] }));
                        return hasDetail ? (_jsx("button", { type: "button", className: `${styles['bdSubRow'] ?? ''} ${styles['bdRowBtn'] ?? ''} ${isOpen ? (styles['bdRowActive'] ?? '') : ''}`, "aria-expanded": isOpen, "aria-haspopup": "dialog", "aria-controls": isOpen ? popoverId : undefined, onClick: event => togglePopover(detailId, event.currentTarget), children: rowContent }, item.category)) : (_jsx("div", { className: styles['bdSubRow'], children: rowContent }, item.category));
                    }) })) }, "injected")),
        },
    ];
    if (buckets.activeReasoningTokens > 0) {
        dynamicEntries.push({
            key: 'reasoning',
            order: 1,
            tokens: buckets.activeReasoningTokens,
            render: () => (_jsx(PrimaryRow, { dotClass: styles['segReasoning'] ?? '', label: t('contextHealth.bar.reasoning'), tokens: buckets.activeReasoningTokens, activeTokens: activeTokens }, "reasoning")),
        });
    }
    if (showSummary) {
        dynamicEntries.push({
            key: 'summary',
            order: 4,
            tokens: dynamic.summaryTokens,
            render: () => (_jsx(PrimaryRow, { dotClass: styles['segSummary'] ?? '', label: t('contextHealth.breakdown.summary'), ...(dynamic.summaryCount > 0
                    ? { meta: t('contextHealth.breakdown.summaryCount', { count: String(dynamic.summaryCount) }) }
                    : {}), tokens: dynamic.summaryTokens, activeTokens: activeTokens }, "summary")),
        });
    }
    dynamicEntries.sort((left, right) => (right.tokens - left.tokens) || (left.order - right.order));
    const systemHasDetail = popovers.has('system');
    const systemDetailOpen = openPopover?.id === 'system';
    const allToolsHasDetail = popovers.has('tools-all');
    const allToolsDetailOpen = openPopover?.id === 'tools-all';
    return (_jsxs("div", { className: styles['breakdownPanel'], role: "group", "aria-label": t('contextHealth.breakdown.title'), children: [_jsxs("div", { className: styles['breakdownHeader'], children: [_jsx("span", { className: styles['breakdownTitle'], children: t('contextHealth.breakdown.title') }), _jsx("span", { className: styles['estimateTag'], children: t('contextHealth.breakdown.estimateTag') })] }), _jsxs("div", { className: styles['breakdownGrid'], children: [_jsxs("div", { className: `${styles['breakdownPane'] ?? ''} ${highlightColumn === 'fixed' ? (styles['breakdownPaneHighlight'] ?? '') : ''}`, children: [_jsxs("div", { className: styles['paneHead'], children: [_jsxs("div", { className: styles['paneHeadLeft'], children: [_jsx("span", { className: styles['paneTitle'], children: t('contextHealth.breakdown.fixedTitle') }), fixedWindowRatio >= NOTABLE_FIXED_WINDOW_RATIO && (_jsx("span", { className: styles['paneWindowTag'], children: t('contextHealth.breakdown.fixedWindowTag', { pct: sharePct(fixedTotal, windowTokens) }) }))] }), _jsx("span", { className: styles['bdNumCol'], children: formatTokens(fixedTotal) }), _jsx("span", { className: styles['bdPctCol'], children: sharePct(fixedTotal, activeTokens) })] }), _jsx(PrimaryRow, { dotClass: styles['segSystemPrompt'] ?? '', label: t('contextHealth.bar.systemPrompt'), ...(fixed.system.sections !== undefined && fixed.system.sections.length > 0
                                    ? { meta: t('contextHealth.breakdown.sectionCount', { count: String(fixed.system.sections.length) }) }
                                    : {}), tokens: fixed.system.tokens, activeTokens: activeTokens, ...(systemHasDetail
                                    ? {
                                        onToggleDetail: (anchor) => togglePopover('system', anchor),
                                        detailOpen: systemDetailOpen,
                                        detailControls: popoverId,
                                    }
                                    : {}), children: showSkillCatalog && (_jsx("div", { className: styles['bdTree'], children: _jsx("div", { className: styles['bdNoteLine'], children: t('contextHealth.breakdown.systemSkillCatalog', {
                                            tokens: formatTokens(skillCatalogTokens),
                                        }) }) })) }), _jsx(PrimaryRow, { dotClass: styles['segToolsDef'] ?? '', label: t('contextHealth.breakdown.toolsDefTitle'), ...(tools.totalCount > 0
                                    ? { meta: t('contextHealth.breakdown.toolCount', { count: String(tools.totalCount) }) }
                                    : {}), tokens: tools.tokens, activeTokens: activeTokens, ...(allToolsHasDetail
                                    ? {
                                        onToggleDetail: (anchor) => togglePopover('tools-all', anchor),
                                        detailOpen: allToolsDetailOpen,
                                        detailControls: popoverId,
                                    }
                                    : {}), children: _jsx("div", { className: styles['bdTree'], children: tools.groups.length > 0 ? (_jsxs(_Fragment, { children: [_jsxs("div", { className: styles['bdSubSectionHead'], children: [_jsx("span", { children: t('contextHealth.breakdown.toolGroupsLabel') }), _jsx("span", { children: t('contextHealth.breakdown.toolShareBasis') })] }), _jsx("div", { className: styles['bdSubRows'], children: tools.groups.map((group) => {
                                                    const detailId = `tool-group:${group.id}`;
                                                    const hasDetail = popovers.has(detailId);
                                                    const isOpen = openPopover?.id === detailId;
                                                    const rowContent = (_jsxs(_Fragment, { children: [_jsxs("div", { className: styles['bdSubNameCell'], children: [_jsx("span", { className: styles['bdSubLabel'], children: groupLabelOf(group, t) }), _jsx("span", { className: styles['bdInlineMeta'], children: `· ${t('contextHealth.breakdown.groupCount', { count: String(group.count) })}` }), hasDetail && (_jsx("span", { className: `${styles['bdChevron'] ?? ''} ${isOpen ? (styles['bdChevronOpen'] ?? '') : ''}`, "aria-hidden": "true", children: "\u203A" }))] }), _jsx("span", { className: styles['bdSubNumCol'], children: formatTokens(group.tokens) }), _jsx("span", { className: styles['bdPctCol'], children: sharePct(group.tokens, tools.tokens) })] }));
                                                    return hasDetail ? (_jsx("button", { type: "button", className: `${styles['bdSubRow'] ?? ''} ${styles['bdRowBtn'] ?? ''} ${isOpen ? (styles['bdRowActive'] ?? '') : ''}`, "aria-expanded": isOpen, "aria-haspopup": "dialog", "aria-controls": isOpen ? popoverId : undefined, onClick: event => togglePopover(detailId, event.currentTarget), children: rowContent }, group.id)) : (_jsx("div", { className: styles['bdSubRow'], children: rowContent }, group.id));
                                                }) })] })) : (_jsx("div", { className: styles['bdNoteLine'], children: tools.tokens > 0
                                            ? t('contextHealth.breakdown.toolsListUnavailable')
                                            : t('contextHealth.breakdown.toolsEmpty') })) }) })] }), _jsxs("div", { className: `${styles['breakdownPane'] ?? ''} ${styles['breakdownPaneRight'] ?? ''} ${highlightColumn === 'dynamic' ? (styles['breakdownPaneHighlight'] ?? '') : ''}`, children: [_jsxs("div", { className: styles['paneHead'], children: [_jsx("div", { className: styles['paneHeadLeft'], children: _jsx("span", { className: styles['paneTitle'], children: t('contextHealth.breakdown.dynamicTitle') }) }), _jsx("span", { className: styles['bdNumCol'], children: formatTokens(dynamicTotal) }), _jsx("span", { className: styles['bdPctCol'], children: sharePct(dynamicTotal, activeTokens) })] }), dynamicEntries.map(entry => entry.render())] })] }), openPopover !== null && activePopoverPayload !== undefined && (_jsx(DetailPopover, { anchor: openPopover.anchor, payload: activePopoverPayload, popoverId: popoverId, onClose: closePopover, t: t }))] }));
}
//# sourceMappingURL=ContextCompositionBreakdown.js.map