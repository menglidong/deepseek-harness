import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * The conversation usage tab's request pool (最新请求 / 实时请求): the
 * active-first request panel (items[0], six fixed metrics in order: cache hit,
 * input, output, first token, latency, speed — with cost / cache read /
 * cache write demoted to the footer) plus the history table of up to 19
 * earlier rows (columns frozen in order: origin, state, time, model, cache
 * hit, input, output, cache read, cache write, first token, latency, speed,
 * cost). The cache-write column is omitted when every visible request lacks
 * a reported write bucket.
 *
 * Every figure comes from the server snapshot (`requestDetails`) — the
 * component never re-derives rates or speeds, never runs its own clock
 * (in-flight elapsed is server-anchored), and never fills an unknown with a
 * zero or a session mean. Live streaming estimates carry explicit
 * `outputEstimated` / `speedEstimated` flags and render with a `~` prefix and
 * distinct accent until completion replaces them with settled provider counts.
 * The 「缓存过低」 label is a low-hit heuristic the
 * server already gated through every exclusion; its tooltip says so.
 *
 * @module token-usage/client/RequestPool
 */
import { Fragment, memo, useEffect, useRef, useState } from 'react';
import { CompactionRoiInline } from "./ContextHealthCard.js";
import { ExcludedCostValue } from "./ExcludedCostText.js";
import { HoverHint } from "./HoverHint.js";
import { FailureHint } from "./StatCard.js";
import { bandOf, failureCodeLabel, formatCost, formatCostExact, formatRequestDay, formatRequestRate, formatRequestRateExact, formatTimeOfDay, formatTokens, formatTtft, isSubCentCost, requestDayKey } from "./format.js";
import { bandClassOf } from "./HitRateText.js";
import styles from './UsageView.module.css';
import healthStyles from './ContextHealthCard.module.css';
import surface from './surface.module.css';
/** The state pill's color class (state is never color-only — the label text
 * and the metrics columns carry the same facts). */
function stateClassOf(state) {
    switch (state) {
        case 'failed': return styles['stateFailed'] ?? '';
        case 'cancelled':
        case 'interrupted':
        case 'waiting': return styles['statePending'] ?? '';
        case 'streaming': return styles['stateStreaming'] ?? '';
        default: return styles['stateDone'] ?? '';
    }
}
/** Numeric colour follows the summary cards, independently of label eligibility. */
function hitClassOf(cache) {
    if (cache.rate === undefined)
        return styles['zeroDim'] ?? '';
    return bandClassOf(bandOf(cache.rate));
}
/** The hit cell's tooltip: the low-hit explanation (with the raw-precision
 * note when rounding would hide a sub-threshold rate) or the exclusion
 * reason. Unknown figures explain their unknown instead of going silent.
 * The compaction attribution (when the row carries one) rides the same
 * tooltip as its closing section — real-world feedback dropped the standalone
 * badge as redundant next to the 缓存过低 marker, and the causal chain reads
 * exactly where the rate is questioned. The wording says the prefix WAS
 * rewritten and cache behaviour MAY be affected — never that compaction
 * caused a cache loss, because a high-hit row can carry the same attribution
 * (the miss severity depends on the earliest rewritten position, which the
 * plugin cannot see). */
function hitTooltipOf(cache, t, attribution) {
    const lines = [];
    if (cache.rate === undefined) {
        if (cache.reason !== undefined)
            lines.push(t(`pool.excluded.${cache.reason}`));
    }
    else {
        const display = formatRequestRate(cache.rate);
        if (cache.band === 'loss') {
            lines.push(t('pool.cache.tooltip', { rate: display }));
            // Show raw precision when rounding hides why the loss label applies.
            if (Number.parseFloat(display) >= 50) {
                lines.push(t('pool.cache.roundedDown', { rate: formatRequestRateExact(cache.rate) }));
            }
        }
        else if (cache.reason !== undefined) {
            lines.push(t(`pool.excluded.${cache.reason}`));
        }
    }
    if (attribution !== undefined) {
        lines.push(t('pool.attribution.prefix'));
        for (const item of attribution) {
            lines.push(item.kind === 'prune'
                ? t('pool.attribution.prune', { count: String(item.count), tokens: formatTokens(item.shadowedTokenCount) })
                : t('pool.attribution.summary', { tokens: formatTokens(item.shadowedTokenCount) }));
        }
    }
    return lines.join('\n');
}
/** The hit cell keeps request precision, shared numeric colours, and its explanation. */
function HitCell({ cache, attribution, t }) {
    const text = formatRequestRate(cache.rate);
    const tooltip = hitTooltipOf(cache, t, attribution);
    const content = _jsx("span", { className: hitClassOf(cache), children: text });
    return tooltip === ''
        ? content
        : _jsx(HoverHint, { label: tooltip, side: "top", children: _jsx("span", { tabIndex: 0, children: content }) });
}
/** The model + kind-badge pair as one non-breaking inline group: the model
 * name compresses first, the kind badge (auxiliary subtype or compaction)
 * never wraps onto its own line. Kind is always the model cell's badge —
 * the origin column states only whose session issued the request. */
