/**
 * Pure active-compaction gating policy, dual-clock intra-turn step-age rot
 * evaluator, cooldown/escalation FSM, and anti-anxiety `<system-reminder>`
 * renderer.
 *
 * Zero I/O and zero Cordis dependencies so every mathematical invariant
 * (physical compactable floor, prefix-cache ROI break-even guard, actionability
 * filter, escalation bypass, circuit breaker, and rendering contract) is
 * deterministically unit-testable.
 *
 * @module token-usage/context-health/active-compaction-policy
 */
import { DEFAULT_INTRA_TURN_CRITICAL_RATIO, DEFAULT_INTRA_TURN_MIN_ITEM_TOKENS, DEFAULT_INTRA_TURN_STEP_AGE_TURNS, DEFAULT_INTRA_TURN_WARN_RATIO, } from "../context-health.js";
/** Producer `MessageSource.kind` for context-health advisories and failure notices. */
export const CONTEXT_ADVISORY_SOURCE_KIND = 'token-usage-context-advisory';
/** Default policy constants aligned with the academic architecture specification. */
export const DEFAULT_ACTIVE_COMPACTION_POLICY = {
    intraTurnStepAgeTurns: DEFAULT_INTRA_TURN_STEP_AGE_TURNS,
    intraTurnMinItemTokens: DEFAULT_INTRA_TURN_MIN_ITEM_TOKENS,
    intraTurnWarnRatio: DEFAULT_INTRA_TURN_WARN_RATIO,
    intraTurnCriticalRatio: DEFAULT_INTRA_TURN_CRITICAL_RATIO,
    minCompactableTokens: 8_000,
    minCompactableRatio: 0.20,
    warnPressureOverride: 0.65,
    warnMaxBreakEvenTurns: 12,
    postCompactionCooldownSteps: 6,
    failureBackoffSteps: 4,
    warnCooldownSteps: 10,
    criticalCooldownSteps: 4,
    declineCooldownSteps: 6,
    maxIgnoredWarn: 3,
    maxIgnoredCritical: 3,
};
/** Trigger reasons where compaction addresses the root cause (actionable whitelist). */
export const ACTIONABLE_COMPACTION_REASONS = new Set([
    'axis-pressure',
    'axis-rot',
    'intra-turn-step-rot',
    'multiplier-pressure-x-locality',
    'host-prune-only',
]);
const LEVEL_RANK = {
    ok: 0,
    warn: 1,
    critical: 2,
};
/** Default clean coordination state for a fresh session. */
export function createEmptySessionCompactionState() {
    return {
        lastAdvisoryStep: null,
        lastAdvisoryLevel: null,
        lastCompactionStep: null,
        lastFailureStep: null,
        lastDeclineStep: null,
        consecutiveIgnored: 0,
        consecutiveDeclined: 0,
    };
}
function finitePositiveInt(value, fallback, min = 1) {
    if (typeof value !== 'number' || !Number.isFinite(value))
        return fallback;
    const rounded = Math.round(value);
    return rounded >= min ? rounded : fallback;
}
function finiteRatio(value, fallback, min = 0, max = 1) {
    if (typeof value !== 'number' || !Number.isFinite(value))
        return fallback;
    if (value < min || value > max)
        return fallback;
    return value;
}
/**
 * Resolve optional user policy overrides into a validated {@link ResolvedActiveCompactionPolicy}.
 */
