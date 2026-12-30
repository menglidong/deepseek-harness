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
import { type ActiveToolResultItem } from '../context-health.ts';
import type { ContextHealthTriggerReason, HealthLevel, SessionContextHealthSnapshot } from '../wire.ts';
import type { ActiveCompactionPolicyConfig } from './contract.ts';
/** Producer `MessageSource.kind` for context-health advisories and failure notices. */
export declare const CONTEXT_ADVISORY_SOURCE_KIND = "token-usage-context-advisory";
/** Effective trigger reason extending the UI taxonomy with intra-turn step-age rot and host prune-only escalation. */
export type ActiveCompactionTriggerReason = ContextHealthTriggerReason | 'intra-turn-step-rot' | 'host-prune-only';
/** Summary of a host prune-only rewrite observed during `agent/pre-step`. */
export interface HostPruneEscalationSignal {
    /** Number of `compaction/prune` events committed during the step's `next()`. */
    readonly prunedCount: number;
    /** Sum of `shadowedTokenCount` across those prune events (heuristic estimate). */
    readonly shadowedTokens: number;
}
/** Resolved active-compaction policy parameters (all finite validated numbers). */
export interface ResolvedActiveCompactionPolicy {
    intraTurnStepAgeTurns: number;
    intraTurnMinItemTokens: number;
    intraTurnWarnRatio: number;
    intraTurnCriticalRatio: number;
    minCompactableTokens: number;
    minCompactableRatio: number;
    warnPressureOverride: number;
    warnMaxBreakEvenTurns: number;
    postCompactionCooldownSteps: number;
    failureBackoffSteps: number;
    warnCooldownSteps: number;
    criticalCooldownSteps: number;
    declineCooldownSteps: number;
    maxIgnoredWarn: number;
    maxIgnoredCritical: number;
}
/** Default policy constants aligned with the academic architecture specification. */
export declare const DEFAULT_ACTIVE_COMPACTION_POLICY: ResolvedActiveCompactionPolicy;
/** Trigger reasons where compaction addresses the root cause (actionable whitelist). */
export declare const ACTIONABLE_COMPACTION_REASONS: ReadonlySet<ActiveCompactionTriggerReason>;
/** Per-session coordination counters used by the anti-thrashing FSM. */
export interface SessionCompactionMemoryState {
    lastAdvisoryStep: number | null;
    lastAdvisoryLevel: 'warn' | 'critical' | null;
    lastCompactionStep: number | null;
    lastFailureStep: number | null;
    lastDeclineStep: number | null;
    consecutiveIgnored: number;
    consecutiveDeclined: number;
}
/** Default clean coordination state for a fresh session. */
export declare function createEmptySessionCompactionState(): SessionCompactionMemoryState;
/** Stale tool item normalized for compact advisory display (metadata only, never tool bodies). */
export interface AdvisoryStaleItemView {
    toolName: string;
    targetSummary: string;
    estimatedTokens: number;
    ageDescriptor: string;
}
/** Intra-turn step-age rot evaluation result. */
export interface IntraTurnStepRotEvaluation {
    level: HealthLevel;
    rotRatio: number;
    staleCount: number;
    staleTokens: number;
    topItems: readonly AdvisoryStaleItemView[];
}
/** Physical compactable space estimate for a session snapshot. */
export interface PhysicalCompactableEstimate {
    activeTokens: number;
    fixedBaseTokens: number;
    retainedTailTokens: number;
    compactableTokens: number;
    compactableRatio: number;
    passesGuard: boolean;
}
/** Why an advisory was suppressed when `allow === false`. */
export type AdvisorySuppressionReason = 'healthy' | 'non-actionable-reason' | 'physical-floor' | 'failure-backoff' | 'economics-roi' | 'post-compaction-cooldown' | 'decline-cooldown' | 'advisory-cooldown' | 'ignored-circuit-breaker';
/** Complete deterministic gating verdict for one `agent/pre-step` evaluation. */
export interface ActiveCompactionGateResult {
    allow: boolean;
    effectiveLevel: HealthLevel;
    effectiveReason: ActiveCompactionTriggerReason;
    escalated: boolean;
    suppressionReason?: AdvisorySuppressionReason;
    physical: PhysicalCompactableEstimate;
    intraTurnRot: IntraTurnStepRotEvaluation;
    staleBasis: 'user-turn' | 'intra-turn';
    staleAgeThreshold: number;
    staleCount: number;
    staleTokens: number;
    staleRatio: number;
    topStaleItems: readonly AdvisoryStaleItemView[];
    hostPrune?: HostPruneEscalationSignal;
}
/**
 * Resolve optional user policy overrides into a validated {@link ResolvedActiveCompactionPolicy}.
 */
