import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Single-session runtime context health UI components (ADR-0001 / Step 1):
 * - {@link ContextHealthPill}: lightweight top-toolbar anchor capsule;
 * - {@link CompactionRoiInline}: expandable real ROI + working-set page-fault
 *   audit badge attached to Compaction rows in the live request pool;
 * - {@link ContextHealthCard}: standalone orthogonal health diagnostic card
 *   mounted directly below the live request pool.
 *
 * All monetary figures carried by `SessionContextHealthSnapshot` are already
 * expressed in `snapshot.currency` (`'CNY' | 'USD'`), or `null` when unpriced.
 *
 * @module token-usage/client/ContextHealthCard
 */
import { memo, useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HoverHint } from "./HoverHint.js";
import { useFloatingOverlay } from "./use-floating-overlay.js";
import { explainCompactionTriggerTokens } from "../context-health.js";
import { ContextCompositionDetailPanel, LastStaticShiftBanner, } from "./ContextCompositionBreakdown.js";
import { formatTokens } from "./format.js";
import { ToolAttributionPanel } from "./ToolAttributionPanel.js";
import styles from './ContextHealthCard.module.css';
import surface from './surface.module.css';
/** Anchor id of the bottom context health section for smooth jump scrolling. */
export const CONTEXT_HEALTH_SECTION_ID = 'context-health-section';
/** Above this break-even turn count, show low-payback state instead of a turn estimate. */
const BREAK_EVEN_DISPLAY_MAX_TURNS = 20;
/** Below this effective pressure, `axis-rot`-only sessions get soft timing advice. */
const LOW_PRESSURE_ROT_ADVICE_THRESHOLD = 0.4;
/** Below this collapsible history size on a healthy session, never advise manual compaction. */
const MIN_COLLAPSIBLE_TOKENS_FOR_COMPACT_ADVICE = 50_000;
/** Below this effective trigger pressure on a healthy session, never advise manual compaction. */
const MIN_PRESSURE_FOR_HEALTHY_COMPACT_ADVICE = 0.25;
/** Above this remaining-turn estimate, omit the noisy "in ~N turns" forecast suffix. */
const TURNS_TO_TRIGGER_DISPLAY_MAX = 30;
/** Minimum rounded monetary amount considered non-zero at 2 decimal places. */
const MIN_VISIBLE_WASTE = 0.005;
/** Static-base share of the context window from which the composition breakdown auto-expands. */
const HEAVY_STATIC_BASE_WINDOW_RATIO = 0.25;
/** How long a legend-clicked breakdown column keeps its highlight tint. */
const BREAKDOWN_HIGHLIGHT_MS = 1_500;
/**
 * Default fold state of the composition breakdown panel: expanded only when a
 * second-level breakdown exists and the static base alone already eats at
 * least {@link HEAVY_STATIC_BASE_WINDOW_RATIO} of the context window.
 */