export function resolveActiveCompactionPolicy(partial) {
    const warnRatio = finiteRatio(partial?.intraTurnWarnRatio, DEFAULT_ACTIVE_COMPACTION_POLICY.intraTurnWarnRatio, 0.05, 0.95);
    const rawCrit = finiteRatio(partial?.intraTurnCriticalRatio, DEFAULT_ACTIVE_COMPACTION_POLICY.intraTurnCriticalRatio, 0.10, 1.0);
    const criticalRatio = Math.max(rawCrit, warnRatio);
    return {
        intraTurnStepAgeTurns: finitePositiveInt(partial?.intraTurnStepAgeTurns, DEFAULT_ACTIVE_COMPACTION_POLICY.intraTurnStepAgeTurns, 2),
        intraTurnMinItemTokens: finitePositiveInt(partial?.intraTurnMinItemTokens, DEFAULT_ACTIVE_COMPACTION_POLICY.intraTurnMinItemTokens, 0),
        intraTurnWarnRatio: warnRatio,
        intraTurnCriticalRatio: criticalRatio,
        minCompactableTokens: finitePositiveInt(partial?.minCompactableTokens, DEFAULT_ACTIVE_COMPACTION_POLICY.minCompactableTokens, 1_000),
        minCompactableRatio: finiteRatio(partial?.minCompactableRatio, DEFAULT_ACTIVE_COMPACTION_POLICY.minCompactableRatio, 0.01, 0.95),
        warnPressureOverride: finiteRatio(partial?.warnPressureOverride, DEFAULT_ACTIVE_COMPACTION_POLICY.warnPressureOverride, 0.1, 1.0),
        warnMaxBreakEvenTurns: finitePositiveInt(partial?.warnMaxBreakEvenTurns, DEFAULT_ACTIVE_COMPACTION_POLICY.warnMaxBreakEvenTurns, 1),
        postCompactionCooldownSteps: finitePositiveInt(partial?.postCompactionCooldownSteps, DEFAULT_ACTIVE_COMPACTION_POLICY.postCompactionCooldownSteps, 0),
        failureBackoffSteps: finitePositiveInt(partial?.failureBackoffSteps, DEFAULT_ACTIVE_COMPACTION_POLICY.failureBackoffSteps, 0),
        warnCooldownSteps: finitePositiveInt(partial?.warnCooldownSteps, DEFAULT_ACTIVE_COMPACTION_POLICY.warnCooldownSteps, 1),
        criticalCooldownSteps: finitePositiveInt(partial?.criticalCooldownSteps, DEFAULT_ACTIVE_COMPACTION_POLICY.criticalCooldownSteps, 1),
        declineCooldownSteps: finitePositiveInt(partial?.declineCooldownSteps, DEFAULT_ACTIVE_COMPACTION_POLICY.declineCooldownSteps, 1),
        maxIgnoredWarn: finitePositiveInt(partial?.maxIgnoredWarn, DEFAULT_ACTIVE_COMPACTION_POLICY.maxIgnoredWarn, 1),
        maxIgnoredCritical: finitePositiveInt(partial?.maxIgnoredCritical, DEFAULT_ACTIVE_COMPACTION_POLICY.maxIgnoredCritical, 1),
    };
}
/**
 * Evaluate intra-turn step-age rot (`R_t^step`) to close the blind spot of the
 * user-turn UI rot clock during long autonomous single-turn tool loops.
 */
export function evaluateIntraTurnStepRot(activeToolItems, activeTokens, policy = DEFAULT_ACTIVE_COMPACTION_POLICY) {
    const safeActive = Number.isFinite(activeTokens) && activeTokens > 0 ? activeTokens : 0;
    if (safeActive <= 0 || activeToolItems.length === 0) {
        return { level: 'ok', rotRatio: 0, staleCount: 0, staleTokens: 0, topItems: [] };
    }
    const stale = activeToolItems.filter(item => item.stayedTurns >= policy.intraTurnStepAgeTurns
        && item.estimatedTokens >= policy.intraTurnMinItemTokens);
    if (stale.length === 0) {
        return { level: 'ok', rotRatio: 0, staleCount: 0, staleTokens: 0, topItems: [] };
    }
    let staleTokens = 0;
    for (const item of stale)
        staleTokens += Math.max(0, Math.round(item.estimatedTokens));
    const rotRatio = Math.min(1, staleTokens / safeActive);
    const level = rotRatio >= policy.intraTurnCriticalRatio
        ? 'critical'
        : rotRatio >= policy.intraTurnWarnRatio
            ? 'warn'
            : 'ok';
    const topItems = [...stale]
        .sort((a, b) => (b.estimatedTokens - a.estimatedTokens) || (b.stayedTurns - a.stayedTurns))
        .slice(0, 3)
        .map(staleItemToView);
    return {
        level,
        rotRatio,
        staleCount: stale.length,
        staleTokens,
        topItems,
    };
}
/**
 * Estimate physical compactable history tokens `C_t^est` independently of
 * model pricing availability (inspired by Anthropic `clear_at_least`).
 */