export declare function resolveActiveCompactionPolicy(partial?: Partial<ActiveCompactionPolicyConfig>): ResolvedActiveCompactionPolicy;
/**
 * Evaluate intra-turn step-age rot (`R_t^step`) to close the blind spot of the
 * user-turn UI rot clock during long autonomous single-turn tool loops.
 */
export declare function evaluateIntraTurnStepRot(activeToolItems: readonly ActiveToolResultItem[], activeTokens: number, policy?: ResolvedActiveCompactionPolicy): IntraTurnStepRotEvaluation;
/**
 * Estimate physical compactable history tokens `C_t^est` independently of
 * model pricing availability (inspired by Anthropic `clear_at_least`).
 */
export declare function estimatePhysicalCompactable(input: {
    snapshot: SessionContextHealthSnapshot;
    compactionRetainRatio: number;
    compactionRetainTokens?: number;
    policy?: ResolvedActiveCompactionPolicy;
}): PhysicalCompactableEstimate;
/**
 * Evaluate the complete orthogonal gating formula (`AllowAdvisory(H_t, Sigma_s)`):
 * dual-clock severity fusion -> actionability whitelist -> pricing-independent
 * physical compactable floor -> failure backoff -> prefix-cache ROI economics
 * (for `warn`) -> escalation bypass & cooldown/circuit-breaker guard.
 */
export declare function evaluateActiveCompactionGate(input: {
    snapshot: SessionContextHealthSnapshot;
    activeToolItems: readonly ActiveToolResultItem[];
    currentStep: number;
    memory: SessionCompactionMemoryState;
    compactionRetainRatio: number;
    compactionRetainTokens?: number;
    policy?: ResolvedActiveCompactionPolicy;
    hostPrune?: HostPruneEscalationSignal;
}): ActiveCompactionGateResult;
/** Structured scalar metadata attached to `token-usage-context-advisory` sources for localized Chat rendering. */
export type ContextAdvisorySourceMeta = {
    readonly kind: 'advisory';
    readonly level: 'warn' | 'critical';
    readonly triggerReason: ActiveCompactionTriggerReason;
    readonly pressurePct: number;
    readonly activeTokens: number;
    readonly windowTokens: number;
    readonly compactableTokens: number;
    readonly staleCount: number;
    readonly staleTokens: number;
    readonly staleRatioPct: number;
    readonly hostPrunedCount?: number;
    readonly hostPrunedTokens?: number;
} | {
    readonly kind: 'failure';
    readonly reason: string;
};
/** Rendered `<system-reminder>` body plus concise one-line UI notice summary and structured metadata. */
export interface RenderedContextAdvisory {
    level: 'warn' | 'critical';
    summary: string;
    meta: ContextAdvisorySourceMeta;
    text: string;
}
/**
 * Render the cache-friendly English `<system-reminder>` advisory block
 * embedding SelfCompact criteria, anti-anxiety framing, state-machine handoff
 * instructions, and sanitized telemetry (never includes tool bodies or source).
 */
export declare function renderContextAdvisory(input: {
    snapshot: SessionContextHealthSnapshot;
    gate: ActiveCompactionGateResult;
    toolAvailable: boolean;
}): RenderedContextAdvisory;
/**
 * Render a concise non-blocking recovery notice ONLY when a scheduled
 * `compact_context` failed or was skipped at pre-step execution time.
 * Successful compaction emits NO extra user message.
 */
export declare function renderCompactionFailureNotice(reason: string): {
    summary: string;
    meta: ContextAdvisorySourceMeta;
    text: string;
};
//# sourceMappingURL=active-compaction-policy.d.ts.map