/**
 * Root-session active context compaction tool (`compact_context`).
 *
 * Schedules a balanced inter-step `compaction.compactRegion()` transaction
 * that executes after `await next()` inside `agent/pre-step` on the very next
 * step boundary — preserving tool-pairing balance, respecting host `reject`
 * gates, and never mutating the live surface while a tool call is open.
 *
 * @module token-usage/context-health/compact-tool
 */
import { type ToolDefinition } from '@deepseek-ai/dsh-tools';
/** Model-facing tool name. */
export declare const COMPACT_CONTEXT_TOOL_NAME = "compact_context";
/** Supported tail-retention modes for active compaction. */
export declare const COMPACT_RETAIN_MODES: readonly ["normal", "aggressive"];
/** One of {@link COMPACT_RETAIN_MODES}. */
export type CompactRetainMode = typeof COMPACT_RETAIN_MODES[number];
/** Validated compaction request handed from the tool to the coordinator. */
export interface CompactContextRequest {
    reason: string;
    retainRecent: CompactRetainMode;
}
/** Forward-consistent JSON result returned by `compact_context`. */
export interface CompactContextToolOutput {
    status: 'scheduled' | 'skipped' | 'disabled' | 'unavailable';
    mode?: CompactRetainMode;
    note: string;
    activeTokensBefore?: number;
    estimatedCompactableTokens?: number;
    retainedTailTokens?: number;
}
/** Host execution callback supplied by {@link ActiveCompactionCoordinator}. */
export interface CompactContextToolOptions {
    scheduleCompaction: (agent: unknown, request: CompactContextRequest) => Promise<CompactContextToolOutput> | CompactContextToolOutput;
    /** Optional hook notified when argument validation fails so the coordinator does not misattribute a retryable attempt as ignored. */
    onArgsRejected?: (agent: unknown, violations: readonly string[]) => void;
}
/**
 * Create the `compact_context` tool definition (exclusively mounted on root
 * main sessions when active compaction tool exposure is enabled).
 */
export declare function createCompactContextTool(options: CompactContextToolOptions): ToolDefinition;
//# sourceMappingURL=compact-tool.d.ts.map