function ModelCell({ detail, cache, t }) {
    const rawModel = detail.responseModel ?? detail.requestedModel;
    const model = detail.modelId ?? rawModel;
    const modelTooltip = model !== rawModel
        ? `${rawModel} → ${model}`
        : detail.responseModel !== undefined && detail.responseModel !== detail.requestedModel
            ? `${detail.requestedModel} → ${detail.responseModel}`
            : model;
    const name = (_jsx(HoverHint, { label: modelTooltip, side: "top", children: _jsx("span", { className: styles['modelName'], tabIndex: 0, children: model }) }));
    const kindLabel = detail.kind === 'aux' && detail.auxKind !== undefined
        ? t(`pool.kind.${detail.auxKind}`)
        : detail.kind === 'compaction'
            ? t('pool.kind.compaction')
            : undefined;
    // No attribution badge of its own: the rewrite's causal chain lives in the
    // hit cell's tooltip (real-world feedback found a standalone pill redundant
    // next to the 缓存过低 marker). The loss marker shares the same tooltip, so
    // it explains the attribution too.
    if (cache.band !== 'loss') {
        return _jsxs("span", { className: styles['modelInline'], children: [name, kindLabel !== undefined && _jsx("span", { className: styles['auxKind'], "aria-label": kindLabel, children: kindLabel })] });
    }
    return (_jsxs("span", { className: styles['modelInline'], children: [name, kindLabel !== undefined && _jsx("span", { className: styles['auxKind'], "aria-label": kindLabel, children: kindLabel }), _jsx(HoverHint, { label: hitTooltipOf(cache, t, detail.compactionAttribution), side: "top", tone: "amber", children: _jsxs("span", { className: styles['cacheLoss'], tabIndex: 0, children: [_jsxs("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.7", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: [_jsx("path", { d: "m10.3 3.8-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3.2l-8-14a2 2 0 0 0-3.4 0Z" }), _jsx("path", { d: "M12 9v4m0 4h.01" })] }), t('pool.cache.label')] }) })] }));
}
/** The status cell carries the lifecycle state only: kind is the model
 * cell's badge, origin stays in the origin column — no dimension doubles
 * as another. */
function stateTextOf(detail, t) {
    const text = t(`pool.state.${detail.state}`);
    if (detail.state !== 'failed')
        return text;
    return _jsx(FailureHint, { label: failureNoticeOf(detail, t).full, children: text });
}
/** Latency column: settled rows show their measured latency; in-flight rows
 * show the server-anchored elapsed (已耗时); untimed rows stay —. */
function latencyTextOf(detail) {
    if (detail.state === 'waiting' || detail.state === 'streaming') {
        return detail.elapsedMs !== undefined ? formatTtft(detail.elapsedMs) : '—';
    }
    return detail.latencyMs !== undefined ? formatTtft(detail.latencyMs) : '—';
}
/** Whether the output token count is a live streaming estimate. */
function isOutputEstimated(detail) {
    return detail.state === 'streaming' && detail.outputEstimated === true && detail.outputTokens !== undefined;
}
/** Whether the speed figure is a live streaming rolling-window estimate. */
function isSpeedEstimated(detail) {
    return detail.state === 'streaming' && detail.speedEstimated === true && detail.speed !== undefined;
}
/** Output column text: live streaming rows prefix `~`; settled rows format exact counts. */
function outputTextOf(detail) {
    if (detail.outputTokens === undefined)
        return '—';
    const formatted = formatTokens(detail.outputTokens);
    return isOutputEstimated(detail) ? `~${formatted}` : formatted;
}
/** Speed column: settled rows render exact tok/s; streaming rows with a rolling
 * estimate render `~N tok/s`; waiting or sub-threshold rows render —. */
function speedTextOf(detail) {
    if (detail.state === 'completed' && detail.speed !== undefined) {
        return `${String(Math.round(detail.speed))} tok/s`;
    }
    if (isSpeedEstimated(detail)) {
        return `~${String(Math.round(detail.speed))} tok/s`;
    }
    return '—';
}
/** Cost column: priced figures render through the view; unpriced and
 * usage-less rows show — (never a fabricated zero). */
function costTextOf(detail, view) {
    return detail.cost !== undefined && detail.pricingStatus === 'priced' ? formatCost(detail.cost, view) : '—';
}
/** Priced cost display node: attaches a compact exact-precision HoverHint only
 * when the converted cost falls into the sub-cent `<0.01` bucket. */
function CostValue({ detail, view, bold = false }) {
    const text = costTextOf(detail, view);
    const node = bold ? _jsx("b", { children: text }) : _jsx("span", { children: text });
    if (detail.cost !== undefined && detail.pricingStatus === 'priced' && isSubCentCost(detail.cost, view)) {
        return _jsx(HoverHint, { label: formatCostExact(detail.cost, view), side: "top", nowrap: true, children: node });
    }
    return node;
}
/** Compact amber peak-rate marker rendered beside a peak-billed request's cost. */
function PeakCostTag({ detail, t }) {
    if (detail.peak !== true || detail.cost === undefined || detail.pricingStatus !== 'priced')
        return null;
    const label = detail.peakMultiplier !== undefined
        ? t('pool.peak.tooltipMult', { mult: `×${detail.peakMultiplier}` })
        : t('pool.peak.tooltip');
    return (_jsx(HoverHint, { label: label, side: "top", tone: "amber", children: _jsx("span", { className: styles['peakTag'], tabIndex: 0, "data-peak-tag": "true", children: t('pool.peak.badge') }) }));
}
/** Token-bucket text: a present count formats; an absent one stays —
 * (explicit 0 is a count and renders 0). */
