import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Custom Chat tool rows for `compact_context` and `defer_compaction` registered
 * against the host's keyed `tool.call.toolview` slot.
 *
 * Surfaces the model's explicit consent or short deferral reason right on the
 * collapsed 24px row (matching DSH native ToolRow rhythm) so users can follow
 * the plugin <-> model collaboration directly in the live conversation flow.
 *
 * @module token-usage/client/CompactionToolRows
 */
import { useMemo, useState } from 'react';
import { formatTokens } from "./format.js";
import css from './CompactionToolRows.module.css';
function asRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
        ? value
        : undefined;
}
function parseArgs(block) {
    const raw = block.call?.argsRaw ?? block.argsRaw;
    if (typeof raw === 'string' && raw.trim() !== '') {
        try {
            return asRecord(JSON.parse(raw));
        }
        catch {
            // Mid-stream partial JSON; fall through to PartialArguments value if present.
        }
    }
    return asRecord(block.args?.value);
}
function parseResultJson(block) {
    const meta = asRecord(block.meta);
    if (meta !== undefined)
        return meta;
    if (!Array.isArray(block.content))
        return undefined;
    const text = block.content
        .filter(part => part?.type === 'text' && typeof part.text === 'string')
        .map(part => part.text)
        .join('')
        .trim();
    if (text === '')
        return undefined;
    try {
        return asRecord(JSON.parse(text));
    }
    catch {
        return undefined;
    }
}
function useRowDisclosure(external) {
    const [localExpanded, setLocalExpanded] = useState(false);
    if (typeof external === 'function')
        return external();
    return {
        expanded: localExpanded,
        toggle: () => { setLocalExpanded(prev => !prev); },
    };
}
function Chevron({ open }) {
    return (_jsx("svg", { className: open ? `${css.chevron} ${css.chevronOpen}` : css.chevron, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "1.6", "aria-hidden": "true", children: _jsx("path", { d: "M6 4l4 4-4 4", strokeLinecap: "round", strokeLinejoin: "round" }) }));
}
function CheckIcon() {
    return (_jsxs("svg", { width: "14", height: "14", viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "1.6", "aria-hidden": "true", children: [_jsx("circle", { cx: "8", cy: "8", r: "6" }), _jsx("path", { d: "M5.5 8.2 7.2 10l3.3-3.6", strokeLinecap: "round", strokeLinejoin: "round" })] }));
}
function DeferIcon() {
    return (_jsxs("svg", { width: "14", height: "14", viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "1.6", "aria-hidden": "true", children: [_jsx("circle", { cx: "8", cy: "8", r: "6" }), _jsx("path", { d: "M5.5 8h5", strokeLinecap: "round" })] }));
}
function AdvisoryIcon() {
    return (_jsxs("svg", { width: "14", height: "14", viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "1.6", "aria-hidden": "true", children: [_jsx("circle", { cx: "8", cy: "8", r: "6" }), _jsx("path", { d: "M8 5.2v3.3", strokeLinecap: "round" }), _jsx("circle", { cx: "8", cy: "10.9", r: "0.7", fill: "currentColor", stroke: "none" })] }));
}
/** Custom Chat tool row for `compact_context` (model accepted/scheduled compaction). */
export function CompactContextToolRow({ phase, block, useDisclosure, t }) {
    const { expanded, toggle } = useRowDisclosure(useDisclosure);
    const args = useMemo(() => parseArgs(block), [block]);
    const result = useMemo(() => (phase === 'result' ? parseResultJson(block) : undefined), [phase, block]);
    const isError = phase === 'result' && block.isError === true;
    const status = typeof result?.['status'] === 'string' ? result['status'] : (phase === 'result' ? 'scheduled' : 'running');
    const mode = typeof result?.['mode'] === 'string'
        ? result['mode']
        : (typeof args?.['retain_recent'] === 'string' ? args['retain_recent'] : 'normal');
    const modeLabel = mode === 'aggressive'
        ? t('chatTool.mode.aggressive')
        : mode === 'normal'
            ? t('chatTool.mode.normal')
            : mode;
    const reason = typeof args?.['reason'] === 'string' ? args['reason'].trim() : '';
    const preserveNotes = typeof args?.['preserve_notes'] === 'string' ? args['preserve_notes'].trim() : '';
    const compactable = typeof result?.['estimatedCompactableTokens'] === 'number'
        ? result['estimatedCompactableTokens']
        : undefined;
    const activeBefore = typeof result?.['activeTokensBefore'] === 'number'
        ? result['activeTokensBefore']
        : undefined;
    const badgeLabel = isError
        ? t('chatTool.compact.statusFailed')
        : phase !== 'result'
            ? t('chatTool.compact.statusRunning')
            : status === 'scheduled'
                ? t('chatTool.compact.statusScheduled')
                : status === 'skipped'
                    ? t('chatTool.compact.statusSkipped')
                    : t('chatTool.compact.statusDisabled');
    const toneClass = isError
        ? { icon: css.iconError, badge: css.badgeError }
        : status === 'scheduled' || phase !== 'result'
            ? { icon: css.iconAccepted, badge: css.badgeAccepted }
            : { icon: css.iconMuted, badge: css.badgeMuted };
    const metaParts = [modeLabel];
    if (compactable !== undefined && compactable > 0) {
        metaParts.push(t('chatTool.compact.estCompactable', { tokens: formatTokens(compactable) }));
    }
    return (_jsxs("div", { className: css.root, "data-token-usage-tool": "compact_context", children: [_jsxs("button", { type: "button", className: css.trigger, "aria-expanded": expanded, onClick: toggle, children: [_jsx("span", { className: `${css.icon} ${toneClass.icon}`, children: _jsx(CheckIcon, {}) }), _jsx("span", { className: css.title, children: t('chatTool.title') }), _jsx("span", { className: css.sep, "aria-hidden": "true" }), _jsx("span", { className: `${css.badge} ${toneClass.badge}`, children: badgeLabel }), reason !== '' && (_jsxs(_Fragment, { children: [_jsx("span", { className: css.sep, "aria-hidden": "true" }), _jsx("span", { className: css.reason, title: reason, children: t('chatTool.quote', { text: reason }) })] })), _jsxs("span", { className: css.meta, children: ["\u00B7 ", metaParts.join(' · ')] }), _jsx(Chevron, { open: expanded })] }), expanded && (_jsxs("div", { className: css.body, children: [_jsxs("div", { className: css.kvGrid, children: [_jsxs("div", { className: css.kvRow, children: [_jsx("span", { className: css.kvKey, children: t('chatTool.field.tool') }), _jsx("code", { className: css.kvVal, children: "compact_context" })] }), _jsxs("div", { className: css.kvRow, children: [_jsx("span", { className: css.kvKey, children: t('chatTool.field.mode') }), _jsx("span", { className: css.kvVal, children: modeLabel })] }), activeBefore !== undefined && activeBefore > 0 && (_jsxs("div", { className: css.kvRow, children: [_jsx("span", { className: css.kvKey, children: t('chatTool.field.activeBefore') }), _jsx("span", { className: css.kvVal, children: formatTokens(activeBefore) })] })), compactable !== undefined && compactable > 0 && (_jsxs("div", { className: css.kvRow, children: [_jsx("span", { className: css.kvKey, children: t('chatTool.field.compactable') }), _jsxs("span", { className: css.kvVal, children: ["~", formatTokens(compactable)] })] }))] }), preserveNotes !== '' && (_jsxs("div", { className: css.notesWrap, children: [_jsx("div", { className: css.notesTitle, children: t('chatTool.field.preserveNotes') }), _jsx("pre", { className: css.notesBody, children: preserveNotes })] }))] }))] }));
}
/** Custom Chat tool row for `defer_compaction` (model explicitly declined compaction with short reason). */
export function DeferCompactionToolRow({ phase, block, useDisclosure, t }) {
    const { expanded, toggle } = useRowDisclosure(useDisclosure);
    const args = useMemo(() => parseArgs(block), [block]);
    const result = useMemo(() => (phase === 'result' ? parseResultJson(block) : undefined), [phase, block]);
    const isError = phase === 'result' && block.isError === true;
    const status = typeof result?.['status'] === 'string' ? result['status'] : (phase === 'result' ? 'recorded' : 'running');
    const reason = (typeof result?.['reason'] === 'string' && result['reason'].trim() !== ''
        ? result['reason'].trim()
        : typeof args?.['reason'] === 'string' ? args['reason'].trim() : '');
    const cooldownSteps = typeof result?.['cooldownSteps'] === 'number' ? result['cooldownSteps'] : undefined;
    const advisoryLevel = result?.['advisoryLevel'] === 'critical' || result?.['advisoryLevel'] === 'warn'
        ? result['advisoryLevel']
        : undefined;
    const occupancyPct = typeof result?.['occupancyPct'] === 'number' && result['occupancyPct'] > 0
        ? result['occupancyPct']
        : undefined;
    const badgeLabel = isError
        ? t('chatTool.defer.statusFailed')
        : status === 'disabled'
            ? t('chatTool.defer.statusDisabled')
            : t('chatTool.defer.statusDeclined');
    const toneClass = isError
        ? { icon: css.iconError, badge: css.badgeError }
        : status === 'disabled'
            ? { icon: css.iconMuted, badge: css.badgeMuted }
            : { icon: css.iconDeferred, badge: css.badgeDeferred };
    return (_jsxs("div", { className: css.root, "data-token-usage-tool": "defer_compaction", children: [_jsxs("button", { type: "button", className: css.trigger, "aria-expanded": expanded, onClick: toggle, children: [_jsx("span", { className: `${css.icon} ${toneClass.icon}`, children: _jsx(DeferIcon, {}) }), _jsx("span", { className: css.title, children: t('chatTool.title') }), _jsx("span", { className: css.sep, "aria-hidden": "true" }), _jsx("span", { className: `${css.badge} ${toneClass.badge}`, children: badgeLabel }), reason !== '' && (_jsxs(_Fragment, { children: [_jsx("span", { className: css.sep, "aria-hidden": "true" }), _jsx("span", { className: css.reason, title: reason, children: t('chatTool.quote', { text: reason }) })] })), cooldownSteps !== undefined && cooldownSteps > 0 && (_jsxs("span", { className: css.meta, children: ["\u00B7 ", t('chatTool.defer.cooldown', { steps: String(cooldownSteps) })] })), _jsx(Chevron, { open: expanded })] }), expanded && (_jsx("div", { className: css.body, children: _jsxs("div", { className: css.kvGrid, children: [_jsxs("div", { className: css.kvRow, children: [_jsx("span", { className: css.kvKey, children: t('chatTool.field.tool') }), _jsx("code", { className: css.kvVal, children: "defer_compaction" })] }), reason !== '' && (_jsxs("div", { className: css.kvRow, children: [_jsx("span", { className: css.kvKey, children: t('chatTool.field.reason') }), _jsx("span", { className: css.kvVal, title: reason, children: reason })] })), advisoryLevel !== undefined && (_jsxs("div", { className: css.kvRow, children: [_jsx("span", { className: css.kvKey, children: t('chatTool.field.advisory') }), _jsxs("span", { className: css.kvVal, children: [t(advisoryLevel === 'critical' ? 'advisory.level.critical' : 'advisory.level.warn'), occupancyPct !== undefined ? ` · ${String(occupancyPct)}%` : ''] })] })), cooldownSteps !== undefined && cooldownSteps > 0 && (_jsxs("div", { className: css.kvRow, children: [_jsx("span", { className: css.kvKey, children: t('chatTool.field.policy') }), _jsx("span", { className: css.kvVal, children: t('chatTool.defer.cooldownDetail', { steps: String(cooldownSteps) }) })] }))] }) }))] }));
}
function readFiniteNum(record, key) {
    const val = record[key];
    return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}
