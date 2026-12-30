/**
 * Root-session active compaction deferral tool (`defer_compaction`).
 *
 * Companion to `compact_context`: allows the model to explicitly decline a
 * context-health compaction advisory with a concise reason (ideally <= 10
 * Chinese characters or <= 6 English words) while running in parallel with
 * its normal work tools (`isConcurrencySafe: () => true`), avoiding any extra
 * LLM round-trip and feeding structured cooldown telemetry back to the
 * coordinator and usage dashboards.
 *
 * @module token-usage/context-health/defer-tool
 */
import { type ToolDefinition } from '@deepseek-ai/dsh-tools';
/** Model-facing tool name for explicit compaction deferral. */
export declare const DEFER_COMPACTION_TOOL_NAME = "defer_compaction";
/** Validated deferral request handed from the tool to the coordinator. */
export interface DeferCompactionRequest {
    reason: string;
}
/** Structured JSON result returned by `defer_compaction`. */
export interface DeferCompactionToolOutput {
    status: 'recorded' | 'disabled' | 'unavailable';
    reason: string;
    cooldownSteps?: number;
    advisoryLevel?: 'warn' | 'critical';
    advisoryTrigger?: string;
    occupancyPct?: number;
    note: string;
}
/** Host execution callback supplied by {@link ActiveCompactionCoordinator}. */
export interface DeferCompactionToolOptions {
    recordDeferral: (agent: unknown, request: DeferCompactionRequest) => Promise<DeferCompactionToolOutput> | DeferCompactionToolOutput;
}
/**
 * Create the `defer_compaction` tool definition (mounted alongside
 * `compact_context` exclusively on root main sessions when active compaction
 * collaboration is enabled).
 */
export declare function createDeferCompactionTool(options: DeferCompactionToolOptions): ToolDefinition;
//# sourceMappingURL=defer-tool.d.ts.map