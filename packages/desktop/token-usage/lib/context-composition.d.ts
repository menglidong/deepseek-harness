/**
 * Pure second-level context composition engine (R2-a).
 *
 * Splits the first-level composition buckets into their honest parts: system
 * prompt vs tool definition schemas (with built-in / MCP / plugin grouping and
 * the heaviest tools), and conversation vs host-injected context vs compaction
 * summary checkpoints inside the dynamic window. Every split goes through the
 * integer-conserving largest-remainder allocator
 * ({@link allocateProportionalTokens}), so each level reconciles with the level
 * above it by construction rather than by rounding luck.
 *
 * Zero I/O and zero Cordis dependency, so it is directly unit-testable. No
 * prompt text, tool schema body or file content ever leaves this module: only
 * counts, sanitized single-line names and token integers do.
 *
 * @module token-usage/context-composition
 */
import type { ContextCompositionBreakdown, ContextCompositionSnapshot, ContextStaticShift, InjectedContextCategory, ToolDefGroupKind, ToolsDefBreakdown } from './wire.ts';
/** Smallest estimated jump that counts as a significant static base change. */
export declare const MIN_STATIC_SHIFT_TOKENS = 500;
/** Upper bound of concrete changed items carried by {@link ContextStaticShift.items}. */
export declare const MAX_STATIC_SHIFT_ITEMS = 40;
/** Upper bound of the heaviest-tool list carried by {@link ToolsDefBreakdown}. */
export declare const MAX_TOP_TOOL_DEFS = 5;
/** Upper bound of per-group tool entries carried by {@link ToolDefGroupItem.tools}. */
export declare const MAX_GROUP_TOOL_ENTRIES = 120;
/** Upper bound of active system-prompt section entries carried by {@link SystemPromptBreakdown.sections}. */
export declare const MAX_SYSTEM_SECTION_ENTRIES = 40;
/** Upper bound of metadata entries carried per injected-context category. */
export declare const MAX_INJECTED_DETAIL_ENTRIES = 80;
/** Upper bound of a sanitized tool name. */
export declare const MAX_TOOL_NAME_CHARS = 80;
/** Upper bound of a sanitized MCP server name or section name. */
export declare const MAX_MCP_SERVER_NAME_CHARS = 64;
/** Upper bound of a sanitized display path (e.g. `AGENTS.md` location). */
export declare const MAX_DETAIL_PATH_CHARS = 180;
/** Declaration order of the injected-context categories; also their tie-break order. */
export declare const INJECTED_CONTEXT_CATEGORIES: readonly InjectedContextCategory[];
/** Minimal structural shape of a session event the classifier reads. */
export interface ContextSurfaceEventLike {
    type: string;
    data?: unknown;
}
/**
 * Fixed visual-token estimate per retained image block, matching
 * `@earendil-works/pi-ai` 1.9.0 (`estimateTextAndImageContentTokens` counts
 * retained image occurrences independently of their encoded base64 bytes).
 */
export declare const PI_AI_IMAGE_VISUAL_TOKENS = 1372;
/**
 * Script-aware heuristic token estimate (~4 ASCII chars/tok, ~1.5 non-ASCII
 * chars/tok), with `pi-ai 1.9.0`-aligned fixed visual-token estimation for
 * retained image blocks (and 0 visual tokens for offloaded images) so inline
 * base64 data never inflates fallback estimates or per-node weights.
 */
export declare function estimateHeuristicTokens(value: unknown): number;
/** Collapse a raw string to one trimmed line of at most `maxLen` characters. */
export declare function sanitizeSingleLine(raw: string, maxLen: number): string;
/**
 * Integer-conserving largest-remainder allocator: distributes `total` over
 * `weights` so that
 *
 * 1. every share is a non-negative integer,
 * 2. the shares sum **strictly** to `total`, and
 * 3. a zero (or unusable) weight always receives `0`.
 *
 * `total <= 0` or an all-non-positive weight vector yields an all-zero array of
 * the same length. Ties in the fractional remainder are broken by ascending
 * array index, so the result is deterministic for any input.
 */