function extractContentText(content) {
    if (!Array.isArray(content))
        return '';
    return content
        .filter(block => block?.type === 'text' && typeof block.text === 'string')
        .map(block => block.text)
        .join('')
        .trim();
}
/**
 * Parse either the structured `source.advisory` metadata (new sessions) or the
 * legacy English `source.summary` string (previously persisted sessions) so
 * every advisory row localizes cleanly to the active UI language.
 */
function parseAdvisoryView(source, content) {
    const rawText = extractContentText(content);
    const src = asRecord(source);
    const meta = asRecord(src?.['advisory']);
    if (meta?.['kind'] === 'failure') {
        return {
            kind: 'failure',
            level: 'warn',
            ...(typeof meta['reason'] === 'string' && meta['reason'].trim() !== ''
                ? { failureReason: meta['reason'].trim() }
                : {}),
            rawText,
        };
    }
    if (meta?.['kind'] === 'advisory') {
        const level = meta['level'] === 'critical' ? 'critical' : 'warn';
        const compactableTokens = readFiniteNum(meta, 'compactableTokens');
        const pressurePct = readFiniteNum(meta, 'pressurePct');
        const activeTokens = readFiniteNum(meta, 'activeTokens');
        const windowTokens = readFiniteNum(meta, 'windowTokens');
        const staleCount = readFiniteNum(meta, 'staleCount');
        const staleTokens = readFiniteNum(meta, 'staleTokens');
        const staleRatioPct = readFiniteNum(meta, 'staleRatioPct');
        const hostPrunedCount = readFiniteNum(meta, 'hostPrunedCount');
        const hostPrunedTokens = readFiniteNum(meta, 'hostPrunedTokens');
        return {
            kind: 'advisory',
            level,
            ...(typeof meta['triggerReason'] === 'string' ? { triggerReason: meta['triggerReason'] } : {}),
            ...(pressurePct !== undefined ? { pressurePct } : {}),
            ...(activeTokens !== undefined ? { activeTokens } : {}),
            ...(windowTokens !== undefined ? { windowTokens } : {}),
            ...(compactableTokens !== undefined && compactableTokens > 0
                ? { compactableText: formatTokens(compactableTokens) }
                : {}),
            ...(staleCount !== undefined ? { staleCount } : {}),
            ...(staleTokens !== undefined ? { staleTokens } : {}),
            ...(staleRatioPct !== undefined ? { staleRatioPct } : {}),
            ...(hostPrunedCount !== undefined ? { hostPrunedCount } : {}),
            ...(hostPrunedTokens !== undefined ? { hostPrunedTokens } : {}),
            rawText,
        };
    }
    // Legacy fallback: parse previously persisted English `source.summary`.
    const summary = typeof src?.['summary'] === 'string' ? src['summary'] : '';
    if (/skipped\/failed/i.test(summary) || /did not run/i.test(rawText)) {
        const reasonMatch = /did not run \(([^)]+)\)/i.exec(rawText);
        return {
            kind: 'failure',
            level: 'warn',
            ...(reasonMatch?.[1] !== undefined ? { failureReason: reasonMatch[1].trim() } : {}),
            rawText,
        };
    }
    const level = /\[CRITICAL\]/i.test(summary) ? 'critical' : 'warn';
    const pruneMatch = /Host pruned (\d+) tool result/i.exec(summary);
    const pressureMatch = /Window pressure (\d+)%/i.exec(summary);
    const occupancyMatch = /(\d+)% occupancy/i.exec(summary);
    const staleMatch = /Stale tools (\d+)%/i.exec(summary);
    const compactableMatch = /~([0-9.]+[KM]?)\s+compactable/i.exec(summary);
    const pressurePct = pressureMatch?.[1] !== undefined
        ? Number(pressureMatch[1])
        : occupancyMatch?.[1] !== undefined
            ? Number(occupancyMatch[1])
            : undefined;
    const staleRatioPct = staleMatch?.[1] !== undefined ? Number(staleMatch[1]) : undefined;
    const hostPrunedCount = pruneMatch?.[1] !== undefined ? Number(pruneMatch[1]) : undefined;
    const triggerReason = hostPrunedCount !== undefined
        ? 'host-prune-only'
        : staleRatioPct !== undefined
            ? 'axis-rot'
            : pressureMatch !== null || summary.includes('multiplier-pressure-x-locality')
                ? (summary.includes('multiplier-pressure-x-locality') ? 'multiplier-pressure-x-locality' : 'axis-pressure')
                : undefined;
    return {
        kind: 'advisory',
        level,
        ...(triggerReason !== undefined ? { triggerReason } : {}),
        ...(pressurePct !== undefined && Number.isFinite(pressurePct) ? { pressurePct } : {}),
        ...(compactableMatch?.[1] !== undefined ? { compactableText: compactableMatch[1] } : {}),
        ...(staleRatioPct !== undefined && Number.isFinite(staleRatioPct) ? { staleRatioPct } : {}),
        ...(hostPrunedCount !== undefined && Number.isFinite(hostPrunedCount) ? { hostPrunedCount } : {}),
        rawText,
    };
}
/**
 * Custom localized Chat row for `token-usage-context-advisory` injections.
 * Replaces the generic `ContextInjectionRow` (which prints raw `source.kind`
 * and English summary text) with a native-rhythm 24px disclosure row whose
 * labels and metrics follow the active UI locale.
 */