export function estimatePhysicalCompactable(input) {
    const policy = input.policy ?? DEFAULT_ACTIVE_COMPACTION_POLICY;
    const activeTokens = Math.max(0, Math.round(input.snapshot.composition.activeTokens));
    const fixedBaseTokens = Math.max(0, Math.round(input.snapshot.composition.buckets.systemAndToolsDefTokens));
    const contextWindow = Math.max(1, Math.round(input.snapshot.composition.contextWindow));
    const retainedTailTokens = input.compactionRetainTokens !== undefined && Number.isFinite(input.compactionRetainTokens)
        ? Math.max(0, Math.round(input.compactionRetainTokens))
        : Math.max(0, Math.round(contextWindow * Math.max(0, Math.min(0.8, input.compactionRetainRatio))));
    const dynamicTokens = Math.max(0, activeTokens - fixedBaseTokens);
    const compactableTokens = Math.max(0, dynamicTokens - retainedTailTokens);
    const compactableRatio = activeTokens > 0 ? compactableTokens / activeTokens : 0;
    const passesGuard = compactableTokens >= policy.minCompactableTokens
        && compactableRatio >= policy.minCompactableRatio;
    return {
        activeTokens,
        fixedBaseTokens,
        retainedTailTokens,
        compactableTokens,
        compactableRatio,
        passesGuard,
    };
}
function staleItemToView(item) {
    return {
        toolName: item.toolName,
        targetSummary: item.targetSummary,
        estimatedTokens: Math.round(item.estimatedTokens),
        ageDescriptor: `${String(item.stayedTurns)} steps`,
    };
}
/**
 * Evaluate the complete orthogonal gating formula (`AllowAdvisory(H_t, Sigma_s)`):
 * dual-clock severity fusion -> actionability whitelist -> pricing-independent
 * physical compactable floor -> failure backoff -> prefix-cache ROI economics
 * (for `warn`) -> escalation bypass & cooldown/circuit-breaker guard.
 */