export declare function allocateProportionalTokens(total: number, weights: readonly number[]): number[];
/** One parsed tool definition: sanitized name, origin group and heuristic weight. */
export interface RawToolDefItem {
    /** Sanitized single-line tool name (at most {@link MAX_TOOL_NAME_CHARS} chars). */
    name: string;
    /** Stable group key: `builtin`, `mcp:<serverName>` or `plugin`. */
    groupId: string;
    groupKind: ToolDefGroupKind;
    /** Sanitized MCP server name; only for `groupKind === 'mcp'`. */
    serverName?: string;
    /** Heuristic weight of the whole tool definition (at least 1). */
    weight: number;
}
/** Origin group of one raw tool name. */
export interface ToolDefGroupRef {
    id: string;
    kind: ToolDefGroupKind;
    serverName?: string;
}
/**
 * Classify one tool name into its origin group: host MCP servers
 * (`mcp__<serverName>__<rawName>`), the host's own core tools, or any other
 * plugin-provided tool.
 */
export declare function classifyToolDefName(rawName: string): ToolDefGroupRef;
/** Number of usable tool definition objects in a `request/header.tools` value. */
export declare function countToolDefs(tools: unknown): number;
/**
 * Parse a `request/header.tools` value into sanitized per-tool weights. Tolerates
 * a non-array value and non-object entries; never retains a description,
 * parameters or any other schema body.
 */
export declare function parseHeaderToolDefs(tools: unknown): RawToolDefItem[];
/**
 * Fold parsed tool definitions into the {@link ToolsDefBreakdown} whose group
 * tokens sum strictly to `toolsDefTokens` whenever at least one tool exists.
 * With no tools at all the breakdown keeps the level-1 token figure and states
 * an empty group / top-tool list instead of inventing shares.
 */
export declare function buildToolsDefBreakdown(items: readonly RawToolDefItem[], toolsDefTokens: number): ToolsDefBreakdown;
/** Parse and fold a raw `request/header.tools` value in one step. */
export declare function analyzeHeaderTools(tools: unknown, toolsDefTokens: number): ToolsDefBreakdown;
/** One active section fact parsed from a structured `system/message`. */
export interface SystemSectionFact {
    name: string;
    weight: number;
}
/** Heuristic detail of one live `system/message` node. */
export interface SystemNodeAnalysis {
    /** Heuristic tokens of the whole node (same basis as the level-1 system bucket). */
    tokens: number;
    /** Heuristic tokens of the in-prompt skill index blocks. */
    skillCatalogTokens: number;
    /** Active section count; absent when the node carries no structured `source.sections`. */
    sectionCount?: number;
    /** Active section metadata (name + heuristic weight); absent on legacy whole-prompt messages. */
    sections?: readonly SystemSectionFact[];
}
/**
 * Read one `system/message` node: its heuristic token weight plus the share of
 * an in-prompt skill index. A structured `source.sections` array wins (an active
 * section whose name mentions `skill` and carries a legal `contentIndex`); a
 * legacy whole-prompt message falls back to the `<available_skills>` block.
 */
export declare function analyzeSystemNode(data: unknown): SystemNodeAnalysis;
/** First-level bucket split of one surface node. */
export interface SurfaceNodeSplit {
    system: number;
    conversation: number;
    reasoning: number;
    tool: number;
}
/** Dynamic-window split of one surface node. */
export interface DynamicNodeSplit {
    conversation: number;
    injected: number;
    summary: number;
    /** Present only when the node is host-injected context. */
    injectedCategory?: InjectedContextCategory;
    /** True when the node is a compaction summary checkpoint. */
    isSummary: boolean;
}
/** Full heuristic classification of one surface node. */
export interface SurfaceNodeClassification {
    tokens: number;
    buckets: SurfaceNodeSplit;
    dynamic: DynamicNodeSplit;
}
/**
 * Estimate heuristic tokens of a `user/message` payload without double-counting
 * structured `source` metadata (e.g. `skill-catalog.entries` or `changes`).
 */
export declare function estimateUserMessageTokens(data: Record<string, unknown> | undefined): number;
/**
 * Classify one live surface node into its first-level buckets and its dynamic
 * sub-bucket (conversation / injected category / compaction summary).
 *
 * Classification priority of a `user/message`, in order: compaction checkpoint →
 * real human input → agent instructions → skill catalog → skill invocation →
 * runtime snapshot → any other producer-declared kind. `developer/message` is
 * always injected `developer`; assistant text blocks stay conversation.
 */