function tokenTextOf(value) {
    return value !== undefined ? formatTokens(value) : '—';
}
function MetricValue({ text, unit = '', estimated = false }) {
    // Units and approximate prefixes stay visually quiet; the full text remains one accessible value.
    const match = text.match(/^(.*?)(tok\/s|s)$/);
    const rawValue = match?.[1] ?? text;
    const suffix = text === '—' ? '' : match?.[2] ?? unit;
    const hasApprox = estimated && rawValue.startsWith('~');
    const value = hasApprox ? rawValue.slice(1) : rawValue;
    return (_jsxs("span", { className: estimated ? styles['metricEstimated'] : undefined, children: [hasApprox && _jsx("span", { className: styles['metricApprox'], children: "~" }), value, suffix !== '' && _jsx("span", { className: styles['metricUnit'], children: suffix })] }));
}
function failureReasonOf(code, t) {
    if (code === undefined || code.trim() === '')
        return undefined;
    const label = failureCodeLabel(code, t);
    return label === code ? code : t('pool.note.failureReason', { label, code });
}
function hasReportedUsage(detail) {
    return [detail.inputTokens, detail.outputTokens, detail.cacheReadTokens, detail.cacheWriteTokens]
        .some(tokens => tokens !== undefined);
}
function failureNoticeOf(detail, t) {
    const text = failureReasonOf(detail.failureCode, t) ?? t('pool.note.failed');
    const usage = hasReportedUsage(detail) ? t('pool.note.failedUsageRecorded')
        : detail.cost === undefined && detail.excludedCost === undefined
            ? t('pool.note.failedUsageMissing')
            : '';
    return { text, full: [text, usage, t('pool.note.failedAttempt')].filter(Boolean).join(' · '), tone: 'error' };
}
/** 已结算请求自身的诊断说明：辅助请求不重复解释（紧凑标记已经说明），
 * 缓存排除与计时/用量/定价的缺口各自说明自己。 */
function diagnosticOf(detail, t) {
    if (detail.kind === 'aux')
        return '';
    if (detail.pricingStatus === 'unpriced')
        return t('pool.note.unpriced');
    if (!hasReportedUsage(detail) && detail.cost === undefined && detail.excludedCost === undefined)
        return t('pool.note.noUsage');
    if (detail.latencyMs === undefined || detail.firstTokenLatencyMs === undefined)
        return t('pool.note.untimed');
    if (detail.cache.band === 'excluded' || detail.cache.band === 'unknown') {
        return detail.cache.reason !== undefined ? t(`pool.excluded.${detail.cache.reason}`) : '';
    }
    return '';
}
/** The panel's notice: the conversation's state first (waiting for a tool
 * result / this turn is done / retrying after a failure), then the request's
 * own lifecycle, then the settled request's diagnostic. A lower-priority
 * fact never disappears — it moves into the tooltip instead, so both stay
 * reachable. */