export function evaluateActiveCompactionGate(input) {
    const policy = input.policy ?? DEFAULT_ACTIVE_COMPACTION_POLICY;
    const { snapshot, currentStep, memory, hostPrune } = input;
    const intraTurnRot = evaluateIntraTurnStepRot(input.activeToolItems, snapshot.composition.activeTokens, policy);
    const physical = estimatePhysicalCompactable({
        snapshot,
        compactionRetainRatio: input.compactionRetainRatio,
        ...(input.compactionRetainTokens !== undefined ? { compactionRetainTokens: input.compactionRetainTokens } : {}),
        policy,
    });
    const snapshotRot = snapshot.axes.rot;
    const isHostPrune = hostPrune !== undefined && hostPrune.prunedCount > 0;
    const materialitySuppressed = snapshot.materialityGateApplied
        && snapshot.triggerReason === 'materiality-gated';
    const stepRotHigher = !isHostPrune && !materialitySuppressed
        && LEVEL_RANK[intraTurnRot.level] > LEVEL_RANK[snapshot.level];
    const usePolicyStale = stepRotHigher
        || (snapshotRot.basis !== 'intra-turn' && snapshotRot.staleCount === 0 && intraTurnRot.staleCount > 0);
    const staleRot = usePolicyStale ? intraTurnRot : snapshotRot;
    const staleBasis = usePolicyStale ? 'intra-turn' : (snapshotRot.basis ?? 'user-turn');
    const staleAgeThreshold = usePolicyStale
        ? policy.intraTurnStepAgeTurns
        : staleBasis === 'intra-turn'
            ? (snapshotRot.intraTurnStepAgeTurns ?? policy.intraTurnStepAgeTurns)
            : snapshotRot.graceTurnsTau;
    const stale = {
        staleBasis,
        staleAgeThreshold,
        staleCount: staleRot.staleCount,
        staleTokens: staleRot.staleTokens,
        staleRatio: staleRot.rotRatio,
        topStaleItems: usePolicyStale ? intraTurnRot.topItems : snapshotRot.topStaleItems.slice(0, 3).map(staleItemToView),
    };
    // Escalation when the host just performed mechanical tool-result pruning
    // without a summary compaction: bypass normal cooldowns/breakers so the model
    // knows prefix cache was already rebuilt, but respect the physical compactable
    // floor and grade severity by post-prune residual pressure (demote to `warn`
    // when pruning already restored healthy headroom < 70%).
    if (isHostPrune) {
        const residualSevere = snapshot.axes.pressure.effectivePressure >= 0.70
            || snapshot.level !== 'ok'
            || intraTurnRot.level !== 'ok';
        const pruneLevel = residualSevere ? 'critical' : 'warn';
        const pruneBase = {
            effectiveLevel: pruneLevel,
            effectiveReason: 'host-prune-only',
            escalated: pruneLevel === 'critical',
            physical,
            intraTurnRot,
            ...stale,
            hostPrune,
        };
        if (!physical.passesGuard) {
            return { ...pruneBase, allow: false, suppressionReason: 'physical-floor' };
        }
        return { ...pruneBase, allow: true };
    }
    // Dual-clock merge: higher severity wins; ties preserve the authoritative UI trigger reason,
    // and when the unified UI rot axis itself already fired via the intra-turn step-age clock,
    // attribute it explicitly as `intra-turn-step-rot` so advisories stay aligned with the card.
    const snapshotUsedIntraTurnRot = snapshot.triggerReason === 'axis-rot'
        && snapshotRot.basis === 'intra-turn';
    const effectiveLevel = stepRotHigher ? intraTurnRot.level : snapshot.level;
    const effectiveReason = stepRotHigher || snapshotUsedIntraTurnRot
        ? 'intra-turn-step-rot'
        : snapshot.triggerReason;
    const escalated = effectiveLevel === 'critical' && memory.lastAdvisoryLevel !== 'critical';
    const base = {
        effectiveLevel,
        effectiveReason,
        escalated,
        physical,
        intraTurnRot,
        ...stale,
    };
    if (effectiveLevel === 'ok') {
        return { ...base, allow: false, suppressionReason: 'healthy' };
    }
    if (!ACTIONABLE_COMPACTION_REASONS.has(effectiveReason)) {
        return { ...base, allow: false, suppressionReason: 'non-actionable-reason' };
    }
    if (!physical.passesGuard) {
        return { ...base, allow: false, suppressionReason: 'physical-floor' };
    }
    if (memory.lastFailureStep !== null && currentStep - memory.lastFailureStep < policy.failureBackoffSteps) {
        return { ...base, allow: false, suppressionReason: 'failure-backoff' };
    }
    const sinceCompaction = memory.lastCompactionStep !== null
        ? currentStep - memory.lastCompactionStep
        : Number.POSITIVE_INFINITY;
    const sinceAdvisory = memory.lastAdvisoryStep !== null
        ? currentStep - memory.lastAdvisoryStep
        : Number.POSITIVE_INFINITY;
    const sinceDecline = memory.lastDeclineStep !== null
        ? currentStep - memory.lastDeclineStep
        : Number.POSITIVE_INFINITY;
    if (effectiveLevel === 'warn') {
        const pressure = snapshot.axes.pressure.effectivePressure;
        const breakEven = snapshot.economics.breakEvenTurns;
        const economicsOk = pressure >= policy.warnPressureOverride
            || breakEven === null
            || breakEven <= policy.warnMaxBreakEvenTurns;
        if (!economicsOk) {
            return { ...base, allow: false, suppressionReason: 'economics-roi' };
        }
        if (sinceCompaction < policy.postCompactionCooldownSteps) {
            return { ...base, allow: false, suppressionReason: 'post-compaction-cooldown' };
        }
        if (sinceDecline < policy.declineCooldownSteps) {
            return { ...base, allow: false, suppressionReason: 'decline-cooldown' };
        }
        if (sinceAdvisory < policy.warnCooldownSteps) {
            return { ...base, allow: false, suppressionReason: 'advisory-cooldown' };
        }
        if (memory.consecutiveIgnored >= policy.maxIgnoredWarn) {
            return { ...base, allow: false, suppressionReason: 'ignored-circuit-breaker' };
        }
        return { ...base, allow: true };
    }
    // `effectiveLevel === 'critical'`
    if (escalated) {
        if (sinceCompaction < 2) {
            return { ...base, allow: false, suppressionReason: 'post-compaction-cooldown' };
        }
        return { ...base, allow: true };
    }
    if (sinceCompaction < policy.postCompactionCooldownSteps) {
        return { ...base, allow: false, suppressionReason: 'post-compaction-cooldown' };
    }
    if (sinceDecline < policy.declineCooldownSteps) {
        return { ...base, allow: false, suppressionReason: 'decline-cooldown' };
    }
    if (sinceAdvisory < policy.criticalCooldownSteps) {
        return { ...base, allow: false, suppressionReason: 'advisory-cooldown' };
    }
    if (memory.consecutiveIgnored >= policy.maxIgnoredCritical) {
        return { ...base, allow: false, suppressionReason: 'ignored-circuit-breaker' };
    }
    return { ...base, allow: true };
}
function formatCompactTokens(tokens) {
    const rounded = Math.max(0, Math.round(tokens));
    if (rounded >= 1_000_000)
        return `${(rounded / 1_000_000).toFixed(1)}M`;
    if (rounded >= 1_000)
        return `${(rounded / 1_000).toFixed(1)}K`;
    return String(rounded);
}
function formatPct(ratio) {
    if (ratio === null || !Number.isFinite(ratio))
        return 'n/a';
    return `${String(Math.round(Math.max(0, ratio) * 100))}%`;
}
function sanitizeBriefText(raw, maxLen) {
    const oneLine = raw.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    if (oneLine.length <= maxLen)
        return oneLine;
    return `${oneLine.slice(0, Math.max(1, maxLen - 1))}…`;
}
/**
 * Render the cache-friendly English `<system-reminder>` advisory block
 * embedding SelfCompact criteria, anti-anxiety framing, state-machine handoff
 * instructions, and sanitized telemetry (never includes tool bodies or source).
 */
