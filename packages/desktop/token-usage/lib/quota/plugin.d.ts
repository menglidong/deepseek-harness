/**
 * Standalone Cordis sub-component for provider quota/balance lookup
 * (`/token-usage/quota`).
 *
 * Kept separate from the main `token-usage` plugin so users can switch off
 * quota lookup (and all credential/network access it needs) from the DSH
 * plugin manager without losing local token usage tracking.
 *
 * @module token-usage/quota/plugin
 */
import type { Context, Volatile } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import { type CustomQuotaConfigMap, type GlmAutoRedeemConfig } from '../wire.ts';
export declare const name = "token-usage-quota";
/** Composition knobs of the quota sub-component. */
export interface QuotaPluginConfig {
    /** Master switch; `false` skips credential wiring and answers `disabled`. */
    enabled?: boolean;
    /** Background refresh interval in seconds (15–3600). */
    intervalSec?: number;
    /** Non-secret per-provider custom quota rules (secrets live in `ctx.credentials`). */
    customQuotas?: Volatile<CustomQuotaConfigMap> | CustomQuotaConfigMap;
    /** Zhipu GLM Coding Plan reset-card expiring auto-redeem settings (disabled by default). */
    glmAutoRedeem?: Volatile<GlmAutoRedeemConfig> | GlmAutoRedeemConfig;
}
export declare const Config: z<any>;
export declare function apply(ctx: Context, config?: QuotaPluginConfig): void;
//# sourceMappingURL=plugin.d.ts.map