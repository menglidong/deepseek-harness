/**
 * Active compaction coordinator: enforces root-main-session isolation,
 * cache-first Tool Catalog Stability, Preset-isolated service resolution,
 * balanced range selection, and post-`next()` inter-step compaction &
 * `<system-reminder>` advisory injection inside `agent/pre-step`.
 *
 * @module token-usage/context-health/coordinator
 */
import type { Context } from '@deepseek-ai/cordis';
import { type UserMessage } from '@deepseek-ai/dsh-llm';
import type { Session, SessionSeq } from '@deepseek-ai/dsh-session';
import type { ContextHealthService } from '../context-health-service.ts';
import { type LoggerLike } from '../log.ts';
import { type ContextAdvisorySourceMeta, type HostPruneEscalationSignal, type ResolvedActiveCompactionPolicy } from './active-compaction-policy.ts';
import { type CompactRetainMode } from './compact-tool.ts';
import { type ContextAdvisoryLog } from './advisory-log.ts';
import type { TokenUsageCoreService } from './contract.ts';
declare module '@deepseek-ai/dsh-llm/types' {
    interface MessageSourceMap {
        'token-usage-context-advisory': {
            readonly kind: 'token-usage-context-advisory';
            readonly form: 'notice';
            readonly summary: string;
            readonly advisory?: ContextAdvisorySourceMeta;
        };
    }
}
/** Structural duck-type for a host live Agent (compatible across DSH versions). */
export interface CoordinatorAgentLike {
    readonly id?: string;
    readonly session: Session;
    readonly ctx?: Context;
    readonly options?: {
        provider?: string;
        model?: string;
    };
}
/** Structural duck-type for `agent/pre-step` decision payloads. */
export interface PreStepDecisionLike {
    readonly kind: 'continue' | 'reject';
    readonly messages?: readonly UserMessage[];
    readonly reason?: string;
    readonly [key: string]: unknown;
}
interface CompactionEngineLike {
    config?: {
        retainRatio?: number;
        retainTokens?: number;
        retainTail?: boolean;
        minSummaryTokens?: number;
        quoteRatio?: number;
        quoteTokens?: number;
        modelPolicies?: readonly {
            provider?: string;
            model?: string;
            retainRatio?: number;
            retainTokens?: number;
            retainTail?: boolean;
            quoteRatio?: number;
            quoteTokens?: number;
        }[];
    };
    compactRegion?: (start: SessionSeq, end: SessionSeq, agent: CoordinatorAgentLike, signal?: AbortSignal) => Promise<unknown>;
}
interface TokenMeterLike {
    measure?: (session: Session) => {
        totalTokens?: number;
        nodes?: readonly {
            seq: number;
            tokens: number;
        }[];
    };
    contextPressure?: (session: Session) => {
        contextWindow?: number;
        pressureTokens?: number;
        projectedTokens?: number;
    };
}
interface HostPreStepCompactionOutcome {
    /** True iff host committed a real summary compaction (pressure, model switch, or prune+summary). */
    hostSummarized: boolean;
    /** True iff host only pruned tool results without committing a summary compaction. */
    hostPrunedOnly: boolean;
    /** True iff host attempted a summary compaction during `next()` and recorded an error. */
    hostSummaryFailed: boolean;
    /** Prune telemetry when `hostPrunedOnly` is true. */
    hostPrune?: HostPruneEscalationSignal;
}
/**
 * Inspect events appended during `await next()` in `agent/pre-step` to distinguish
 * a committed host summary compaction (`compaction/end` without error) from a
 * prune-only rewrite (`compaction/prune` with no committed summary).
 */
export declare function inspectHostPreStepCompaction(session: Session, seqBefore: number | undefined, genBefore: number): HostPreStepCompactionOutcome;
/** Selected balanced compaction span on a session's current surface. */
export interface SelectedCompactionRange {
    startSeq: SessionSeq;
    endSeq: SessionSeq;
    nodeCount: number;
    estimatedCompactableTokens: number;
    retainedTailTokens: number;
    totalSurfaceTokens: number;
}
/**
 * Authoritative root-main-session predicate: excludes subagent children
 * (`origin === 'subagent'` or `delegationDepth > 0`) and side sessions
 * (`origin === 'side'`). User-forked main sessions remain eligible.
 */