export declare function classifySurfaceNode(event: ContextSurfaceEventLike): SurfaceNodeClassification;
/** Scale a first-level split onto an official per-node token figure. */
export declare function scaleSurfaceNodeSplit(split: SurfaceNodeSplit, targetTokens: number): SurfaceNodeSplit;
/** One node's buckets after optional official per-node scaling. */
export interface AllocatedSurfaceNode {
    buckets: SurfaceNodeSplit;
    dynamic: DynamicNodeSplit;
}
/**
 * Scale one classified node onto its official per-node token figure (when the
 * host reported one) and re-split the dynamic part so it sums exactly to the
 * node's conversation bucket. A node whose dynamic weights are all zero keeps
 * its conversation tokens in `conversation`, never dropping them.
 */
export declare function allocateSurfaceNode(classified: SurfaceNodeClassification, officialNodeTokens?: number | undefined): AllocatedSurfaceNode;
/** Heuristic observation of one `request/header.tools` value. */
export interface HeaderToolsObservation {
    tokens: number;
    count: number;
    /** Optional sanitized per-tool heuristic weights for exact change attribution. */
    tools?: ReadonlyMap<string, number>;
}
/** Measure a `request/header.tools` value for shift detection. */
export declare function observeHeaderTools(tools: unknown): HeaderToolsObservation;
/**
 * Detect a significant tool-registry change against the previous header. The
 * first observed header is the cold-start baseline and never reports a shift.
 */
export declare function detectToolsShift(previous: HeaderToolsObservation | undefined, current: HeaderToolsObservation, seq: number): ContextStaticShift | undefined;
/** Heuristic observation of one `system/message` for shift detection. */
export interface SystemShiftObservation {
    tokens: number;
    /** Optional sanitized active section weights for section-level attribution. */
    sections?: ReadonlyMap<string, number>;
}
/** Measure a `system/message` payload for shift detection. */
export declare function observeSystemShift(data: unknown): SystemShiftObservation;
/**
 * Detect a significant system-prompt change against the previous
 * `system/message`. The first observed message is the cold-start baseline.
 */
export declare function detectSystemShift(previous: number | SystemShiftObservation | undefined, current: number | SystemShiftObservation, seq: number): ContextStaticShift | undefined;
/** Optional token-basis override when detecting a dynamic injection shift. */
export interface InjectedShiftOptions {
    /** Official host per-node token count when available. */
    officialNodeTokens?: number | undefined;
}
/**
 * Detect a concrete skill-body load on a `user/message` (`source.kind === 'skill-invocation'`).
 * Cold-start catalogs (`skill-catalog`) and baseline workspace rules (`agent-instructions`)
 * are tracked separately so initial session setup never masquerades as a skill load.
 */
export declare function detectInjectedSkillShift(event: ContextSurfaceEventLike, seq: number, options?: InjectedShiftOptions): ContextStaticShift | undefined;
/** Observed skill-catalog baseline for detecting mid-session catalog updates. */
export interface SkillCatalogObservation {
    tokens: number;
    names: ReadonlySet<string>;
}
/**
 * Track `skill-catalog` messages across a session. The initial cold-start
 * catalog only establishes the baseline; subsequent updates report concrete
 * added/removed skill names.
 */
export declare function detectSkillCatalogShift(previous: SkillCatalogObservation | undefined, event: ContextSurfaceEventLike, seq: number, options?: InjectedShiftOptions): {
    next: SkillCatalogObservation | undefined;
    shift?: ContextStaticShift;
};
/** Observed `agent-instructions` baseline state for detecting mid-session rule changes. */
export interface AgentInstructionsObservation {
    seenBaseline: true;
    paths: ReadonlySet<string>;
}
/**
 * Track `agent-instructions` (`AGENTS.md`) injections across a session. The
 * initial startup baseline only establishes state; mid-session nested/edited/
 * removed instruction batches report the exact changed file paths.
 */
export declare function detectInstructionsShift(previous: AgentInstructionsObservation | undefined, event: ContextSurfaceEventLike, seq: number, options?: InjectedShiftOptions): {
    next: AgentInstructionsObservation | undefined;
    shift?: ContextStaticShift;
};
/** Scale a heuristic static shift's token deltas onto an official projection basis. */
export declare function scaleStaticShift(shift: ContextStaticShift, scale: number): ContextStaticShift;
/** Build the compaction shift of one successful `compaction/end`. */
export declare function detectCompactionShift(seq: number, shadowedTokenCount: number): ContextStaticShift | undefined;
/**
 * Pick the latest significant shift. Any dynamic-injection shift (skill load,
 * skill catalog update, or workspace instruction change) that a later
 * compaction already replaced is no longer part of the live surface and is
 * dropped.
 */
