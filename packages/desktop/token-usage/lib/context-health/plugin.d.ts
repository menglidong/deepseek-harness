/**
 * Standalone Cordis sub-component for single-session & global context health
 * diagnostics and opt-in root-session active context compaction (Beta).
 *
 * Depends one-way on `ctx.tokenUsageCore` published by the read-only
 * `token-usage` main component. Disabling this sub-component removes the
 * context-health provider, unhooks `agent/pre-step`, and cleans up all
 * `compact_context` tool registrations while keeping billing & stats intact.
 *
 * @module token-usage/context-health/plugin
 */
import type { Context } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import { type ContextHealthPluginConfig } from './contract.ts';
export declare const name = "token-usage-context-health";
export declare const inject: string[];
export declare const Config: z<any>;
/** Loudly validate sub-component configuration, rejecting misspelled keys and invalid values. */
export declare function validateContextHealthPluginConfig(config: ContextHealthPluginConfig): void;
export declare function apply(ctx: Context, config?: ContextHealthPluginConfig): void;
//# sourceMappingURL=plugin.d.ts.map