export declare function isRootMainSession(session: {
    header?: {
        origin?: unknown;
        delegationDepth?: unknown;
    };
} | undefined): boolean;
/**
 * Resolve an agent-scoped host service in strict precedence order:
 * 1. Preset-isolated service via `ctx.agentPresets.serviceFor(agent, name)` (Web / Desktop)
 * 2. Agent-local context via `agent.ctx.get(name)`
 * 3. Root host context via `ctx.get(name)` (CLI / Headless)
 */
export declare function resolveAgentScopedService<T = unknown>(ctx: Context, agent: CoordinatorAgentLike | undefined, serviceName: string): T | undefined;
/**
 * Select a tool-pairing balanced inclusive surface span `[startSeq, endSeq]`
 * for `compaction.compactRegion()`.
 */
export declare function selectCompactionRange(input: {
    session: Session;
    mode: CompactRetainMode;
    minCompactableTokens: number;
    tokenMeter?: TokenMeterLike;
    compaction?: CompactionEngineLike;
    provider?: string;
    model?: string;
    /** Optional fallback context window when tokenMeter does not expose one. */
    fallbackContextWindow?: number;
}): SelectedCompactionRange | undefined;
/** Options wiring {@link ActiveCompactionCoordinator} into `token-usage-context-health`. */
export interface ActiveCompactionCoordinatorOptions {
    ctx: Context;
    core: TokenUsageCoreService;
    healthService: ContextHealthService;
    advisoryLog?: ContextAdvisoryLog;
    isHealthEnabled: () => boolean;
    isToolEnabled: () => boolean;
    isAdvisoryEnabled: () => boolean;
    getPolicy: () => ResolvedActiveCompactionPolicy;
    logger?: LoggerLike;
}
/**
 * Runtime coordinator for root-session active compaction tool mounting
 * (`compact_context` + `defer_compaction`), inter-step deferred `compactRegion()`
 * execution, tiered advisory injection, and advisory decision ledger tracking.
 */
export declare class ActiveCompactionCoordinator {
    private readonly options;
    private readonly logger;
    private readonly toolDef;
    private readonly deferToolDef;
    private readonly toolHandles;
    private readonly pendingIntents;
    private readonly activeAdvisories;
    private readonly advisoryRetryGrace;
    private readonly lastAssistantHadToolCalls;
    private readonly sessionMemory;
    private readonly mainStepCounts;
    private advisorySeq;
    constructor(options: ActiveCompactionCoordinatorOptions);
    /** Attach all lifecycle listeners via `ctx.effect()` and sync existing live agents. */
    mount(): () => void;
    /**
     * Re-sync all live agents after a volatile configuration change while
     * respecting KV-Cache Tool Catalog Stability on warm sessions.
     */
    syncConfig(): void;
    /** Inspect whether `compact_context` is currently exposed and active for an agent. */
    isToolVisibleForAgent(agent: CoordinatorAgentLike): boolean;
    private isCompactToolPresentInRegistry;
    /** Cache-first tool registration for one agent, with reload & drift recovery. */
    syncAgentToolRegistration(agent: CoordinatorAgentLike, opts: {
        allowHotMutation: boolean;
    }): Promise<void> | void;
    private handleToolSchedule;
    private handleToolDefer;
    private handlePreStep;
    private executePendingCompaction;
    private evaluateAndMaybeInjectAdvisory;
    private appendNotice;
    private syncMemoryFromDurableFacts;
    private memoryOf;
    private currentStepOf;
    private listLiveAgents;
    private safeDisposeHandle;
    private nextAdvisoryId;
    private handleCompactArgsRejected;
    private settlePendingAdvisoryAsIgnored;
    private settlePendingAdvisoryAsTurnEnded;
    private recordCompactionOutcome;
    private cleanupSession;
    private disposeAllTools;
}
export {};
//# sourceMappingURL=coordinator.d.ts.map