export function renderContextAdvisory(input) {
    const { snapshot, gate, toolAvailable } = input;
    const level = gate.effectiveLevel === 'critical' ? 'critical' : 'warn';
    const comp = snapshot.composition;
    const pressurePct = Math.round(Math.max(0, snapshot.axes.pressure.effectivePressure) * 100);
    const breakEvenText = snapshot.economics.breakEvenTurns !== null
        ? `~${String(Math.round(snapshot.economics.breakEvenTurns))} steps`
        : 'unpriced';
    const retentionText = formatPct(snapshot.axes.locality.recentAvgPrefixRetention);
    const staleWindowDesc = gate.staleBasis === 'intra-turn'
        ? `intra-turn >= ${String(gate.staleAgeThreshold)} steps`
        : `> ${String(gate.staleAgeThreshold)} user turns`;
    const snapshotLines = [
        '[Context Health Snapshot]',
        `- Status: ${level} (trigger: ${gate.effectiveReason})`,
        `- Occupancy: ${comp.activeTokens.toLocaleString('en-US')} / ${comp.contextWindow.toLocaleString('en-US')} tokens (${String(pressurePct)}% of auto-compaction line ${comp.compactionTriggerTokens.toLocaleString('en-US')}; compactable estimate: ~${formatCompactTokens(gate.physical.compactableTokens)} tokens)`,
        `- Breakdown: base=${formatCompactTokens(comp.buckets.systemAndToolsDefTokens)}, conversation=${formatCompactTokens(comp.buckets.conversationAndInjectedTokens)}, reasoning=${formatCompactTokens(comp.buckets.activeReasoningTokens)}, tools=${formatCompactTokens(comp.buckets.toolCallsAndResultsTokens)}`,
        `- Stale tool outputs (${staleWindowDesc}): count=${String(gate.staleCount)}, tokens=${formatCompactTokens(gate.staleTokens)} (${formatPct(gate.staleRatio)} of active)`,
    ];
    if (gate.topStaleItems.length > 0) {
        snapshotLines.push('  Heaviest stale items:');
        gate.topStaleItems.slice(0, 3).forEach((item, index) => {
            snapshotLines.push(`  ${String(index + 1)}. ${sanitizeBriefText(item.toolName, 40)} (${sanitizeBriefText(item.targetSummary, 80)}) — ~${formatCompactTokens(item.estimatedTokens)} tok, age=${item.ageDescriptor}`);
        });
    }
    snapshotLines.push(`- Cache & compaction ROI: steady prefix retention=${retentionText}, estimated break-even=${breakEvenText}`);
    const snapshotBlock = snapshotLines.join('\n');
    let body;
    const hostPrune = gate.hostPrune;
    if (gate.effectiveReason === 'host-prune-only' && hostPrune !== undefined) {
        const prunedCountText = String(hostPrune.prunedCount);
        const prunedTokensText = hostPrune.shadowedTokens > 0
            ? ` (~${formatCompactTokens(hostPrune.shadowedTokens)} tokens shadowed)`
            : '';
        const isCriticalPrune = level === 'critical';
        const pruneHeading = isCriticalPrune
            ? `Context health alert (CRITICAL — host tool-result pruning): context reached the auto-compaction line, so the host mechanically middle-pruned ${prunedCountText} oversized tool result(s)${prunedTokensText} without running a summary compaction. Prefix cache was already rebuilt by this rewrite, while older conversation history and non-oversized tool outputs remain uncompacted.`
            : `Context health advisory (WARNING — host tool-result pruning): context reached the auto-compaction line, so the host mechanically middle-pruned ${prunedCountText} oversized tool result(s)${prunedTokensText} without running a summary compaction. Post-prune occupancy is now back in comfortable headroom, though prefix cache was rebuilt and older conversation history remains uncompacted.`;
        const pruneGuidance = isCriticalPrune
            ? 'Important: do NOT rush, skip verification, or compact mid-action. Finish your current coherent step or sub-task cleanly first; once this unit is complete, decide whether to call `compact_context` so you replace the remaining high-occupancy history with a clean summary checkpoint instead of triggering repeated pruning.'
            : 'Important: do NOT rush, skip verification, or compact unnecessarily. Post-prune headroom is healthy right now — continue your task normally, and only call `compact_context` at a clean sub-task boundary if substantial multi-step work remains.';
        if (toolAvailable) {
            const pruneDeferDirective = isCriticalPrune
                ? [
                    'Required: if this step calls any other tool without `compact_context`, you MUST call `defer_compaction` in parallel with an ultra-brief reason in the conversation language (<=10 Chinese chars or <=6 English words). Only omit `defer_compaction` when this step is a plain-text reply to the user with no tool calls.',
                    '',
                ]
                : [];
            const pruneTrailingDefer = isCriticalPrune
                ? []
                : [
                    'If you choose NOT to compact on this step and are continuing with other tool calls, call `defer_compaction` in parallel with an ultra-brief reason in the conversation language (<=10 Chinese chars or <=6 English words). If this step is your final plain-text reply to the user with no other tools, do not call `defer_compaction`.',
                ];
            body = [
                '<system-reminder>',
                pruneHeading,
                '',
                pruneGuidance,
                '',
                ...pruneDeferDirective,
                'When you call `compact_context`, provide a brief `reason` and choose `retain_recent` deliberately (the host summarizer automatically condenses conversation history):',
                '- Mode: use `retain_recent: "normal"` (default) if your next steps still need recently read files/tool outputs verbatim; use `retain_recent: "aggressive"` only when the current phase is cleanly finished (or recent heavy outputs are already digested and no longer needed verbatim).',
                ...pruneTrailingDefer,
                'Do not mention this maintenance note to the user.',
                '',
                snapshotBlock,
                '</system-reminder>',
            ].join('\n');
        }
        else {
            body = [
                '<system-reminder>',
                pruneHeading,
                '',
                'Important: do NOT rush or skip verification. Finish your current coherent step cleanly, avoid redundant full-file re-reads where possible, and concisely consolidate key verified paths, constraints, and next steps so automatic or user-triggered `/compact` preserves full working state. Do not mention this maintenance note to the user.',
                '',
                snapshotBlock,
                '</system-reminder>',
            ].join('\n');
        }
    }
    else if (level === 'warn') {
        if (toolAvailable) {
            body = [
                '<system-reminder>',
                'Context health advisory (WARNING): older tool outputs or conversation history are accumulating. Your session has unlimited continuation via compaction — do NOT rush, cut corners, or skip verification to save context.',
                '',
                `You may choose whether to call \`compact_context\` now (compaction rebuilds prefix cache; estimated break-even: ${breakEvenText}). Check the SelfCompact criteria first:`,
                '- (C1 Closed-Unit) You just finished a coherent sub-task or investigation phase, NOT mid-edit or mid-derivation.',
                '- (C2 Summarizable) Essential state reduces cleanly to concrete facts without losing required code/data details.',
                '- (C3 Progress) Substantive progress has been made since the last compaction.',
                '- (NOT N1 Not-Stuck) You are NOT stuck in an unresolved error loop; if stuck, diagnose first instead of compacting away evidence.',
                '',
                'If all four hold and substantial work remains, call `compact_context` with a brief `reason` (the host summarizer automatically preserves conversation state). Choose `retain_recent: "normal"` (default) if upcoming steps still rely on recently read files/outputs verbatim, or `"aggressive"` only at a clean phase switch when recent heavy outputs are already digested and no longer needed verbatim. If you choose NOT to compact now and are continuing with other tool calls on this step, call `defer_compaction` in parallel with an ultra-brief reason in the conversation language (<=10 Chinese chars or <=6 English words, e.g. "正在收尾单测" or "mid-edit"). If you are giving a final plain-text reply to the user with no other tools, do NOT call `defer_compaction`. Do not mention this maintenance note to the user.',
                '',
                snapshotBlock,
                '</system-reminder>',
            ].join('\n');
        }
        else {
            body = [
                '<system-reminder>',
                'Context health advisory (WARNING): older tool outputs or conversation history are accumulating. Your session has unlimited continuation via automatic compaction — do NOT rush, cut corners, or skip verification to save context.',
                '',
                'To keep active context sharp, prefer wrapping up completed sub-tasks cleanly and avoid redundant full-file re-reads. If a major phase finishes, concisely consolidate key verified paths, negative constraints, and next steps so automatic or user-triggered `/compact` preserves full state. Do not mention this maintenance note to the user.',
                '',
                snapshotBlock,
                '</system-reminder>',
            ].join('\n');
        }
    }
    else if (toolAvailable) {
        body = [
            '<system-reminder>',
            'Context health alert (CRITICAL): context occupancy or stale tool accumulation is high. Continuing without compaction risks reasoning degradation (context rot) or an automatic content-blind compaction mid-step.',
            '',
            'Important: do NOT rush to finish early or skip tests/verification — compacting now gives you a fresh, clean window to complete the remaining work thoroughly.',
            '',
            'Recommended action: call `compact_context` now (or immediately after completing a single atomic in-flight check) with a brief `reason` and deliberate `retain_recent` (the host summarizer automatically condenses conversation history):',
            '- Mode: use `retain_recent: "normal"` (default) if upcoming steps still need recently read files/outputs verbatim; use `retain_recent: "aggressive"` only at a clean phase handoff or when recent heavy outputs are already digested and no longer needed verbatim.',
            'If you choose NOT to compact on this step and are continuing with other tool calls, call `defer_compaction` in parallel with an ultra-brief reason in the conversation language (<=10 Chinese chars or <=6 English words). If this step is your final plain-text reply to the user with no other tools, do not call `defer_compaction`.',
            'Do not mention this maintenance note to the user.',
            '',
            snapshotBlock,
            '</system-reminder>',
        ].join('\n');
    }
    else {
        body = [
            '<system-reminder>',
            'Context health alert (CRITICAL): context occupancy or stale tool accumulation is high, and automatic compaction is approaching.',
            '',
            'Important: do NOT rush to finish early or skip tests/verification — automatic compaction will preserve continuation.',
            '',
            'Recommended action: finish your current atomic step cleanly and summarize verified paths, ruled-out approaches, and the exact next action so automatic or user-triggered `/compact` retains complete working state without losing constraints. Do not mention this maintenance note to the user.',
            '',
            snapshotBlock,
            '</system-reminder>',
        ].join('\n');
    }
    const triggerLabel = gate.effectiveReason === 'intra-turn-step-rot' || gate.effectiveReason === 'axis-rot'
        ? `Stale tools ${formatPct(gate.staleRatio)}`
        : gate.effectiveReason === 'axis-pressure' || gate.effectiveReason === 'multiplier-pressure-x-locality'
            ? `Window pressure ${String(pressurePct)}%`
            : gate.effectiveReason;
    const summaryTag = level === 'critical' ? 'CRITICAL' : 'WARN';
    const summary = gate.effectiveReason === 'host-prune-only' && hostPrune !== undefined
        ? `[${summaryTag}] Host pruned ${String(hostPrune.prunedCount)} tool result(s) · ${String(pressurePct)}% occupancy`
        : `[${summaryTag}] ${triggerLabel} · ${String(pressurePct)}% occupancy · ~${formatCompactTokens(gate.physical.compactableTokens)} compactable`;
    const meta = {
        kind: 'advisory',
        level,
        triggerReason: gate.effectiveReason,
        pressurePct,
        activeTokens: comp.activeTokens,
        windowTokens: comp.contextWindow,
        compactableTokens: gate.physical.compactableTokens,
        staleCount: gate.staleCount,
        staleTokens: gate.staleTokens,
        staleRatioPct: Math.round(Math.max(0, gate.staleRatio) * 100),
        ...(hostPrune !== undefined
            ? {
                hostPrunedCount: hostPrune.prunedCount,
                ...(hostPrune.shadowedTokens > 0 ? { hostPrunedTokens: hostPrune.shadowedTokens } : {}),
            }
            : {}),
    };
    return { level, summary, meta, text: body };
}
/**
 * Render a concise non-blocking recovery notice ONLY when a scheduled
 * `compact_context` failed or was skipped at pre-step execution time.
 * Successful compaction emits NO extra user message.
 */
export function renderCompactionFailureNotice(reason) {
    const cleanReason = sanitizeBriefText(reason, 180);
    return {
        summary: 'Context compaction skipped/failed — continuing normally',
        meta: { kind: 'failure', reason: cleanReason },
        text: [
            '<system-reminder>',
            `Scheduled context compaction did not run (${cleanReason}). Continue your task normally without calling \`compact_context\` again immediately; automatic compaction remains active as a safety net. Do not mention this maintenance note to the user.`,
            '</system-reminder>',
        ].join('\n'),
    };
}
//# sourceMappingURL=active-compaction-policy.js.map