function defaultBreakdownOpen(snapshot) {
    if (snapshot?.composition.breakdown === undefined)
        return false;
    const windowTokens = snapshot.composition.contextWindow;
    if (windowTokens <= 0)
        return false;
    return snapshot.composition.buckets.systemAndToolsDefTokens / windowTokens >= HEAVY_STATIC_BASE_WINDOW_RATIO;
}
/** Format a snapshot-currency amount (already converted by the host) with 2–3 decimals. */
export function formatHealthAmount(amount, currency, options) {
    if (amount === null || currency === null || !Number.isFinite(amount))
        return '—';
    const sym = currency === 'USD' ? '$' : '￥';
    const abs = Math.abs(amount);
    const digits = options?.preciseSmall === true && abs > 0 && abs < 0.1 ? 3 : 2;
    const sign = amount < 0 ? '−' : options?.signed === true && amount > 0 ? '+' : '';
    return `${sign}${sym}${abs.toFixed(digits)}`;
}
function formatPct(ratio) {
    const pct = ratio * 100;
    const text = pct.toFixed(1);
    return text.endsWith('.0') ? text.slice(0, -2) : text;
}
function formatSignedInt(value) {
    const rounded = Math.round(value);
    if (rounded < 0)
        return `−${Math.abs(rounded).toLocaleString('en-US')}`;
    return rounded.toLocaleString('en-US');
}
function formatRatioPct(ratio) {
    const pct = ratio * 100;
    if (Math.abs(pct - Math.round(pct)) < 1e-6)
        return `${Math.round(pct)}%`;
    return `${Number(pct.toFixed(2))}%`;
}
/** Hover/focus/click-pinnable compact academic formula card for the auto-compact trigger line. */
function CompactionTriggerLabel(props) {
    const { composition, windowTokens, triggerPct, t } = props;
    const tooltipId = useId();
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
        preferredSide: 'top',
        align: 'center',
        gap: 8,
        margin: 12,
        estimatedWidth: 460,
        estimatedHeight: 260,
        constrainHeight: true,
        onOutsideScroll: pinned || focused ? 'reposition' : 'close',
        dismissOnOutsidePointer: pinned,
        onDismiss: dismiss,
        layoutDeps: [composition],
    });
    const deductOutputReserve = composition.compactionDeductsOutputReserve !== false;
    const breakdown = explainCompactionTriggerTokens({
        contextWindow: composition.contextWindow,
        thresholdRatio: composition.compactionThresholdRatio,
        headroomTokens: composition.compactionHeadroomTokens,
        outputReserveTokens: composition.outputReserveTokens,
        deductOutputReserve,
    });
    const triggerTokens = composition.compactionTriggerTokens;
    const triggerShort = formatTokens(triggerTokens);
    const triggerPctText = String(Math.round((triggerTokens / windowTokens) * 100));
    const ratioPctText = formatRatioPct(breakdown.thresholdRatio);
    const wText = formatSignedInt(breakdown.windowTokens);
    const oText = formatSignedInt(breakdown.outputReserveTokens);
    const hText = formatSignedInt(breakdown.headroomTokens);
    const formulaMatchesDisplayed = Math.abs(breakdown.effectiveTriggerTokens - triggerTokens) <= 1;
    const formulaResultTokens = formulaMatchesDisplayed ? triggerTokens : breakdown.effectiveTriggerTokens;
    const formulaResultShort = formatTokens(formulaResultTokens);
    const formulaResultPct = String(Math.round((formulaResultTokens / windowTokens) * 100));
    const formulaResultText = `${formatSignedInt(formulaResultTokens)} tokens → ${formulaResultShort} (${formulaResultPct}%)`;
    const ratioActive = formulaMatchesDisplayed
        && (breakdown.winningBranch === 'ratio' || breakdown.winningBranch === 'equal' || breakdown.winningBranch === 'safeguard');
    const budgetActive = formulaMatchesDisplayed
        && (breakdown.winningBranch === 'budget' || breakdown.winningBranch === 'equal');
    const popover = open
        ? (_jsxs("div", { ref: popoverRef, id: tooltipId, role: "tooltip", className: styles['triggerPopover'], style: {
                left: `${overlay.left}px`,
                top: `${overlay.top}px`,
                ...(overlay.maxHeight !== undefined ? { maxHeight: `${overlay.maxHeight}px` } : {}),
            }, onMouseEnter: () => {
                cancelClose();
                setHovered(true);
            }, onMouseLeave: scheduleClose, children: [_jsxs("div", { className: styles['triggerPopHead'], children: [_jsx("span", { className: styles['triggerPopTitle'], children: t('contextHealth.bar.triggerFormula.title') }), _jsx("span", { className: styles['triggerPopBadge'], children: `${triggerShort} (${triggerPctText}%)` })] }), _jsxs("div", { className: styles['triggerFormulaBox'], children: [_jsxs("div", { className: styles['triggerFormulaMath'], children: [_jsx("span", { className: styles['triggerMathVar'], children: "T" }), _jsx("span", { className: styles['triggerMathOp'], children: " = \u230A" }), _jsx("span", { children: " min(" }), _jsx("span", { className: styles['triggerMathVar'], children: "W" }), _jsx("span", { children: " \u00B7 " }), _jsx("span", { className: styles['triggerMathVar'], children: "R" }), _jsx("span", { children: ", " }), _jsx("span", { className: styles['triggerMathVar'], children: "W" }), deductOutputReserve && (_jsxs(_Fragment, { children: [_jsx("span", { children: " \u2212 " }), _jsx("span", { className: styles['triggerMathVar'], children: "O" })] })), _jsx("span", { children: " \u2212 " }), _jsx("span", { className: styles['triggerMathVar'], children: "H" }), _jsx("span", { children: ") " }), _jsx("span", { className: styles['triggerMathOp'], children: "\u230B" })] }), breakdown.usedSmallWindowSafeguard && (_jsx("div", { className: styles['triggerSafeguardNote'], children: t('contextHealth.bar.triggerFormula.safeguardNote') }))] }), _jsxs("ul", { className: styles['triggerParamList'], children: [_jsxs("li", { className: styles['triggerParamRow'], children: [_jsx("span", { className: styles['triggerParamSym'], children: "W" }), _jsx("span", { className: styles['triggerParamDesc'], children: t('contextHealth.bar.triggerFormula.paramW') }), _jsx("span", { className: styles['triggerParamVal'], children: wText })] }), _jsxs("li", { className: styles['triggerParamRow'], children: [_jsx("span", { className: styles['triggerParamSym'], children: "R" }), _jsx("span", { className: styles['triggerParamDesc'], children: t('contextHealth.bar.triggerFormula.paramR') }), _jsx("span", { className: styles['triggerParamVal'], children: ratioPctText })] }), deductOutputReserve && (_jsxs("li", { className: styles['triggerParamRow'], children: [_jsx("span", { className: styles['triggerParamSym'], children: "O" }), _jsx("span", { className: styles['triggerParamDesc'], children: t('contextHealth.bar.triggerFormula.paramO') }), _jsx("span", { className: styles['triggerParamVal'], children: oText })] })), _jsxs("li", { className: styles['triggerParamRow'], children: [_jsx("span", { className: styles['triggerParamSym'], children: "H" }), _jsx("span", { className: styles['triggerParamDesc'], children: t('contextHealth.bar.triggerFormula.paramH') }), _jsx("span", { className: styles['triggerParamVal'], children: hText })] })] }), _jsxs("div", { className: styles['triggerCalcSection'], children: [_jsx("div", { className: styles['triggerCalcTitle'], children: t('contextHealth.bar.triggerFormula.calcTitle') }), _jsxs("div", { className: styles['triggerCalcLines'], children: [breakdown.usedSmallWindowSafeguard ? (_jsxs(_Fragment, { children: [_jsxs("div", { className: styles['triggerCalcLine'], children: [_jsx("span", { className: styles['triggerCalcVar'], children: "T" }), _jsx("span", { children: ` = ⌊ ${wText} × ${ratioPctText} ⌋` })] }), _jsxs("div", { className: styles['triggerCalcLine'], children: [_jsx("span", { className: styles['triggerCalcGhost'], "aria-hidden": "true", children: "T" }), _jsx("span", { children: ' = ' }), _jsx("span", { className: formulaMatchesDisplayed ? styles['triggerCalcHit'] : undefined, children: formulaResultText })] })] })) : (_jsxs(_Fragment, { children: [_jsxs("div", { className: styles['triggerCalcLine'], children: [_jsx("span", { className: styles['triggerCalcVar'], children: "T" }), _jsx("span", { children: deductOutputReserve
                                                        ? ` = ⌊ min( ${wText} × ${ratioPctText}, ${wText} − ${oText} − ${hText} ) ⌋`
                                                        : ` = ⌊ min( ${wText} × ${ratioPctText}, ${wText} − ${hText} ) ⌋` })] }), _jsxs("div", { className: styles['triggerCalcLine'], children: [_jsx("span", { className: styles['triggerCalcGhost'], "aria-hidden": "true", children: "T" }), _jsx("span", { children: ' = min( ' }), _jsx("span", { className: ratioActive ? styles['triggerCalcHit'] : undefined, children: formatSignedInt(breakdown.ratioLimit) }), _jsx("span", { children: ', ' }), _jsx("span", { className: budgetActive ? styles['triggerCalcHit'] : undefined, children: formatSignedInt(breakdown.remainingBudget) }), _jsx("span", { children: ' )' })] }), _jsxs("div", { className: styles['triggerCalcLine'], children: [_jsx("span", { className: styles['triggerCalcGhost'], "aria-hidden": "true", children: "T" }), _jsx("span", { children: ' = ' }), _jsx("span", { className: formulaMatchesDisplayed ? styles['triggerCalcHit'] : undefined, children: formulaResultText })] })] })), !formulaMatchesDisplayed && (_jsx("div", { className: styles['triggerCalcOverride'], children: t('contextHealth.bar.triggerFormula.resultOverride', {
                                        exact: formatSignedInt(triggerTokens),
                                        tokens: triggerShort,
                                        pct: triggerPctText,
                                    }) }))] })] })] }))
        : null;
    const alignClass = triggerPct <= 22
        ? (styles['triggerLabelStart'] ?? '')
        : triggerPct >= 78
            ? (styles['triggerLabelEnd'] ?? '')
            : '';
    return (_jsxs(_Fragment, { children: [_jsx("button", { ref: anchorRef, type: "button", className: [styles['triggerLabel'], alignClass, open ? (styles['triggerLabelOpen'] ?? '') : ''].filter(Boolean).join(' '), style: { left: `${Math.min(92, Math.max(8, triggerPct)).toFixed(1)}%` }, "aria-describedby": open ? tooltipId : undefined, "aria-expanded": open, onMouseEnter: () => {
                    cancelClose();
                    setHovered(true);
                }, onMouseLeave: scheduleClose, onFocus: () => setFocused(true), onBlur: () => setFocused(false), onClick: () => {
                    cancelClose();
                    if (pinned) {
                        setPinned(false);
                        setHovered(false);
                        setFocused(false);
                    }
                    else {
                        setPinned(true);
                    }
                }, children: t('contextHealth.bar.triggerLine', {
                    tokens: triggerShort,
                    pct: triggerPctText,
                }) }), popover !== null && (overlay.portalTarget !== null ? createPortal(popover, overlay.portalTarget) : popover)] }));
}
/** Split the localized methodology brief into individual bullet items. */
function basisItemsOf(raw) {
    return raw
        .split('\n')
        .map(line => line.replace(/^\s*•\s*/u, '').trim())
        .filter(line => line.length > 0);
}
/** Hover/focus methodology card attached to the footer "口径说明" link. */
function BasisMethodologyHint(props) {
    const { tau, steps, t } = props;
    const tooltipId = useId();
    const anchorRef = useRef(null);
    const popoverRef = useRef(null);
    const closeTimerRef = useRef(null);
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);
    const open = hovered || focused;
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
    }, [cancelClose]);
    const overlay = useFloatingOverlay({
        open,
        anchor: anchorRef,
        panelRef: popoverRef,
        preferredSide: 'top',
        align: 'center',
        gap: 8,
        margin: 12,
        estimatedWidth: 348,
        estimatedHeight: 160,
        constrainHeight: true,
        maxHeightCap: 280,
        onOutsideScroll: 'close',
        onResize: 'close',
        onDismiss: dismiss,
        layoutDeps: [tau, steps, t],
    });
    const label = t('contextHealth.footer.basis');
    const items = basisItemsOf(t('contextHealth.footer.basisTooltip', { tau, steps }));
    const popover = open
        ? (_jsxs("div", { ref: popoverRef, id: tooltipId, role: "tooltip", "data-side": overlay.side, className: styles['basisPopover'], style: {
                left: `${overlay.left}px`,
                top: `${overlay.top}px`,
                ...(overlay.maxHeight !== undefined ? { maxHeight: `${overlay.maxHeight}px` } : {}),
            }, onMouseEnter: () => {
                cancelClose();
                setHovered(true);
            }, onMouseLeave: scheduleClose, children: [_jsx("div", { className: styles['basisPopHead'], children: _jsx("span", { className: styles['basisPopTitle'], children: label }) }), _jsx("ul", { className: styles['basisPopList'], children: items.map((item, idx) => (_jsx("li", { className: styles['basisPopItem'], children: item }, idx))) })] }))
        : null;
    return (_jsxs(_Fragment, { children: [_jsx("span", { ref: anchorRef, className: styles['basis'], tabIndex: 0, "aria-describedby": open ? tooltipId : undefined, onMouseEnter: () => {
                    cancelClose();
                    setHovered(true);
                }, onMouseLeave: scheduleClose, onFocus: () => {
                    cancelClose();
                    setFocused(true);
                }, onBlur: () => setFocused(false), children: label }), popover !== null && (overlay.portalTarget !== null ? createPortal(popover, overlay.portalTarget) : popover)] }));
}
function badgeClassOf(level) {
    if (level === 'critical')
        return styles['badgeCritical'] ?? '';
    if (level === 'warn')
        return styles['badgeWarn'] ?? '';
    return styles['badgeOk'] ?? '';
}
function toneClassOf(level) {
    if (level === 'critical')
        return styles['toneCritical'] ?? '';
    if (level === 'warn')
        return styles['toneWarn'] ?? '';
    return styles['toneOk'] ?? '';
}
function reasonTextOf(snapshot, t) {
    switch (snapshot.triggerReason) {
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
            return t('contextHealth.reason.compaction-page-fault', {
                count: String(snapshot.axes.pressure.latestCompactionPageFaults),
            });
    }
}
function adviceTextOf(snapshot, t) {
    switch (snapshot.triggerReason) {
        case 'healthy':
            return t('contextHealth.advice.healthy');
        case 'materiality-gated':
            return t('contextHealth.advice.gated');
        case 'axis-rot': {
            const isManySmall = snapshot.axes.rot.staleCount >= 6
                && (snapshot.axes.rot.topStaleItems[0]?.estimatedTokens ?? 0) < 8_000;
            const isLowPressure = snapshot.axes.pressure.effectivePressure < LOW_PRESSURE_ROT_ADVICE_THRESHOLD;
            if (isManySmall) {
                return isLowPressure
                    ? t('contextHealth.advice.rotSnowballLowPressure', {
                        count: String(snapshot.axes.rot.staleCount),
                    })
                    : t('contextHealth.advice.rotSnowball', {
                        count: String(snapshot.axes.rot.staleCount),
                    });
            }
            return isLowPressure
                ? t('contextHealth.advice.rotLowPressure')
                : t('contextHealth.advice.rot');
        }
        case 'axis-locality':
            return t('contextHealth.advice.locality');
        case 'axis-pressure':
            return t('contextHealth.advice.pressure');
        case 'multiplier-pressure-x-locality':
            return t('contextHealth.advice.multiplier');
        case 'compaction-page-fault':
            return t('contextHealth.advice.pageFault', {
                count: String(snapshot.axes.pressure.latestCompactionPageFaults),
            });
    }
}
/**
 * Addition #1: Top-toolbar lightweight context health capsule.
 * Hidden for cold / zero-request sessions; subdued grey-green when `level === 'ok'`.
 */