export function ContextAdvisoryNodeView({ node, t }) {
    const [expanded, setExpanded] = useState(false);
    const [rawOpen, setRawOpen] = useState(false);
    const data = node.data;
    const parsed = useMemo(() => parseAdvisoryView(data.source, data.content), [data.source, data.content]);
    const isFailure = parsed.kind === 'failure';
    const isHostPrune = !isFailure && parsed.triggerReason === 'host-prune-only';
    const titleText = isFailure ? t('chatAdvisory.titleFailure') : t('chatAdvisory.title');
    const badgeText = isFailure
        ? t('chatAdvisory.badge.failure')
        : isHostPrune
            ? t('chatAdvisory.badge.hostPrune')
            : parsed.level === 'critical'
                ? t('chatAdvisory.badge.critical')
                : t('chatAdvisory.badge.warn');
    const toneClass = isFailure
        ? { icon: css.iconMuted, badge: css.badgeMuted }
        : parsed.level === 'critical'
            ? { icon: css.iconError, badge: css.badgeError }
            : { icon: css.iconWarn, badge: css.badgeWarn };
    let primarySummary;
    if (isFailure) {
        primarySummary = t('chatAdvisory.failureSummary');
    }
    else if (isHostPrune && parsed.hostPrunedCount !== undefined) {
        primarySummary = t('chatAdvisory.trigger.hostPrune', { count: String(parsed.hostPrunedCount) });
    }
    else if (parsed.triggerReason === 'axis-rot' || parsed.triggerReason === 'intra-turn-step-rot') {
        primarySummary = parsed.staleRatioPct !== undefined
            ? t('chatAdvisory.trigger.rot', { pct: String(parsed.staleRatioPct) })
            : t('chatAdvisory.trigger.rotNoPct');
    }
    else if (parsed.triggerReason === 'multiplier-pressure-x-locality' && parsed.pressurePct !== undefined) {
        primarySummary = t('chatAdvisory.trigger.multiplier', { pct: String(parsed.pressurePct) });
    }
    else if (parsed.pressurePct !== undefined) {
        primarySummary = t('chatAdvisory.trigger.pressure', { pct: String(parsed.pressurePct) });
    }
    else {
        primarySummary = t('chatAdvisory.trigger.generic');
    }
    const metaParts = [];
    if (!isFailure) {
        if (parsed.pressurePct !== undefined
            && (isHostPrune || parsed.triggerReason === 'axis-rot' || parsed.triggerReason === 'intra-turn-step-rot')) {
            metaParts.push(t('chatAdvisory.meta.occupancy', { pct: String(parsed.pressurePct) }));
        }
        if (parsed.compactableText !== undefined && parsed.compactableText !== '') {
            metaParts.push(t('chatAdvisory.meta.compactable', { tokens: parsed.compactableText }));
        }
    }
    return (_jsxs("div", { className: css.root, "data-token-usage-advisory": isFailure ? 'failure' : parsed.level, children: [_jsxs("button", { type: "button", className: css.trigger, "aria-expanded": expanded, onClick: () => { setExpanded(prev => !prev); }, children: [_jsx("span", { className: `${css.icon} ${toneClass.icon}`, children: _jsx(AdvisoryIcon, {}) }), _jsx("span", { className: css.title, children: titleText }), _jsx("span", { className: css.sep, "aria-hidden": "true" }), _jsx("span", { className: `${css.badge} ${toneClass.badge}`, children: badgeText }), _jsx("span", { className: css.sep, "aria-hidden": "true" }), _jsx("span", { className: css.reason, title: primarySummary, children: primarySummary }), metaParts.length > 0 && (_jsxs("span", { className: css.meta, children: ["\u00B7 ", metaParts.join(' · ')] })), _jsx(Chevron, { open: expanded })] }), expanded && (_jsxs("div", { className: css.body, children: [_jsxs("div", { className: css.kvGrid, children: [_jsxs("div", { className: css.kvRow, children: [_jsx("span", { className: css.kvKey, children: t('chatAdvisory.field.trigger') }), _jsx("span", { className: css.kvVal, children: primarySummary })] }), isFailure && parsed.failureReason !== undefined && (_jsxs("div", { className: css.kvRow, children: [_jsx("span", { className: css.kvKey, children: t('chatAdvisory.field.failureReason') }), _jsx("span", { className: css.kvVal, title: parsed.failureReason, children: parsed.failureReason })] })), !isFailure && parsed.activeTokens !== undefined && parsed.windowTokens !== undefined && parsed.windowTokens > 0 && (_jsxs("div", { className: css.kvRow, children: [_jsx("span", { className: css.kvKey, children: t('chatAdvisory.field.occupancy') }), _jsx("span", { className: css.kvVal, children: `${formatTokens(parsed.activeTokens)} / ${formatTokens(parsed.windowTokens)}` })] })), !isFailure && parsed.pressurePct !== undefined && (_jsxs("div", { className: css.kvRow, children: [_jsx("span", { className: css.kvKey, children: t('chatAdvisory.field.pressure') }), _jsx("span", { className: css.kvVal, children: `${String(parsed.pressurePct)}%` })] })), !isFailure && parsed.compactableText !== undefined && (_jsxs("div", { className: css.kvRow, children: [_jsx("span", { className: css.kvKey, children: t('chatAdvisory.field.compactable') }), _jsxs("span", { className: css.kvVal, children: ["~", parsed.compactableText] })] })), !isFailure && parsed.staleCount !== undefined && parsed.staleCount > 0 && parsed.staleTokens !== undefined && (_jsxs("div", { className: css.kvRow, children: [_jsx("span", { className: css.kvKey, children: t('chatAdvisory.field.stale') }), _jsx("span", { className: css.kvVal, children: t('chatAdvisory.field.staleValue', {
                                            count: String(parsed.staleCount),
                                            tokens: formatTokens(parsed.staleTokens),
                                            pct: String(parsed.staleRatioPct ?? 0),
                                        }) })] })), !isFailure && parsed.hostPrunedCount !== undefined && parsed.hostPrunedCount > 0 && (_jsxs("div", { className: css.kvRow, children: [_jsx("span", { className: css.kvKey, children: t('chatAdvisory.field.pruned') }), _jsx("span", { className: css.kvVal, children: parsed.hostPrunedTokens !== undefined && parsed.hostPrunedTokens > 0
                                            ? t('chatAdvisory.field.prunedValue', {
                                                count: String(parsed.hostPrunedCount),
                                                tokens: formatTokens(parsed.hostPrunedTokens),
                                            })
                                            : String(parsed.hostPrunedCount) })] }))] }), parsed.rawText !== '' && (_jsxs("div", { className: css.notesWrap, children: [_jsxs("button", { type: "button", className: css.rawToggle, "aria-expanded": rawOpen, onClick: () => { setRawOpen(prev => !prev); }, children: [_jsx("span", { children: t('chatAdvisory.rawPromptToggle') }), _jsx("span", { "aria-hidden": "true", children: rawOpen ? '▴' : '▾' })] }), rawOpen && (_jsx("pre", { className: css.rawPromptBody, children: parsed.rawText }))] }))] }))] }));
}
//# sourceMappingURL=CompactionToolRows.js.map