export declare function selectLastStaticShift(candidates: readonly ContextStaticShift[], latestCompactionEndSeq: number): ContextStaticShift | undefined;
/** Heuristic first-level bucket weights of the live surface. */
export interface CompositionHeuristicBuckets {
    systemTokens: number;
    toolsDefTokens: number;
    conversationTokens: number;
    reasoningTokens: number;
    toolTokens: number;
}
/** One metadata-only entry extracted from an injected surface node (never prose). */
export interface InjectedDetailFact {
    label: string;
    /** Optional relative weight for proportional normalization; omitted for pure lists. */
    weight?: number;
    /** True when this change explicitly removes `label` (e.g. `agent-instructions` removal). */
    removed?: true;
}
/**
 * Extract metadata-only detail facts (instruction file paths, skill names,
 * snapshot section names or producer source kinds) from one injected surface
 * node. Never retains prompt text, descriptions, notices or file bodies.
 */
export declare function extractInjectedDetailFacts(event: ContextSurfaceEventLike, category: InjectedContextCategory, nodeTokens: number): {
    replace?: true;
    items: InjectedDetailFact[];
};
/** One injected category's live node count, heuristic tokens and optional metadata details. */
export interface InjectedCategoryFact {
    category: InjectedContextCategory;
    count: number;
    tokens: number;
    details?: readonly InjectedDetailFact[];
}
/** Heuristic dynamic-window weights of the live surface. */
export interface CompositionDynamicFacts {
    conversationTokens: number;
    summaryTokens: number;
    summaryCount: number;
    injectedByCategory: readonly InjectedCategoryFact[];
}
/** Heuristic system-prompt detail of the live surface. */
export interface CompositionSystemFacts {
    /** Heuristic tokens of every live `system/message` node. */
    rawTokens: number;
    /** Heuristic tokens of the in-prompt skill index blocks. */
    rawSkillCatalogTokens: number;
    /** Active section count; absent when no live node carried structured sections. */
    sectionCount?: number;
    /** Active section weights collected from live `system/message` nodes. */
    sections?: readonly SystemSectionFact[];
}
/** Complete input of {@link buildContextComposition}. */
export interface BuildContextCompositionInput {
    /** Active prompt tokens; normalized to a non-negative integer. */
    activeTokens: number;
    /** Official host `contextBreakdown` projection, when the host reported all three figures. */
    hostProjection?: {
        systemTokens?: number | undefined;
        toolsTokens?: number | undefined;
        messageTokens?: number | undefined;
    } | undefined;
    heuristic: CompositionHeuristicBuckets;
    dynamic: CompositionDynamicFacts;
    system: CompositionSystemFacts;
    toolDefs: readonly RawToolDefItem[];
    lastStaticShift?: ContextStaticShift | undefined;
}
/** Output of {@link buildContextComposition}. */
export interface BuildContextCompositionResult {
    /** Normalized active tokens the buckets reconcile with. */
    activeTokens: number;
    buckets: ContextCompositionSnapshot['buckets'];
    breakdown: ContextCompositionBreakdown;
}
/**
 * Build the first-level buckets and the second-level breakdown of one session's
 * live surface, under the five conservation invariants:
 *
 * 1. `systemAndToolsDefTokens === systemPromptTokens + toolsDefTokens`
 * 2. the four first-level buckets sum strictly to `activeTokens`
 * 3. `fixed.system.tokens === buckets.systemPromptTokens`
 * 4. `fixed.tools.tokens === buckets.toolsDefTokens`, and with at least one
 *    tool the group tokens sum strictly to it
 * 5. `dynamic.conversationTokens + dynamic.injectedTokens + dynamic.summaryTokens
 *    === buckets.conversationAndInjectedTokens`, and the injected categories sum
 *    strictly to `dynamic.injectedTokens`
 *
 * Paths: official projection (static base scaled down when it alone exceeds the
 * active total), heuristic fallback over all five buckets, and the
 * no-event / zero-active fallback that keeps everything in conversation.
 */
export declare function buildContextComposition(input: BuildContextCompositionInput): BuildContextCompositionResult;
//# sourceMappingURL=context-composition.d.ts.map