export function ContextHealthPill(props) {
    const { snapshot, hasRequests, isTreeScope, onJump, t } = props;
    if (!hasRequests || snapshot === undefined)
        return null;
    const pillTone = snapshot.level === 'critical'
        ? styles['healthPillCritical']
        : snapshot.level === 'warn'
            ? styles['healthPillWarn']
            : styles['healthPillOk'];
    const dotTone = snapshot.level === 'critical'
        ? styles['dotCritical']
        : snapshot.level === 'warn'
            ? styles['dotWarn']
            : styles['dotOk'];
    let label;
    if (snapshot.level === 'ok') {
        label = t('contextHealth.pill.ok');
    }
    else if (snapshot.triggerReason === 'compaction-page-fault') {
        label = `${t('contextHealth.pill.warn')} · ${t('contextHealth.pill.pageFault', {
            count: String(snapshot.axes.pressure.latestCompactionPageFaults),
        })}`;
    }
    else {
        const base = snapshot.level === 'critical'
            ? t('contextHealth.pill.critical')
            : t('contextHealth.pill.warn');
        const wasteStr = snapshot.pricingReliable && snapshot.avoidableWaste.total !== null
            ? t('contextHealth.pill.waste', {
                amount: formatHealthAmount(snapshot.avoidableWaste.total, snapshot.currency),
            })
            : t('contextHealth.kpi.effectivePressure', {
                pct: formatPct(snapshot.axes.pressure.effectivePressure),
            });
        label = `${base} · ${wasteStr}`;
    }
    return (_jsxs("button", { type: "button", className: `${styles['healthPill']} ${pillTone ?? ''}`, title: t('contextHealth.pill.title'), onClick: onJump, children: [_jsx("span", { className: `${styles['healthDot']} ${dotTone ?? ''}`, "aria-hidden": "true" }), _jsx("span", { children: label }), isTreeScope && (_jsx("span", { className: styles['pillMainTag'], children: t('contextHealth.pill.mainSessionNote') })), _jsx("span", { className: styles['pillJump'], "aria-hidden": "true", children: t('contextHealth.pill.jump') })] }));
}
/**
 * Addition #2: Expandable real ROI + working-set page-fault audit badge for a
 * Compaction row in the live request pool.
 */
export function CompactionRoiInline(props) {
    const { roi, currency, t } = props;
    const [expanded, setExpanded] = useState(false);
    const faults = roi.workingSetPageFaultFiles.length;
    const hasFault = faults > 0;
    const isPositive = roi.netSavings !== null && roi.netSavings >= 0 && !hasFault;
    const isWarn = (roi.netSavings !== null && roi.netSavings < 0) || hasFault;
    const badgeTone = isWarn
        ? styles['roiBadgeWarn']
        : isPositive
            ? styles['roiBadgePositive']
            : styles['roiBadgeNeutral'];
    const baseBadgeText = roi.netSavings !== null && currency !== null
        ? (roi.netSavings >= 0
            ? t('contextHealth.roi.badgePositive', {
                dropped: formatTokens(roi.droppedTokens),
                amount: formatHealthAmount(roi.netSavings, currency),
                turns: String(roi.subsequentTurns),
            })
            : t('contextHealth.roi.badgeNegative', {
                amount: formatHealthAmount(Math.abs(roi.netSavings), currency),
                turns: String(roi.subsequentTurns),
            }))
        : t('contextHealth.roi.badgeUnpriced', {
            dropped: formatTokens(roi.droppedTokens),
            turns: String(roi.subsequentTurns),
        });
    const badgeText = hasFault
        ? `${baseBadgeText}${t('contextHealth.roi.badgeFaultSuffix', { faults: String(faults) })}`
        : baseBadgeText;
    const formulaText = roi.netSavings !== null
        && roi.compactionCallCost !== null
        && roi.cacheReadUnitPricePerM !== null
        && currency !== null
        ? t('contextHealth.roi.formulaValue', {
            dropped: formatTokens(roi.droppedTokens),
            turns: String(roi.subsequentTurns),
            unitPrice: formatHealthAmount(roi.cacheReadUnitPricePerM, currency, { preciseSmall: true }),
            callCost: formatHealthAmount(roi.compactionCallCost, currency, { preciseSmall: true }),
            net: formatHealthAmount(roi.netSavings, currency, { signed: true }),
        })
        : t('contextHealth.roi.formulaUnpriced', {
            before: formatTokens(roi.beforePromptTokens),
            after: formatTokens(roi.afterPromptTokens),
            dropped: formatTokens(roi.droppedTokens),
            turns: String(roi.subsequentTurns),
        });
    const auditText = hasFault
        ? t('contextHealth.roi.auditFault', {
            count: String(faults),
            files: roi.workingSetPageFaultFiles.join(', '),
        })
        : t('contextHealth.roi.auditPass');
    return (_jsxs("div", { className: styles['roiRowWrap'], children: [_jsxs("button", { type: "button", className: `${styles['roiBadgeBtn']} ${badgeTone ?? ''}`, "aria-expanded": expanded, onClick: () => setExpanded(prev => !prev), children: [_jsx("span", { children: badgeText }), _jsx("span", { "aria-hidden": "true", children: expanded ? '▴' : '▾' })] }), expanded && (_jsxs("div", { className: styles['roiDetailsBox'], children: [_jsxs("div", { children: [_jsx("span", { className: styles['roiFormulaLabel'], children: t('contextHealth.roi.formulaLabel') }), _jsx("span", { className: styles['roiFormulaCode'], children: formulaText })] }), _jsxs("div", { children: [_jsx("span", { className: styles['roiAuditLabel'], children: t('contextHealth.roi.auditLabel') }), _jsx("span", { children: auditText })] })] }))] }));
}
/**
 * Whether the current health snapshot warrants offering a direct one-click
 * manual `/compact` action in the card footer.
 *
 * Offered whenever the footer explicitly recommends `/compact` (pressure
 * approaching auto-compaction, high-pressure + cache-miss multiplier, or
 * stale-tool rot at >= 40% pressure) and the snapshot is not streaming-stale.
 */
