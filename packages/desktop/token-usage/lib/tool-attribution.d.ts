/**
 * Pure sanitized tool & MCP token attribution engine.
 *
 * Extracts invocation counts, pre-prune output token volumes, 4-bucket output
 * size distributions, span-weighted retained cache re-read tokens, cache re-read
 * cost estimates, and Top-N high-cost turn/session metadata across sessions.
 *
 * Strict privacy boundary: NEVER ingests, persists, or emits tool input
 * arguments, raw file paths, or tool output bodies. All identifiers are
 * normalized via single-line length-bounded sanitizers.
 *
 * @module token-usage/tool-attribution
 */
import type { DisplayCurrency, GlobalToolAttributionOverview, PersistedSessionToolAttribution, SessionToolAttributionSnapshot, SessionUsageRow, ToolDefGroupKind, ToolsDefBreakdown } from './wire.ts';
/** One continuous surface-residency interval of a tool result in main model request steps. */
export interface RawToolAttributionSpan {
    /** 0-based own-step index when this token weight entered or was pruned on the surface. */
    startStep: number;
    /** Exclusive 0-based own-step index when replaced, pruned, compacted away, or stream ended. */
    endStep: number;
    /** Heuristic or pre-prune estimated token count during `[startStep, endStep)`. */
    tokens: number;
    /** Durable event `seq` of this span's surface node (for `nodeTokensBySeq` alignment when unpruned). */
    nodeSeq?: number;
    /** True for spans created after `compaction/prune` shrunk the original output. */
    wasPruned?: boolean;
}
/** Sanitized per-invocation span record collected from own `tool/result` events. */
export interface RawToolAttributionCallFact {
    toolName: string;
    /** 1-based user conversation turn index (fallback: assistant step index when no user turn precedes it). */
    turnNumber: number;
    /** Anchor durable event `seq` (prefers `tool/call` seq when available). */
    seq: number;
    /** Optional event timestamp (epoch ms) for local-day slicing across multi-day sessions. */
    time?: number;
    /** Opaque call identifier when present (no arguments or paths). */
    callId?: string;
    /** Pre-prune estimated output tokens returned by the original `tool/result`. */
    rawOutTokens: number;
    /** Chronological survival spans (`[startStep, endStep)`) while retained on the context surface. */
    spans: readonly RawToolAttributionSpan[];
}
/** Minimal metadata of one own non-imported `assistant/message` request for step pricing lookup. */
export interface RawToolAttributionStepFact {
    messageId?: string;
    model?: string;
    time?: number;
    promptTokens?: number;
}
/** Pure session-level tool attribution facts extracted alongside context health surface state. */
export interface ExtractedToolAttributionFacts {
    mainSteps: readonly RawToolAttributionStepFact[];
    calls: readonly RawToolAttributionCallFact[];
}
/** Canonical origin metadata derived from a sanitized tool name. */
export interface ToolAttributionSourceMeta {
    toolName: string;
    sourceKind: ToolDefGroupKind;
    sourceId: string;
    sourceName: string;
    serverName?: string;
}
/** Local `YYYY-MM-DD` date key matching `dayKey()` in `src/stats.ts`. */
export declare function localDayKeyOfMs(time: number): string;
/**
 * Derive sanitized origin classification (`mcp` | `builtin` | `plugin`), canonical `sourceId`,
 * display `sourceName`, and bounded `toolName` without touching arguments or output content.
 * @param rawName - raw tool identifier from `tool/call`, `tool/result`, or `request/header.tools`.
 * @returns canonical sanitized metadata.
 */
export declare function buildToolSourceMeta(rawName: string): ToolAttributionSourceMeta;
/**
 * Map a single tool result's estimated token volume to one of the four histogram buckets:
 * `0` (`<2K`), `1` (`2–8K`), `2` (`8–20K`), or `3` (`20K+`).
 * @param tokens - non-negative estimated output tokens.
 * @returns zero-based bucket index in `0..3`.
 */
export declare function bucketIndexForOutTokens(tokens: number): 0 | 1 | 2 | 3;
/**
 * Sanitize an opaque tool call identifier to one bounded single line (never retains args/paths).
 * @param raw - candidate id string.
 * @returns bounded non-empty id or `undefined`.
 */
export declare function sanitizeToolCallId(raw: unknown): string | undefined;
/**
 * Fold pure session event span facts into a sanitized {@link SessionToolAttributionSnapshot}.
 * Evaluates every span in O(1) via prefix sums over resolved per-step cache-read prices,
 * and records compact local-day metadata (`day` for single-day sessions; `byDay` slices only
 * when activity spans multiple local calendar days).
 * @param input - extracted facts, normalized schema breakdown, and step cache-read rate lookup.
 * @returns sanitized session tool attribution snapshot.
 */
export declare function buildSessionToolAttribution(input: {
    facts: ExtractedToolAttributionFacts;
    pricingReliable: boolean;
    resolveStepCacheReadPerM: (step: RawToolAttributionStepFact, stepIndex: number) => number | null;
    resolveStepDay?: (step: RawToolAttributionStepFact, stepIndex: number) => string | undefined;
    fallbackDay?: string;
    toolsBreakdown?: ToolsDefBreakdown;
    nodeTokensBySeq?: ReadonlyMap<number, number>;
}): SessionToolAttributionSnapshot;
/**
 * Convert a session snapshot's tool attribution into a compact scalar rollup summary
 * (capped at {@link MAX_PERSISTED_TOOL_ATTRIBUTIONS}; physically omits `topCalls` and any raw payloads).
 * @param snapshot - single-session tool attribution snapshot.
 * @returns persisted summary suitable for `sessions.json` / `rollup.json`, or `undefined` when absent.
 */
export declare function toPersistedToolAttribution(snapshot: SessionToolAttributionSnapshot | undefined): PersistedSessionToolAttribution | undefined;
/**
 * Validate and strip any unknown or sensitive keys from an untrusted persisted
 * `toolAttribution` rollup object read from disk.
 * @param value - unknown candidate parsed from `sessions.json` or `rollup.json`.
 * @returns sanitized persisted attribution object, or `undefined` when absent/invalid.
 */
export declare function coercePersistedToolAttribution(value: unknown): PersistedSessionToolAttribution | undefined;
/**
 * Deep value comparison of two optional {@link PersistedSessionToolAttribution} summaries
 * used by incremental backfill and `SessionMetaStore` deduplication.
 */
export declare function samePersistedToolAttribution(left: PersistedSessionToolAttribution | undefined, right: PersistedSessionToolAttribution | undefined): boolean;
/**
 * Aggregate persisted per-session tool attribution summaries across all scanned sessions
 * in the active filter window, normalizing costs into `displayCurrency` without mixing raw currencies.
 * When `from`/`to` is specified, multi-day sessions contribute only their slices within `[from, to]`.
 * @param allSessionRows - unscoped/filtered root session rows carrying optional `contextHealth`.
 * @param options - active display currency, USD/CNY rate, and optional inclusive `YYYY-MM-DD` bounds.
 * @returns global overview, or `undefined` when no scanned sessions carry `toolAttribution` yet.
 */
export declare function buildGlobalToolAttributionOverview(allSessionRows: readonly SessionUsageRow[], options: {
    displayCurrency: DisplayCurrency;
    usdExchangeRate: number;
    from?: string;
    to?: string;
}): GlobalToolAttributionOverview | undefined;
//# sourceMappingURL=tool-attribution.d.ts.map