function noticeOf(detail, conversation, t) {
    const one = (text, tone) => ({ text, full: text, tone });
    // The request's own lifecycle note. A settled (successful) row has none.
    const own = (() => {
        switch (detail.state) {
            case 'waiting': return one(t('pool.note.waiting'), 'pending');
            case 'streaming': return one(t('pool.note.streaming'), 'pending');
            case 'cancelled': return one(t('pool.note.cancelled'), 'pending');
            case 'interrupted': return one(t('pool.note.interrupted'), 'pending');
            case 'failed': return failureNoticeOf(detail, t);
            default: return undefined;
        }
    })();
    // The settled request's own diagnostic — only a successful row carries one
    // (a failed attempt explains itself in its own note).
    const diagnostic = detail.state === 'completed' ? diagnosticOf(detail, t) : '';
    // The conversation's state is the headline; everything it outranks follows
    // it into the tooltip.
    const conversationNotice = (text, tone, ...rest) => ({
        text,
        full: [text, ...rest, own?.full, diagnostic].filter(Boolean).join(' · '),
        tone,
    });
    if (conversation?.state === 'retrying') {
        const retry = conversation.retry;
        const count = String(retry?.count ?? 1);
        const text = retry !== undefined && retry.max > 0
            ? t('pool.note.retrying', { count, max: String(retry.max) })
            : t('pool.note.retryingAlways', { count });
        const wait = retry === undefined
            ? ''
            : t('pool.note.retryWait', {
                seconds: String(Math.max(1, Math.round(retry.delayMs / 1000))),
            });
        const reason = detail.state === 'failed' && retry?.code === detail.failureCode
            ? undefined
            : failureReasonOf(retry?.code, t);
        return conversationNotice(text, 'pending', wait, reason ?? '');
    }
    if (conversation?.state === 'awaiting-tool') {
        return conversationNotice(t('pool.note.awaitingTool'), 'pending');
    }
    if (conversation?.state === 'turn-complete') {
        return conversationNotice(t('pool.note.turnComplete'), 'neutral');
    }
    if (own !== undefined) {
        return own;
    }
    return diagnostic === '' ? undefined : one(diagnostic, 'neutral');
}
function advisoryTriggerLabel(trigger, t) {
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
/** Inline companion strip for an active-compaction advisory & model decision anchored to a main request. */
function RequestAdvisoryInline({ advisory, t, }) {
    const levelClass = advisory.level === 'critical'
        ? healthStyles['advLevelCritical']
        : healthStyles['advLevelWarn'];
    const outcomeClass = advisory.outcome === 'accepted'
        ? healthStyles['advOutcomeAccepted']
        : advisory.outcome === 'declined'
            ? healthStyles['advOutcomeDeclined']
            : healthStyles['advOutcomeMuted'];
    const glyphClass = advisory.outcome === 'accepted'
        ? healthStyles['advGlyphAccepted']
        : advisory.outcome === 'declined'
            ? healthStyles['advGlyphDeclined']
            : healthStyles['advGlyphMuted'];
    const tailParts = [];
    if (advisory.outcome === 'accepted') {
        if (advisory.compactionStatus === 'succeeded' && advisory.savedTokens !== undefined && advisory.savedTokens > 0) {
            tailParts.push(t('advisory.tail.saved', { tokens: formatTokens(advisory.savedTokens) }));
        }
        else if (advisory.compactionStatus === 'failed') {
            tailParts.push(t('advisory.tail.failed'));
        }
        else if (advisory.compactionStatus === 'skipped') {
            tailParts.push(t('advisory.tail.skipped'));
        }
        else {
            tailParts.push(t('advisory.tail.scheduled', { mode: advisory.retainMode ?? 'normal' }));
        }
    }
    else if (advisory.outcome === 'declined' && advisory.cooldownSteps !== undefined && advisory.cooldownSteps > 0) {
        tailParts.push(t('advisory.tail.cooldown', { steps: String(advisory.cooldownSteps) }));
    }
    else if (advisory.outcome === 'ignored') {
        tailParts.push(t('advisory.tail.ignored'));
    }
    else if (advisory.outcome === 'turn-ended') {
        tailParts.push(t('advisory.tail.turnEnded'));
    }
    else if (advisory.outcome === 'advisory-only') {
        tailParts.push(t('advisory.tail.advisoryOnly'));
    }
    return (_jsxs("div", { className: healthStyles['advInline'], "data-request-advisory": advisory.outcome, children: [_jsx("span", { className: healthStyles['advLead'], "aria-hidden": "true", children: "\u21B3" }), _jsx("span", { className: `${healthStyles['advGlyph']} ${glyphClass}`, "aria-hidden": "true" }), _jsx("span", { className: `${healthStyles['advLevel']} ${levelClass}`, children: t(advisory.level === 'critical' ? 'advisory.inline.critical' : 'advisory.inline.warn') }), _jsxs("span", { className: healthStyles['advTrigger'], children: [advisoryTriggerLabel(advisory.triggerReason, t), advisory.occupancyPct > 0 ? ` · ${String(advisory.occupancyPct)}%` : ''] }), _jsx("span", { className: healthStyles['advArrow'], "aria-hidden": "true", children: "\u2192" }), _jsx("span", { className: `${healthStyles['advOutcome']} ${outcomeClass}`, children: t(`advisory.outcome.${advisory.outcome}`) }), advisory.reason !== undefined && advisory.reason !== '' && (_jsx("span", { className: healthStyles['advReason'], title: advisory.reason, children: t('chatTool.quote', { text: advisory.reason }) })), tailParts.length > 0 && (_jsx("span", { className: healthStyles['advTail'], children: tailParts.join(' · ') }))] }));
}
/** Fixed-layout column floors in px, in table order (origin, state, time,
 * model, cache hit, input, output, cache read, first token, latency, speed,
 * cost): each is the smallest width that column's content ever needs, so
 * `table-layout: fixed` can treat them as true floors — the pane shares
 * whatever surplus remains equally across all columns, and once the pane
 * can no longer fit the floors the table scrolls. The optional cache-write
 * column carries its own floor. */
const POOL_COL_FLOORS = [52, 52, 64, 120, 56, 52, 58, 56, 44, 52, 78, 92];
const POOL_COL_FLOOR_CACHE_WRITE = 56;
/** One history row: the metrics stay in the visible order cache hit, input,
 * output, cache read, optional cache write, first token, latency, speed, cost.
 * Numbers right-aligned via the shared table CSS. */
function originLabelKeyOf(sessionId, focusId, sideSessionIds) {
    if (sessionId === focusId)
        return 'pool.origin.self';
    if (sideSessionIds?.has(sessionId) === true)
        return 'pool.origin.side';
    return 'pool.origin.child';
}
/** Display-time anchor shared by the row's time cell and the day grouping. */
function requestTimeOf(detail) {
    return detail.orderBasis === 'record'
        ? detail.recordTime ?? detail.orderAt
        : detail.startedAt ?? detail.orderAt;
}
function PoolRow({ detail, focusId, sideSessionIds, view, showCacheWrite, fresh, colCount, roi, roiCurrency, t, }) {
    const originKey = originLabelKeyOf(detail.sessionId, focusId, sideSessionIds);
    const time = requestTimeOf(detail);
    const outputEstimated = isOutputEstimated(detail);
    const speedEstimated = isSpeedEstimated(detail);
    const speedText = speedTextOf(detail);
    return (_jsxs(Fragment, { children: [_jsxs("tr", { className: fresh ? styles['poolRowFresh'] : undefined, children: [_jsx("td", { "data-label": t('pool.col.origin'), className: styles['poolOrigin'], children: t(originKey) }), _jsx("td", { "data-label": t('pool.col.state'), className: `${styles['poolState']} ${stateClassOf(detail.state)}`, children: stateTextOf(detail, t) }), _jsx("td", { "data-label": t('pool.col.time'), className: styles['poolTime'], children: _jsx("time", { dateTime: new Date(time).toISOString(), children: formatTimeOfDay(time) }) }), _jsx("td", { "data-label": t('pool.col.model'), className: styles['poolModel'], children: _jsx(ModelCell, { detail: detail, cache: detail.cache, t: t }) }), _jsx("td", { "data-label": t('pool.col.hit'), children: _jsx(HitCell, { cache: detail.cache, attribution: detail.compactionAttribution, t: t }) }), _jsx("td", { "data-label": t('pool.col.input'), title: t('pool.metric.hitInput'), children: tokenTextOf(detail.inputTokens) }), _jsx("td", { "data-label": t('pool.col.output'), className: outputEstimated ? styles['metricEstimated'] : undefined, title: outputEstimated ? t('pool.metric.outputLive') : undefined, children: outputEstimated
                            ? _jsxs(_Fragment, { children: [_jsx("span", { className: styles['metricApprox'], children: "~" }), formatTokens(detail.outputTokens)] })
                            : tokenTextOf(detail.outputTokens) }), _jsx("td", { "data-label": t('pool.col.cacheRead'), children: tokenTextOf(detail.cacheReadTokens) }), showCacheWrite && _jsx("td", { "data-label": t('pool.col.cacheWrite'), children: tokenTextOf(detail.cacheWriteTokens) }), _jsx("td", { "data-label": t('pool.col.ttft'), children: detail.firstTokenLatencyMs !== undefined ? formatTtft(detail.firstTokenLatencyMs) : '—' }), _jsx("td", { "data-label": t('pool.col.latency'), children: latencyTextOf(detail) }), _jsx("td", { "data-label": t('pool.col.speed'), className: speedEstimated ? styles['metricEstimated'] : undefined, title: speedEstimated ? t('pool.metric.speedLive') : detail.state === 'waiting' || detail.state === 'streaming' ? t('pool.metric.speedSettled') : undefined, children: speedEstimated && speedText.startsWith('~')
                            ? _jsxs(_Fragment, { children: [_jsx("span", { className: styles['metricApprox'], children: "~" }), speedText.slice(1)] })
                            : speedText }), _jsx("td", { "data-label": t('pool.col.cost'), className: styles['costCol'], children: detail.pricingStatus === 'excluded'
                            ? _jsx(ExcludedCostValue, { excludedCost: detail.excludedCost, view: view, t: t, compact: true })
                            : (_jsxs("span", { className: styles['costCellInner'], children: [_jsx(PeakCostTag, { detail: detail, t: t }), _jsx(CostValue, { detail: detail, view: view })] })) })] }), detail.kind === 'compaction' && roi !== undefined && (_jsx("tr", { className: healthStyles['roiRow'], children: _jsx("td", { colSpan: colCount, children: _jsx(CompactionRoiInline, { roi: roi, currency: roiCurrency, t: t }) }) })), detail.advisory !== undefined && (_jsx("tr", { className: healthStyles['roiRow'], children: _jsx("td", { colSpan: colCount, children: _jsx(RequestAdvisoryInline, { advisory: detail.advisory, t: t }) }) }))] }));
}
/** Ambient glow class for the latest-request hero card: reflects lifecycle
 * and cache-hit tone without adding extra chrome. */
function latestGlowClassOf(detail) {
    if (detail.state === 'failed')
        return styles['latestGlowError'] ?? '';
    if (detail.state === 'waiting' || detail.state === 'streaming')
        return styles['latestGlowLive'] ?? '';
    if (detail.cache.band === 'loss' || detail.state === 'cancelled' || detail.state === 'interrupted') {
        return styles['latestGlowWarn'] ?? '';
    }
    if (detail.cache.rate !== undefined) {
        const band = bandOf(detail.cache.rate);
        if (band === 'healthy' || band === 'lime')
            return styles['latestGlowGood'] ?? '';
    }
    return '';
}
/** Minimum prompt tokens required before classifying a non-failed request as low-cache. */
const LOW_CACHE_MIN_PROMPT_TOKENS = 2_000;
/** Cache-hit threshold (ratio in `[0, 1]`) below which a non-failed request counts as low-cache. */
const LOW_CACHE_RATE_THRESHOLD = 0.3;
function isLowCacheHistoryRow(detail) {
    if (detail.state === 'failed')
        return false;
    const promptTokens = (detail.inputTokens ?? 0) + (detail.cacheReadTokens ?? 0);
    if (promptTokens < LOW_CACHE_MIN_PROMPT_TOKENS)
        return false;
    const rate = detail.cache.rate !== undefined
        ? detail.cache.rate
        : (detail.cacheReadTokens ?? 0) / promptTokens;
    return rate < LOW_CACHE_RATE_THRESHOLD;
}
/**
 * Full-width date separator above a group of older requests in the history
 * table: the row itself carries the calendar day (with 昨天/前天 wording when
 * applicable) and a hairline that runs to the right edge. It always belongs
 * to the group below it, so reading downward moves further into the past.
 */
function DayDividerRow({ time, now, colCount, t }) {
    return (_jsx("tr", { className: styles['poolDayRow'], "data-day-divider": requestDayKey(time), children: _jsx("td", { colSpan: colCount, children: _jsx("div", { className: styles['poolDaySep'], children: _jsx("time", { className: styles['poolDayText'], dateTime: new Date(time).toISOString(), children: formatRequestDay(time, now, t) }) }) }) }));
}
/**
 * Both request-pool sections: the latest panel and the history table. The
 * panel renders even for an empty pool (the empty prompt) — a session with
 * zero completed requests but one waiting must still show the area, with
 * the waiting row in it.
 */
export const RequestPoolSections = memo(function RequestPoolSections({ details, focusId, sideSessionIds, view, staleAt, compactionRois, compactionCurrency = null, revealFade = false, t }) {
    const { items, limit, activeCount } = details;
    const latest = items[0];
    const history = items.slice(1);
    const [historyFilter, setHistoryFilter] = useState('all');
    useEffect(() => {
        setHistoryFilter('all');
    }, [focusId]);
    const failedHistoryCount = history.reduce((sum, item) => sum + (item.state === 'failed' ? 1 : 0), 0);
    const lowCacheHistoryCount = history.reduce((sum, item) => sum + (isLowCacheHistoryRow(item) ? 1 : 0), 0);
    const hasQuickFilter = failedHistoryCount > 0 || lowCacheHistoryCount > 0;
    const effectiveFilter = historyFilter === 'failed' && failedHistoryCount > 0
        ? 'failed'
        : historyFilter === 'low-cache' && lowCacheHistoryCount > 0
            ? 'low-cache'
            : 'all';
    const filteredHistory = effectiveFilter === 'failed'
        ? history.filter(item => item.state === 'failed')
        : effectiveFilter === 'low-cache'
            ? history.filter(isLowCacheHistoryRow)
            : history;
    // Day separators: only when the pool (including the latest card above the
    // table) spans multiple local calendar days. Today's group carries no date
    // row; each older day gets one above its first visible history request.
    const renderNow = Date.now();
    const todayKey = requestDayKey(renderNow);
    const crossesDay = new Set(items.map(item => requestDayKey(requestTimeOf(item)))).size > 1;
    const showCacheWrite = items.some(item => item.cacheWriteTokens !== undefined);
    const colFloors = showCacheWrite ? [...POOL_COL_FLOORS, POOL_COL_FLOOR_CACHE_WRITE] : POOL_COL_FLOORS;
    const roiByAttempt = new Map();
    if (compactionRois !== undefined) {
        for (const roi of compactionRois)
            roiByAttempt.set(roi.attemptId, roi);
    }
    const roiOf = (detail) => {
        if (detail.kind !== 'compaction')
            return undefined;
        return roiByAttempt.get(detail.durableRequestId ?? detail.id) ?? roiByAttempt.get(detail.id);
    };
    const beyond = Math.max(0, activeCount - items.filter(item => item.state === 'waiting' || item.state === 'streaming').length);
    // Arrival micro-motion: ignore the initial snapshot and focus switches,
    // then highlight newly demoted history rows and gently lift a new latest
    // request without unmounting the panel DOM.
    const seenFocusRef = useRef(undefined);
    const seenHistoryRef = useRef(new Set());
    const prevLatestIdRef = useRef(undefined);
    const freshTimerRef = useRef(undefined);
    const [freshIds, setFreshIds] = useState(() => new Set());
    const [latestArriveSlot, setLatestArriveSlot] = useState(0);
    const latestId = latest?.id;
    const historyKey = history.map(item => item.id).join('\n');
    useEffect(() => () => window.clearTimeout(freshTimerRef.current), []);
    useEffect(() => {
        const ids = historyKey === '' ? [] : historyKey.split('\n');
        if (seenFocusRef.current !== focusId) {
            seenFocusRef.current = focusId;
            seenHistoryRef.current = new Set(ids);
            prevLatestIdRef.current = latestId;
            window.clearTimeout(freshTimerRef.current);
            setFreshIds(prev => (prev.size === 0 ? prev : new Set()));
            setLatestArriveSlot(0);
            return;
        }
        const newlyAdded = ids.filter(id => !seenHistoryRef.current.has(id));
        for (const id of ids)
            seenHistoryRef.current.add(id);
        if (newlyAdded.length > 0) {
            setFreshIds(new Set(newlyAdded));
            window.clearTimeout(freshTimerRef.current);
            freshTimerRef.current = window.setTimeout(() => {
                setFreshIds(new Set());
            }, 1_200);
        }
        if (latestId !== undefined && prevLatestIdRef.current !== undefined && latestId !== prevLatestIdRef.current) {
            setLatestArriveSlot(slot => (slot === 1 ? 2 : 1));
        }
        prevLatestIdRef.current = latestId;
    }, [focusId, latestId, historyKey]);
    // Scrollbar fade: the wrapper's thumb tints in only while the pane is
    // being scrolled, then fades back 800ms after the last event (the timer
    // dies with the component). Direct classList writes — no re-render.
    const wrapRef = useRef(null);
    const wrapTimer = useRef(undefined);
    useEffect(() => () => window.clearTimeout(wrapTimer.current), []);
    const handleWrapScroll = () => {
        const box = wrapRef.current;
        const cls = styles['scrolling'];
        if (box === null || cls === undefined)
            return;
        if (!box.classList.contains(cls))
            box.classList.add(cls);
        window.clearTimeout(wrapTimer.current);
        wrapTimer.current = window.setTimeout(() => {
            box.classList.remove(cls);
        }, 800);
    };
    const sectionClass = revealFade ? `${styles['poolSection']} ${styles['revealFade']}` : styles['poolSection'];
    const latestPanel = (_jsxs("section", { className: sectionClass, "aria-label": t('pool.latest.title'), children: [_jsxs("div", { className: styles['poolHead'], children: [_jsx("h3", { className: styles['subtitle'], children: t('pool.latest.title') }), _jsx("span", { className: styles['poolContext'], children: t('pool.latest.context') })] }), latest === undefined
                ? _jsx("div", { className: `${surface['surface']} ${styles['latestPanel']}`, children: _jsx("div", { className: styles['poolEmpty'], children: t('pool.empty') }) })
                : ((() => {
                    const inFlight = latest.state === 'waiting' || latest.state === 'streaming';
                    const originKey = originLabelKeyOf(latest.sessionId, focusId, sideSessionIds);
                    const time = requestTimeOf(latest);
                    const notice = noticeOf(latest, details.conversation, t);
                    // The note's colour follows its tone: failed reads as an error,
                    // a settled note as quiet text, an in-flight / awaiting-tool note
                    // as the amber 「still running」 voice.
                    const noteClass = `${styles['requestNote']} ${notice?.tone === 'error'
                        ? styles['requestNoteError'] ?? ''
                        : notice?.tone === 'neutral'
                            ? styles['requestNoteNeutral'] ?? ''
                            : ''}`;
                    const latestClass = [
                        surface['surface'],
                        styles['latestPanel'],
                        revealFade && latestArriveSlot === 0 ? styles['latestPanelStatic'] : '',
                        latestGlowClassOf(latest),
                        latestArriveSlot === 1 ? styles['latestArriveA'] : latestArriveSlot === 2 ? styles['latestArriveB'] : '',
                    ].filter(Boolean).join(' ');
                    const dotClass = inFlight
                        ? `${styles['statusDot']} ${styles['statusDotLive']}`
                        : styles['statusDot'];
                    const outputEstimated = isOutputEstimated(latest);
                    const speedEstimated = isSpeedEstimated(latest);
                    const outputMetric = _jsx(MetricValue, { text: outputTextOf(latest), unit: "tok", estimated: outputEstimated });
                    const speedMetric = _jsx(MetricValue, { text: speedTextOf(latest), estimated: speedEstimated });
                    return (_jsxs("div", { className: latestClass, children: [_jsxs("div", { className: styles['requestIdentity'], children: [_jsx("span", { className: styles['poolBadge'], children: t(originKey) }), _jsxs("span", { className: `${styles['poolState']} ${stateClassOf(latest.state)}`, children: [_jsx("span", { className: dotClass, "aria-hidden": "true" }), stateTextOf(latest, t)] }), _jsx(ModelCell, { detail: latest, cache: latest.cache, t: t }), _jsx("span", { className: styles['poolContext'], children: _jsx("time", { dateTime: new Date(time).toISOString(), children: formatTimeOfDay(time) }) })] }), _jsxs("div", { className: styles['requestMetrics'], children: [_jsxs("div", { children: [_jsx("div", { className: styles['metricValue'], children: _jsx(HitCell, { cache: latest.cache, attribution: latest.compactionAttribution, t: t }) }), _jsx("div", { className: styles['metricLabel'], children: t('pool.col.hit') })] }), _jsxs("div", { children: [_jsx("div", { className: styles['metricValue'], children: _jsx(MetricValue, { text: tokenTextOf(latest.inputTokens), unit: "tok" }) }), _jsx("div", { className: styles['metricLabel'], children: t('pool.col.input') })] }), _jsxs("div", { children: [_jsx("div", { className: styles['metricValue'], children: outputEstimated
                                                    ? _jsx(HoverHint, { label: t('pool.metric.outputLive'), side: "top", tone: "amber", children: _jsx("span", { tabIndex: 0, children: outputMetric }) })
                                                    : outputMetric }), _jsx("div", { className: styles['metricLabel'], children: t('pool.col.output') })] }), _jsxs("div", { children: [_jsx("div", { className: styles['metricValue'], children: _jsx(MetricValue, { text: latest.firstTokenLatencyMs !== undefined ? formatTtft(latest.firstTokenLatencyMs) : '—' }) }), _jsx("div", { className: styles['metricLabel'], children: t('pool.col.ttft') })] }), _jsxs("div", { children: [_jsx("div", { className: styles['metricValue'], children: _jsx(MetricValue, { text: latencyTextOf(latest) }) }), _jsx("div", { className: styles['metricLabel'], title: inFlight ? t('pool.metric.elapsed') : undefined, children: inFlight ? t('pool.metric.elapsedShort') : t('pool.col.latency') })] }), _jsxs("div", { children: [_jsx("div", { className: styles['metricValue'], children: speedEstimated
                                                    ? _jsx(HoverHint, { label: t('pool.metric.speedLive'), side: "top", tone: "amber", children: _jsx("span", { tabIndex: 0, children: speedMetric }) })
                                                    : inFlight
                                                        ? _jsx(HoverHint, { label: t('pool.metric.speedSettled'), side: "top", children: _jsx("span", { tabIndex: 0, children: speedMetric }) })
                                                        : speedMetric }), _jsx("div", { className: styles['metricLabel'], children: t('pool.col.speed') })] })] }), _jsxs("div", { className: styles['requestFooter'], children: [_jsxs("div", { className: styles['requestBuckets'], children: [_jsxs("span", { className: styles['bucketCostItem'], children: [t('pool.metric.cost'), ' ', latest.pricingStatus === 'excluded'
                                                        ? _jsx(ExcludedCostValue, { excludedCost: latest.excludedCost, view: view, t: t, compact: true })
                                                        : _jsxs(_Fragment, { children: [_jsx(CostValue, { detail: latest, view: view, bold: true }), _jsx(PeakCostTag, { detail: latest, t: t })] })] }), _jsxs("span", { children: [t('pool.metric.cacheRead'), " ", _jsx("b", { children: tokenTextOf(latest.cacheReadTokens) })] }), showCacheWrite && _jsxs("span", { children: [t('pool.metric.cacheWrite'), " ", _jsx("b", { children: tokenTextOf(latest.cacheWriteTokens) })] })] }), notice !== undefined
                                        ? _jsx(FailureHint, { label: notice.full, className: noteClass, side: "top", tone: notice.tone, children: notice.text })
                                        : staleAt !== undefined
                                            ? _jsx("span", { className: styles['poolContext'], children: t('pool.asOf', { time: formatTimeOfDay(staleAt) }) })
                                            : null] }), (() => {
                                const latestRoi = roiOf(latest);
                                if (latestRoi === undefined)
                                    return null;
                                return (_jsx("div", { style: { marginTop: 8 }, children: _jsx(CompactionRoiInline, { roi: latestRoi, currency: compactionCurrency, t: t }) }));
                            })(), latest.advisory !== undefined && (_jsx("div", { style: { marginTop: 8 }, children: _jsx(RequestAdvisoryInline, { advisory: latest.advisory, t: t }) }))] }));
                })())] }));
    const poolTable = (_jsxs("section", { className: sectionClass, "aria-label": t('pool.title'), children: [_jsxs("div", { className: styles['poolHead'], children: [_jsxs("div", { className: styles['poolHeadLeft'], children: [_jsxs("h3", { className: styles['subtitle'], children: [t('pool.title'), _jsxs("span", { className: styles['poolContext'], children: [" ", t('pool.historyCount', { count: String(history.length) })] })] }), hasQuickFilter && (_jsxs("div", { className: styles['poolQuickFilter'], role: "group", "aria-label": t('pool.filter.label'), "data-pool-filter": "true", children: [_jsx("button", { type: "button", className: effectiveFilter === 'all' ? `${styles['poolFilterBtn']} ${styles['poolFilterBtnActive']}` : styles['poolFilterBtn'], "aria-pressed": effectiveFilter === 'all', onClick: () => setHistoryFilter('all'), children: t('pool.filter.all') }), failedHistoryCount > 0 && (_jsx("button", { type: "button", className: effectiveFilter === 'failed' ? `${styles['poolFilterBtn']} ${styles['poolFilterBtnActive']}` : styles['poolFilterBtn'], "aria-pressed": effectiveFilter === 'failed', onClick: () => setHistoryFilter('failed'), children: t('pool.filter.failed', { count: String(failedHistoryCount) }) })), lowCacheHistoryCount > 0 && (_jsx("button", { type: "button", className: effectiveFilter === 'low-cache' ? `${styles['poolFilterBtn']} ${styles['poolFilterBtnActive']}` : styles['poolFilterBtn'], "aria-pressed": effectiveFilter === 'low-cache', onClick: () => setHistoryFilter('low-cache'), children: t('pool.filter.lowCache', { count: String(lowCacheHistoryCount) }) }))] }))] }), _jsxs("span", { className: styles['poolContext'], children: [_jsx("span", { children: t('pool.newest') }), ' · ', _jsx("span", { children: t('pool.count', { count: String(items.length), limit: String(limit) }) }), beyond > 0 ? ` · ${t('pool.activeBeyond', { count: String(beyond) })}` : ''] })] }), staleAt !== undefined && (_jsx("div", { className: styles['poolNotice'], role: "status", children: t('pool.stale', { time: formatTimeOfDay(staleAt) }) })), history.length === 0
                ? _jsx("div", { className: styles['poolEmpty'], children: items.length > 0 ? t('pool.emptyHistory') : t('pool.empty') })
                : (_jsx("div", { ref: wrapRef, onScroll: handleWrapScroll, className: styles['poolTableWrap'], tabIndex: 0, role: "region", "aria-label": t('pool.history.scroll'), children: _jsxs("table", { className: styles['poolTable'], "aria-label": t('pool.title'), style: { '--pool-min-w': `${String(colFloors.reduce((sum, width) => sum + width, 0))}px` }, children: [_jsx("colgroup", { children: colFloors.map((width, index) => _jsx("col", { style: { width } }, index)) }), _jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: styles['poolModelHead'], children: t('pool.col.origin') }), _jsx("th", { children: t('pool.col.state') }), _jsx("th", { children: t('pool.col.time') }), _jsx("th", { className: styles['poolModelHead'], children: t('pool.col.model') }), _jsx("th", { children: t('pool.col.hit') }), _jsx("th", { children: t('pool.col.input') }), _jsx("th", { children: t('pool.col.output') }), _jsx("th", { children: t('pool.col.cacheRead') }), showCacheWrite && _jsx("th", { children: t('pool.col.cacheWrite') }), _jsx("th", { children: t('pool.col.ttft') }), _jsx("th", { children: t('pool.col.latency') }), _jsx("th", { children: t('pool.col.speed') }), _jsx("th", { children: t('pool.col.cost') })] }) }), _jsx("tbody", { children: filteredHistory.map((detail, index) => {
                                    const time = requestTimeOf(detail);
                                    const dayKey = requestDayKey(time);
                                    const previousKey = index > 0
                                        ? requestDayKey(requestTimeOf(filteredHistory[index - 1]))
                                        : undefined;
                                    const showDayDivider = crossesDay && dayKey !== todayKey && dayKey !== previousKey;
                                    return (_jsxs(Fragment, { children: [showDayDivider && (_jsx(DayDividerRow, { time: time, now: renderNow, colCount: colFloors.length, t: t })), _jsx(PoolRow, { detail: detail, focusId: focusId, ...(sideSessionIds !== undefined ? { sideSessionIds } : {}), view: view, showCacheWrite: showCacheWrite, fresh: freshIds.has(detail.id), colCount: colFloors.length, roi: roiOf(detail), roiCurrency: compactionCurrency, t: t })] }, detail.id));
                                }) })] }) }))] }));
    return (_jsxs(_Fragment, { children: [latestPanel, poolTable] }));
});
//# sourceMappingURL=RequestPool.js.map