export function shouldOfferManualCompact(snapshot) {
    if (snapshot === undefined || snapshot.isStreamingStale)
        return false;
    if (snapshot.level === 'ok')
        return false;
    switch (snapshot.triggerReason) {
        case 'axis-pressure':
        case 'multiplier-pressure-x-locality':
            return true;
        case 'axis-rot':
            return snapshot.axes.pressure.effectivePressure >= LOW_PRESSURE_ROT_ADVICE_THRESHOLD;
        case 'healthy':
        case 'materiality-gated':
        case 'axis-locality':
        case 'compaction-page-fault':
            return false;
    }
}
/**
 * Addition #3: Standalone context burden & orthogonal health card placed
 * immediately below the live request pool.
 */
export const ContextHealthCard = memo(function ContextHealthCard(props) {
    const { snapshot, hasRequests, isTreeScope, expandSignal, onInspectCall, onCompactNow, t } = props;
    const level = snapshot?.level ?? 'ok';
    const hasStaleItems = (snapshot?.axes.rot.topStaleItems.length ?? 0) > 0;
    const [axesOpen, setAxesOpen] = useState(level !== 'ok');
    const [staleOpen, setStaleOpen] = useState(level !== 'ok' && hasStaleItems);
    const [toolsOpen, setToolsOpen] = useState(false);
    const [staleExpandedAll, setStaleExpandedAll] = useState(false);
    const [formulaOpen, setFormulaOpen] = useState(false);
    const [flash, setFlash] = useState(false);
    const [breakdownOpen, setBreakdownOpen] = useState(() => defaultBreakdownOpen(snapshot));
    const [highlightColumn, setHighlightColumn] = useState(null);
    const [compacting, setCompacting] = useState(false);
    const [compactError, setCompactError] = useState(null);
    const mountedRef = useRef(true);
    useEffect(() => {
        mountedRef.current = true;
        return () => { mountedRef.current = false; };
    }, []);
    // Preserve manual expand/collapse toggles within the same session; only reset
    // unconditionally on session switch, or auto-sync untouched panels on severity change.
    const prevSessionIdRef = useRef(snapshot?.sessionId ?? '');
    const prevLevelRef = useRef(snapshot?.level);
    const userToggledAxesRef = useRef(false);
    const userToggledStaleRef = useRef(false);
    const userToggledBreakdownRef = useRef(false);
    const highlightTimerRef = useRef(null);
    const toolsPanelRef = useRef(null);
    const pendingToolsScrollRef = useRef(false);
    useEffect(() => {
        if (!toolsOpen || !pendingToolsScrollRef.current)
            return;
        pendingToolsScrollRef.current = false;
        const frame = window.requestAnimationFrame(() => {
            const el = toolsPanelRef.current;
            if (el !== null && typeof el.scrollIntoView === 'function') {
                el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        });
        return () => { window.cancelAnimationFrame(frame); };
    }, [toolsOpen]);
    const clearHighlightTimer = useCallback(() => {
        if (highlightTimerRef.current !== null) {
            window.clearTimeout(highlightTimerRef.current);
            highlightTimerRef.current = null;
        }
    }, []);
    useEffect(() => clearHighlightTimer, [clearHighlightTimer]);
    /** Open the breakdown panel and briefly tint the column a main-legend item maps to. */
    const openBreakdownColumn = useCallback((column) => {
        userToggledBreakdownRef.current = true;
        setBreakdownOpen(true);
        clearHighlightTimer();
        setHighlightColumn(column);
        highlightTimerRef.current = window.setTimeout(() => {
            highlightTimerRef.current = null;
            setHighlightColumn(null);
        }, BREAKDOWN_HIGHLIGHT_MS);
    }, [clearHighlightTimer]);
    useEffect(() => {
        if (snapshot === undefined)
            return;
        if (prevSessionIdRef.current !== snapshot.sessionId) {
            prevSessionIdRef.current = snapshot.sessionId;
            prevLevelRef.current = snapshot.level;
            userToggledAxesRef.current = false;
            userToggledStaleRef.current = false;
            userToggledBreakdownRef.current = false;
            clearHighlightTimer();
            setAxesOpen(snapshot.level !== 'ok');
            setStaleOpen(snapshot.level !== 'ok' && snapshot.axes.rot.topStaleItems.length > 0);
            setToolsOpen(false);
            setStaleExpandedAll(false);
            setFormulaOpen(false);
            setBreakdownOpen(defaultBreakdownOpen(snapshot));
            setHighlightColumn(null);
            setCompacting(false);
            setCompactError(null);
            return;
        }
        if (snapshot.level === 'ok' && compactError !== null) {
            setCompactError(null);
        }
        if (prevLevelRef.current !== snapshot.level) {
            prevLevelRef.current = snapshot.level;
            if (!userToggledAxesRef.current)
                setAxesOpen(snapshot.level !== 'ok');
            if (!userToggledStaleRef.current)
                setStaleOpen(snapshot.level !== 'ok' && snapshot.axes.rot.topStaleItems.length > 0);
        }
        // An untouched panel follows the heavy-base threshold upward only, so an
        // auto-expanded panel never collapses under the reader; a manual toggle wins.
        if (!userToggledBreakdownRef.current && defaultBreakdownOpen(snapshot))
            setBreakdownOpen(true);
    }, [snapshot, clearHighlightTimer, compactError]);
    const handleCompactNow = useCallback(async () => {
        if (compacting || onCompactNow === undefined)
            return;
        setCompacting(true);
        setCompactError(null);
        try {
            const result = await onCompactNow();
            if (!mountedRef.current)
                return;
            if (!result.ok) {
                setCompactError(result.error !== undefined && result.error.trim() !== ''
                    ? t('contextHealth.footer.compactError', { message: result.error.trim() })
                    : t('contextHealth.footer.compactUnavailable'));
            }
        }
        catch (error) {
            if (!mountedRef.current)
                return;
            const msg = error instanceof Error ? error.message : String(error);
            setCompactError(msg.trim() !== ''
                ? t('contextHealth.footer.compactError', { message: msg.trim() })
                : t('contextHealth.footer.compactUnavailable'));
        }
        finally {
            if (mountedRef.current)
                setCompacting(false);
        }
    }, [compacting, onCompactNow, t]);
    // Expand 3-axis diagnostics & briefly highlight border on top pill jump.
    useEffect(() => {
        if (expandSignal <= 0)
            return;
        userToggledAxesRef.current = true;
        setAxesOpen(true);
        setFlash(true);
        const timer = window.setTimeout(() => setFlash(false), 1_100);
        return () => { window.clearTimeout(timer); };
    }, [expandSignal]);
    if (!hasRequests || snapshot === undefined) {
        return (_jsxs("section", { id: CONTEXT_HEALTH_SECTION_ID, className: `${surface['surface']} ${styles['card']}`, "aria-label": t('contextHealth.card.title'), children: [_jsx("div", { className: styles['cardHead'], children: _jsx("h3", { className: styles['cardTitle'], children: t('contextHealth.card.title') }) }), _jsx("p", { className: styles['emptyState'], children: t('contextHealth.card.empty') })] }));
    }
    const { composition, avoidableWaste, economics, axes, currency, pricingReliable } = snapshot;
    const breakdown = composition.breakdown;
    const windowTokens = Math.max(1, composition.contextWindow);
    const activePct = Math.min(100, (composition.activeTokens / windowTokens) * 100);
    // R2-a snapshots split the static base into system prompt + tool schemas (5 buckets);
    // older snapshots keep the merged system-and-tools bucket (4 buckets).
    const hasSplitStatic = composition.buckets.systemPromptTokens !== undefined
        && composition.buckets.toolsDefTokens !== undefined;
    const sysPromptTokens = composition.buckets.systemPromptTokens ?? 0;
    const toolsDefTokens = composition.buckets.toolsDefTokens ?? 0;
    const sysPromptPct = hasSplitStatic ? Math.min(100, (sysPromptTokens / windowTokens) * 100) : 0;
    const toolsDefPct = hasSplitStatic ? Math.min(100, (toolsDefTokens / windowTokens) * 100) : 0;
    const sysPct = hasSplitStatic ? 0 : Math.min(100, (composition.buckets.systemAndToolsDefTokens / windowTokens) * 100);
    const chatPct = Math.min(100, (composition.buckets.conversationAndInjectedTokens / windowTokens) * 100);
    const reasoningPct = Math.min(100, (composition.buckets.activeReasoningTokens / windowTokens) * 100);
    const toolsPct = Math.min(100, (composition.buckets.toolCallsAndResultsTokens / windowTokens) * 100);
    const usedSumPct = sysPromptPct + toolsDefPct + sysPct + chatPct + reasoningPct + toolsPct;
    const compactReservePct = Math.min(Math.max(0, 100 - usedSumPct), (composition.compactionHeadroomTokens / windowTokens) * 100);
    const outputReservePct = composition.compactionDeductsOutputReserve === false
        ? 0
        : Math.min(Math.max(0, 100 - usedSumPct - compactReservePct), (composition.outputReserveTokens / windowTokens) * 100);
    const freePct = Math.max(0, 100 - usedSumPct - compactReservePct - outputReservePct);
    const triggerPct = Math.min(96, Math.max(4, (composition.compactionTriggerTokens / windowTokens) * 100));
    const shareOfActive = (tokens) => composition.activeTokens > 0 ? `${formatPct(tokens / composition.activeTokens)}%` : '0%';
    const hasAvoidableWaste = pricingReliable
        && avoidableWaste.total !== null
        && avoidableWaste.total >= MIN_VISIBLE_WASTE;
    const hasCacheWaste = pricingReliable
        && axes.locality.cacheWasteCost !== null
        && axes.locality.cacheWasteCost >= MIN_VISIBLE_WASTE;
    const collapsibleTokens = composition.buckets.conversationAndInjectedTokens
        + composition.buckets.activeReasoningTokens
        + composition.buckets.toolCallsAndResultsTokens;
    const isHealthyLightContext = level === 'ok'
        && (collapsibleTokens < MIN_COLLAPSIBLE_TOKENS_FOR_COMPACT_ADVICE
            || axes.pressure.effectivePressure < MIN_PRESSURE_FOR_HEALTHY_COMPACT_ADVICE);
    const actionableBreakEvenTurns = !snapshot.materialityGateApplied
        && !isHealthyLightContext
        && economics.breakEvenTurns !== null
        && economics.breakEvenTurns <= BREAK_EVEN_DISPLAY_MAX_TURNS
        ? economics.breakEvenTurns
        : null;
    const breakEvenHeadline = !pricingReliable && economics.breakEvenTurns === null
        ? (level === 'ok'
            ? t('contextHealth.kpi.breakEvenNa')
            : t('contextHealth.kpi.breakEvenUnpricedVal'))
        : actionableBreakEvenTurns === null
            ? t('contextHealth.kpi.breakEvenNa')
            : actionableBreakEvenTurns <= 5
                ? t('contextHealth.kpi.breakEvenFastVal', { turns: String(actionableBreakEvenTurns) })
                : t('contextHealth.kpi.breakEvenMediumVal', { turns: String(actionableBreakEvenTurns) });
    const breakEvenAdvice = !pricingReliable && economics.breakEvenTurns === null
        ? t('contextHealth.kpi.breakEvenUnpriced')
        : actionableBreakEvenTurns === null
            ? t('contextHealth.kpi.breakEvenSlow')
            : actionableBreakEvenTurns <= 5
                ? t('contextHealth.kpi.breakEvenFast', { turns: String(actionableBreakEvenTurns) })
                : t('contextHealth.kpi.breakEvenMedium', { turns: String(actionableBreakEvenTurns) });
    const sourceLabel = economics.breakEvenBreakdown?.retainRatioSource === 'session-history'
        ? t('contextHealth.kpi.sourceHistory')
        : t('contextHealth.kpi.sourceDefault');
    const formulaText = economics.breakEvenBreakdown === null
        ? ''
        : economics.breakEvenTurns !== null
            && economics.breakEvenBreakdown.estimatedCapex !== null
            && economics.breakEvenBreakdown.estimatedSavingPerTurn !== null
            && currency !== null
            ? t('contextHealth.kpi.formulaDetail', {
                capex: formatHealthAmount(economics.breakEvenBreakdown.estimatedCapex, currency, { preciseSmall: true }),
                saving: formatHealthAmount(economics.breakEvenBreakdown.estimatedSavingPerTurn, currency, { preciseSmall: true }),
                turns: String(economics.breakEvenTurns),
                active: formatTokens(composition.activeTokens),
                post: formatTokens(economics.breakEvenBreakdown.estimatedPostTokens),
                source: sourceLabel,
            })
            : t('contextHealth.kpi.formulaUnpriced', {
                active: formatTokens(composition.activeTokens),
                post: formatTokens(economics.breakEvenBreakdown.estimatedPostTokens),
                source: sourceLabel,
            });
    const localityDetail = axes.locality.level === 'critical'
        ? t('contextHealth.axis.locality.detailCritical')
        : axes.locality.level === 'warn'
            ? t('contextHealth.axis.locality.detailWarn')
            : t('contextHealth.axis.locality.detailOk');
    const isIntraTurnRot = axes.rot.basis === 'intra-turn';
    const intraTurnSteps = axes.rot.intraTurnStepAgeTurns ?? 10;
    const rotDetail = axes.rot.level === 'critical'
        ? (isIntraTurnRot
            ? t('contextHealth.axis.rot.detailCriticalIntraTurn', { steps: String(intraTurnSteps) })
            : t('contextHealth.axis.rot.detailCritical'))
        : axes.rot.level === 'warn'
            ? (isIntraTurnRot
                ? t('contextHealth.axis.rot.detailWarnIntraTurn', { steps: String(intraTurnSteps) })
                : t('contextHealth.axis.rot.detailWarn', { tau: String(axes.rot.graceTurnsTau) }))
            : t('contextHealth.axis.rot.detailOk', {
                tau: String(axes.rot.graceTurnsTau),
                steps: String(intraTurnSteps),
            });
    const pressureDetail = axes.pressure.level === 'critical'
        ? t('contextHealth.axis.pressure.detailCritical')
        : axes.pressure.level === 'warn'
            ? (axes.pressure.latestCompactionPageFaults >= 2 && axes.pressure.effectivePressure < 0.75
                ? t('contextHealth.axis.pressure.detailWarnFault', { count: String(axes.pressure.latestCompactionPageFaults) })
                : t('contextHealth.axis.pressure.detailWarnPressure'))
            : t('contextHealth.axis.pressure.detailOk');
    const pressureSecondary = axes.pressure.latestCompactionPageFaults >= 2
        ? t('contextHealth.axis.pressure.secondaryFaults', { count: String(axes.pressure.latestCompactionPageFaults) })
        : t('contextHealth.axis.pressure.secondarySpare', { tokens: formatTokens(economics.tokensToTrigger) });
    const isLowPressureRotOnly = snapshot.triggerReason === 'axis-rot'
        && axes.pressure.effectivePressure < LOW_PRESSURE_ROT_ADVICE_THRESHOLD;
    const adviceToneClass = toneClassOf(isLowPressureRotOnly && level === 'critical' ? 'warn' : level);
    /**
     * One main-legend entry. With a second-level breakdown available it becomes a
     * lightweight button that opens the panel and highlights the matching column;
     * without one it stays a plain span so no dead control is rendered.
     */
    const legendItem = (dotClass, label, tokens, column) => {
        const content = (_jsxs(_Fragment, { children: [_jsx("span", { className: `${styles['legendDot'] ?? ''} ${dotClass}`, "aria-hidden": "true" }), label, " ", _jsx("b", { children: formatTokens(tokens) }), " (", shareOfActive(tokens), ")"] }));
        if (breakdown === undefined) {
            return _jsx("span", { className: styles['legendItem'], children: content });
        }
        return (_jsx("button", { type: "button", className: `${styles['legendItem'] ?? ''} ${styles['legendBtn'] ?? ''}`, onClick: () => { openBreakdownColumn(column); }, children: content }));
    };
    return (_jsxs("section", { id: CONTEXT_HEALTH_SECTION_ID, className: `${surface['surface']} ${styles['card']} ${flash ? (styles['cardFlash'] ?? '') : ''}`, "aria-label": t('contextHealth.card.title'), children: [_jsxs("div", { className: styles['cardHead'], children: [_jsxs("div", { className: styles['cardTitleGroup'], children: [_jsx("h3", { className: styles['cardTitle'], children: t('contextHealth.card.headingWithUsage', {
                                    active: formatTokens(composition.activeTokens),
                                    window: formatTokens(composition.contextWindow),
                                    pct: activePct.toFixed(1),
                                }) }), _jsx("span", { className: `${styles['levelBadge']} ${badgeClassOf(level)}`, children: t(`contextHealth.level.${level}`) }), _jsx("span", { className: styles['reasonChip'], children: reasonTextOf(snapshot, t) }), snapshot.isStreamingStale && (_jsx("span", { className: styles['metaTag'], children: t('contextHealth.card.streamingStale') })), composition.source === 'heuristic-fallback' && (_jsx("span", { className: styles['metaTag'], children: t('contextHealth.card.heuristicFallback') }))] }), _jsxs("div", { className: styles['cardActions'], children: [breakdown !== undefined && (_jsxs("button", { type: "button", className: styles['toggleBtn'], "aria-expanded": breakdownOpen, onClick: () => {
                                    userToggledBreakdownRef.current = true;
                                    setBreakdownOpen(prev => !prev);
                                }, children: [_jsx("span", { children: t('contextHealth.toggle.breakdown') }), _jsx("span", { "aria-hidden": "true", children: breakdownOpen ? '▴' : '▾' })] })), _jsxs("button", { type: "button", className: styles['toggleBtn'], "aria-expanded": axesOpen, onClick: () => {
                                    userToggledAxesRef.current = true;
                                    setAxesOpen(prev => !prev);
                                }, children: [_jsx("span", { children: t('contextHealth.toggle.axes') }), _jsx("span", { "aria-hidden": "true", children: axesOpen ? '▴' : '▾' })] }), _jsxs("button", { type: "button", className: styles['toggleBtn'], "aria-expanded": staleOpen, onClick: () => {
                                    userToggledStaleRef.current = true;
                                    setStaleOpen(prev => !prev);
                                }, children: [_jsx("span", { children: t('contextHealth.toggle.staleTop', { count: String(axes.rot.staleCount) }) }), _jsx("span", { "aria-hidden": "true", children: staleOpen ? '▴' : '▾' })] }), snapshot.toolAttribution !== undefined && (snapshot.toolAttribution.totalCalls > 0 || snapshot.toolAttribution.items.length > 0) && (_jsxs("button", { type: "button", className: styles['toggleBtn'], "aria-expanded": toolsOpen, "data-context-health-tools-toggle": true, onClick: () => {
                                    setToolsOpen(prev => {
                                        const next = !prev;
                                        if (next)
                                            pendingToolsScrollRef.current = true;
                                        return next;
                                    });
                                }, children: [_jsx("span", { children: t('contextHealth.toggle.tools', { count: String(snapshot.toolAttribution.totalCalls) }) }), _jsx("span", { "aria-hidden": "true", children: toolsOpen ? '▴' : '▾' })] }))] })] }), isTreeScope && (_jsx("p", { className: styles['scopeBanner'], children: t('contextHealth.card.mainSessionScopeNote') })), _jsxs("div", { className: styles['barWrap'], children: [_jsx(CompactionTriggerLabel, { composition: composition, windowTokens: windowTokens, triggerPct: triggerPct, t: t }), _jsxs("div", { className: styles['barTrack'], role: "img", "aria-label": t('contextHealth.card.title'), children: [hasSplitStatic ? (_jsxs(_Fragment, { children: [_jsx("div", { className: styles['segSystemPrompt'], style: { width: `${sysPromptPct.toFixed(2)}%` }, title: t('contextHealth.bar.systemPrompt') }), _jsx("div", { className: styles['segToolsDef'], style: { width: `${toolsDefPct.toFixed(2)}%` }, title: t('contextHealth.bar.toolsDef') }), _jsx("div", { className: styles['segChat'], style: { width: `${chatPct.toFixed(2)}%` }, title: t('contextHealth.bar.chatAndInjected') }), _jsx("div", { className: styles['segReasoning'], style: { width: `${reasoningPct.toFixed(2)}%` }, title: t('contextHealth.bar.reasoning') }), _jsx("div", { className: styles['segTools'], style: { width: `${toolsPct.toFixed(2)}%` }, title: t('contextHealth.bar.tools') })] })) : (_jsxs(_Fragment, { children: [_jsx("div", { className: styles['segSystem'], style: { width: `${sysPct.toFixed(2)}%` }, title: t('contextHealth.bar.system') }), _jsx("div", { className: styles['segChat'], style: { width: `${chatPct.toFixed(2)}%` }, title: t('contextHealth.bar.chat') }), _jsx("div", { className: styles['segReasoning'], style: { width: `${reasoningPct.toFixed(2)}%` }, title: t('contextHealth.bar.reasoning') }), _jsx("div", { className: styles['segTools'], style: { width: `${toolsPct.toFixed(2)}%` }, title: t('contextHealth.bar.tools') })] })), _jsx("div", { className: styles['segFree'], style: { width: `${freePct.toFixed(2)}%` }, title: t('contextHealth.bar.free') }), _jsx("div", { className: styles['segCompactReserve'], style: { width: `${compactReservePct.toFixed(2)}%` }, title: t('contextHealth.bar.reserve') }), _jsx("div", { className: styles['segOutputReserve'], style: { width: `${outputReservePct.toFixed(2)}%` }, title: t('contextHealth.bar.reserve') })] }), _jsx("div", { className: styles['triggerLine'], style: { left: `${triggerPct.toFixed(1)}%` }, "aria-hidden": "true" })] }), _jsxs("div", { className: styles['legend'], children: [hasSplitStatic ? (_jsxs(_Fragment, { children: [legendItem(styles['segSystemPrompt'] ?? '', t('contextHealth.bar.systemPrompt'), sysPromptTokens, 'fixed'), legendItem(styles['segToolsDef'] ?? '', t('contextHealth.bar.toolsDef'), toolsDefTokens, 'fixed'), legendItem(styles['segChat'] ?? '', t('contextHealth.bar.chatAndInjected'), composition.buckets.conversationAndInjectedTokens, 'dynamic'), composition.buckets.activeReasoningTokens > 0
                                && legendItem(styles['segReasoning'] ?? '', t('contextHealth.bar.reasoning'), composition.buckets.activeReasoningTokens, 'dynamic'), legendItem(styles['segTools'] ?? '', t('contextHealth.bar.tools'), composition.buckets.toolCallsAndResultsTokens, 'dynamic')] })) : (_jsxs(_Fragment, { children: [legendItem(styles['segSystem'] ?? '', t('contextHealth.bar.system'), composition.buckets.systemAndToolsDefTokens, 'fixed'), legendItem(styles['segChat'] ?? '', t('contextHealth.bar.chat'), composition.buckets.conversationAndInjectedTokens, 'dynamic'), composition.buckets.activeReasoningTokens > 0
                                && legendItem(styles['segReasoning'] ?? '', t('contextHealth.bar.reasoning'), composition.buckets.activeReasoningTokens, 'dynamic'), legendItem(styles['segTools'] ?? '', t('contextHealth.bar.tools'), composition.buckets.toolCallsAndResultsTokens, 'dynamic')] })), _jsxs("span", { className: styles['legendItem'], children: [_jsx("span", { className: `${styles['legendSwatch']} ${styles['segCompactReserve']}`, "aria-hidden": "true" }), t('contextHealth.bar.reserve')] })] }), breakdown?.lastStaticShift !== undefined && (_jsx(LastStaticShiftBanner, { shift: breakdown.lastStaticShift, t: t })), breakdownOpen && breakdown !== undefined && (_jsx(ContextCompositionDetailPanel, { composition: composition, breakdown: breakdown, staleCount: axes.rot.staleCount, staleTokens: axes.rot.staleTokens, highlightColumn: highlightColumn, ...(axes.rot.staleCount > 0
                    ? {
                        onOpenStale: () => {
                            userToggledStaleRef.current = true;
                            setStaleOpen(true);
                        },
                    }
                    : {}), t: t }, snapshot.sessionId)), _jsxs("div", { className: styles['kpiGrid'], children: [_jsxs("div", { className: styles['kpiCard'], children: [_jsxs("div", { className: styles['kpiTop'], children: [_jsx("span", { children: t('contextHealth.kpi.avoidableWaste') }), hasAvoidableWaste && avoidableWaste.shareOfSessionCost !== null && (_jsx("span", { className: `${styles['axisPrimary']} ${badgeClassOf(level)}`, children: t('contextHealth.kpi.wasteShare', { pct: formatPct(avoidableWaste.shareOfSessionCost) }) }))] }), _jsx("div", { className: `${styles['kpiValue']} ${toneClassOf(level)}`, children: pricingReliable ? formatHealthAmount(avoidableWaste.total, currency) : '—' }), _jsx("div", { className: styles['kpiSub'], children: pricingReliable
                                    ? (hasAvoidableWaste
                                        ? t('contextHealth.kpi.wasteBreak', {
                                            cache: formatHealthAmount(avoidableWaste.cacheWasteCost, currency),
                                            stale: formatHealthAmount(avoidableWaste.staleDragCost, currency),
                                            retry: formatHealthAmount(avoidableWaste.failedRetryCost, currency),
                                        })
                                        : t('contextHealth.kpi.wasteNone'))
                                    : t('contextHealth.kpi.unpriced') })] }), _jsxs("div", { className: styles['kpiCard'], children: [_jsxs("div", { className: styles['kpiTop'], children: [_jsx("span", { children: pricingReliable && economics.turnFloorCost !== null
                                            ? t('contextHealth.kpi.turnFloor')
                                            : t('contextHealth.kpi.turnFloorTokens') }), _jsx("span", { className: styles['metaTag'], children: t('contextHealth.kpi.effectivePressure', { pct: formatPct(axes.pressure.effectivePressure) }) })] }), _jsx("div", { className: `${styles['kpiValue']} ${toneClassOf(axes.pressure.level)}`, children: pricingReliable && economics.turnFloorCost !== null
                                    ? t('contextHealth.kpi.perTurn', {
                                        amount: formatHealthAmount(economics.turnFloorCost, currency, { preciseSmall: true }),
                                    })
                                    : t('contextHealth.kpi.perTurnTokens', {
                                        tokens: formatTokens(composition.activeTokens),
                                    }) }), _jsxs("div", { className: styles['kpiSub'], children: [t('contextHealth.kpi.tokensToTrigger', { tokens: formatTokens(economics.tokensToTrigger) }), economics.estimatedTurnsToTrigger !== null
                                        && economics.estimatedTurnsToTrigger <= TURNS_TO_TRIGGER_DISPLAY_MAX
                                        ? t('contextHealth.kpi.turnsToTrigger', { turns: String(economics.estimatedTurnsToTrigger) })
                                        : ''] })] }), _jsxs("div", { className: styles['kpiCard'], children: [_jsxs("div", { className: styles['kpiTop'], children: [_jsx("span", { children: t('contextHealth.kpi.breakEven') }), economics.breakEvenBreakdown !== null && (_jsxs("button", { type: "button", className: styles['formulaBtn'], "aria-expanded": formulaOpen, onClick: () => setFormulaOpen(prev => !prev), children: [t('contextHealth.kpi.formulaToggle'), " ", formulaOpen ? '▴' : '▾'] }))] }), _jsx("div", { className: styles['kpiValue'], children: breakEvenHeadline }), _jsx("div", { className: styles['kpiSub'], children: breakEvenAdvice })] })] }), formulaOpen && formulaText !== '' && (_jsx("div", { className: styles['formulaBox'], children: formulaText })), axesOpen && (_jsxs("div", { className: styles['axesGrid'], children: [_jsxs("div", { className: styles['axisCard'], children: [_jsxs("div", { className: styles['axisHead'], children: [_jsx("span", { className: styles['axisTitle'], children: t('contextHealth.axis.locality.title') }), _jsx("span", { className: `${styles['axisPrimary']} ${badgeClassOf(axes.locality.level)}`, children: axes.locality.recentAvgPrefixRetention !== null
                                            ? t('contextHealth.axis.locality.primary', { pct: formatPct(axes.locality.recentAvgPrefixRetention) })
                                            : t('contextHealth.axis.locality.primaryNone') })] }), _jsx("div", { className: `${styles['axisSecondary']} ${toneClassOf(axes.locality.level)}`, children: pricingReliable
                                    ? (hasCacheWaste
                                        ? t('contextHealth.axis.locality.secondary', {
                                            amount: formatHealthAmount(axes.locality.cacheWasteCost, currency),
                                        })
                                        : t('contextHealth.axis.locality.secondaryNone'))
                                    : t('contextHealth.axis.locality.secondaryTurns', { count: String(axes.locality.steadyTurnCount) }) }), _jsx("p", { className: styles['axisDetail'], children: localityDetail })] }), _jsxs("div", { className: styles['axisCard'], children: [_jsxs("div", { className: styles['axisHead'], children: [_jsx("span", { className: styles['axisTitle'], children: t('contextHealth.axis.rot.title') }), _jsx("span", { className: `${styles['axisPrimary']} ${badgeClassOf(axes.rot.level)}`, children: axes.rot.staleTaxRatio !== null
                                            ? t('contextHealth.axis.rot.primaryTax', { pct: formatPct(axes.rot.staleTaxRatio) })
                                            : t('contextHealth.axis.rot.primaryRot', { pct: formatPct(axes.rot.rotRatio) }) })] }), _jsx("div", { className: `${styles['axisSecondary']} ${toneClassOf(axes.rot.level)}`, children: axes.rot.staleTokens > 0
                                    ? (axes.rot.staleTaxRatio !== null
                                        ? t('contextHealth.axis.rot.secondary', {
                                            pct: formatPct(axes.rot.rotRatio),
                                            tokens: formatTokens(axes.rot.staleTokens),
                                        })
                                        : t('contextHealth.axis.rot.secondaryTokens', {
                                            tokens: formatTokens(axes.rot.staleTokens),
                                        }))
                                    : t('contextHealth.axis.rot.secondaryNone') }), _jsx("p", { className: styles['axisDetail'], children: rotDetail })] }), _jsxs("div", { className: styles['axisCard'], children: [_jsxs("div", { className: styles['axisHead'], children: [_jsx("span", { className: styles['axisTitle'], children: t('contextHealth.axis.pressure.title') }), _jsx("span", { className: `${styles['axisPrimary']} ${badgeClassOf(axes.pressure.level)}`, children: t('contextHealth.axis.pressure.primary', { pct: formatPct(axes.pressure.effectivePressure) }) })] }), _jsx("div", { className: `${styles['axisSecondary']} ${toneClassOf(axes.pressure.level)}`, children: pressureSecondary }), _jsx("p", { className: styles['axisDetail'], children: pressureDetail })] })] })), staleOpen && (_jsxs("div", { className: styles['stalePanel'], children: [_jsxs("div", { className: styles['staleHeader'], children: [_jsx("span", { children: isIntraTurnRot
                                    ? t('contextHealth.stale.headerIntraTurn', {
                                        steps: String(intraTurnSteps),
                                        count: String(axes.rot.staleCount),
                                    })
                                    : t('contextHealth.stale.header', {
                                        tau: String(axes.rot.graceTurnsTau),
                                        count: String(axes.rot.staleCount),
                                    }) }), _jsx("span", { className: `${styles['staleTotal']} ${toneClassOf(axes.rot.level)}`, children: pricingReliable && axes.rot.staleDragCost !== null
                                    ? t('contextHealth.stale.totalCost', {
                                        amount: formatHealthAmount(axes.rot.staleDragCost, currency),
                                    })
                                    : t('contextHealth.stale.totalTokens', { tokens: formatTokens(axes.rot.staleTokens) }) })] }), axes.rot.topStaleItems.length === 0
                        ? (_jsx("div", { className: styles['staleEmpty'], children: t('contextHealth.stale.empty', {
                                tau: String(axes.rot.graceTurnsTau),
                                steps: String(intraTurnSteps),
                            }) }))
                        : (_jsxs(_Fragment, { children: [_jsx("div", { className: styles['staleList'], children: (staleExpandedAll ? axes.rot.topStaleItems : axes.rot.topStaleItems.slice(0, 3)).map((item, idx) => {
                                        const callId = item.callId;
                                        const canInspect = onInspectCall !== undefined && callId !== undefined && callId !== '';
                                        return (_jsxs("div", { className: styles['staleRow'], children: [_jsxs("div", { className: styles['staleLeft'], children: [_jsx("span", { className: styles['staleRank'], children: idx + 1 }), _jsx("span", { className: styles['staleTool'], children: item.toolName }), _jsx(HoverHint, { label: item.targetSummary, side: "top", maxWidth: 420, children: _jsx("span", { className: styles['staleTarget'], children: item.targetSummary }) })] }), _jsxs("div", { className: styles['staleRight'], children: [_jsx("span", { className: styles['staleMeta'], children: item.overAgeTurns < item.stayedTurns
                                                                ? t('contextHealth.stale.metaBilled', {
                                                                    size: formatTokens(item.estimatedTokens),
                                                                    stayed: String(item.stayedTurns),
                                                                    overAge: String(item.overAgeTurns),
                                                                })
                                                                : t('contextHealth.stale.meta', {
                                                                    size: formatTokens(item.estimatedTokens),
                                                                    stayed: String(item.stayedTurns),
                                                                }) }), pricingReliable && item.dragCost !== null && (_jsx("span", { className: `${styles['staleCost']} ${toneClassOf(axes.rot.level)}`, children: t('contextHealth.stale.dragCost', {
                                                                amount: formatHealthAmount(item.dragCost, currency),
                                                            }) })), canInspect && (_jsx("button", { type: "button", className: styles['staleInspectBtn'], title: t('contextHealth.stale.inspectTitle'), onClick: () => onInspectCall(callId, item.seq), children: t('contextHealth.stale.inspect') }))] })] }, `${callId ?? item.toolName}-${item.targetSummary}-${String(idx)}`));
                                    }) }), axes.rot.topStaleItems.length > 3 && (_jsx("div", { className: styles['staleFooter'], children: _jsx("button", { type: "button", className: styles['staleMoreBtn'], "aria-expanded": staleExpandedAll, onClick: () => setStaleExpandedAll(prev => !prev), children: staleExpandedAll
                                            ? t('contextHealth.stale.showLess')
                                            : (axes.rot.staleCount > axes.rot.topStaleItems.length
                                                ? t('contextHealth.stale.showMoreCapped', {
                                                    shown: String(axes.rot.topStaleItems.length),
                                                    total: String(axes.rot.staleCount),
                                                })
                                                : t('contextHealth.stale.showMore', {
                                                    rest: String(axes.rot.topStaleItems.length - 3),
                                                })) }) }))] }))] })), toolsOpen && snapshot.toolAttribution !== undefined && (_jsx("div", { ref: toolsPanelRef, className: styles['toolsSectionWrap'], children: _jsx(ToolAttributionPanel, { variant: "session", resetKey: snapshot.sessionId, currency: currency, items: snapshot.toolAttribution.items, rereadTokens: snapshot.toolAttribution.rereadTokens, ...(snapshot.toolAttribution.schemaTokensBySource !== undefined
                        ? { schemaTokensBySource: snapshot.toolAttribution.schemaTokensBySource }
                        : {}), ...(onInspectCall !== undefined ? { onInspectCall } : {}), t: t }) })), _jsxs("div", { className: styles['footer'], children: [_jsxs("div", { className: styles['footerMain'], children: [_jsx("span", { className: `${styles['advice']} ${adviceToneClass}`, children: adviceTextOf(snapshot, t) }), compactError !== null && (_jsx("span", { className: styles['compactError'], role: "alert", children: compactError }))] }), _jsxs("div", { className: styles['footerActions'], children: [(compacting || (onCompactNow !== undefined && shouldOfferManualCompact(snapshot))) && (_jsx("button", { type: "button", className: `${styles['compactNowBtn']} ${level === 'critical' ? (styles['compactNowBtnCritical'] ?? '') : (styles['compactNowBtnWarn'] ?? '')}`, title: t('contextHealth.footer.compactNowTitle'), disabled: compacting, "aria-busy": compacting || undefined, onClick: () => { void handleCompactNow(); }, children: compacting ? t('contextHealth.footer.compacting') : t('contextHealth.footer.compactNow') })), _jsx(BasisMethodologyHint, { tau: String(axes.rot.graceTurnsTau), steps: String(intraTurnSteps), t: t })] })] })] }));
});
//# sourceMappingURL=ContextHealthCard.js.map