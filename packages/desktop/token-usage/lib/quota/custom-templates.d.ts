/**
 * Extensible custom per-provider quota lookup templates (node half).
 *
 * Each template declares the non-secret parameters and write-only secrets it
 * needs, plus the host-side query implementation that normalizes upstream
 * responses into the shared {@link QuotaWindow} vocabulary. First-class
 * templates shipped here:
 * - `volcengine-coding-plan`: Volcengine Ark Coding Plan (`GetCodingPlanUsage`)
 * - `volcengine-agent-plan`: Volcengine Ark Agent Plan (`GetAFPUsage`)
 * - `aliyun-bailian-token-plan`: Alibaba Cloud Model Studio / Qwen Token Plan
 *   (personal monthly Credits via `GenerateCLIAccessToken` + Bailian console gateway)
 *
 * Adding future providers that require independent credentials or custom
 * control-plane parameters only requires registering a new template entry here
 * and adding its locale copy.
 *
 * @module token-usage/quota/custom-templates
 */
import type { CustomQuotaConfigMap, CustomQuotaTemplateDescriptor, CustomQuotaTemplateId } from '../wire.ts';
import { type QuotaQueryResult } from './types.ts';
/** Credential record scope owned by the `token-usage-quota` sub-component. */
export declare const CUSTOM_QUOTA_CREDENTIAL_SCOPE = "token-usage-quota";
/** Runtime execution context passed to a custom quota template's `query` handler. */
export interface CustomQuotaTemplateQueryContext {
    provider: string;
    params: Readonly<Record<string, string>>;
    secrets: Readonly<Record<string, string>>;
    signal?: AbortSignal;
    fetchFn: typeof fetch;
    now?: () => Date;
    /**
     * When true (live connectivity test from settings dialog), bypasses and does
     * not mutate any in-memory session/token caches.
     */
    ephemeral?: boolean;
}
/** One registered custom quota template implementation. */
export interface CustomQuotaTemplateDefinition extends CustomQuotaTemplateDescriptor {
    /** Human-readable fallback family label used when displaying diagnostics. */
    label: string;
    /** Optional per-query timeout override in ms. */
    queryTimeoutMs?: number;
    /**
     * Built-in DSH catalog route keys explicitly supported by this template,
     * mapped to their default suggested params. Built-in routes (`declared: false`)
     * appear in the Custom Quota picker only when matched by a template.
     */
    builtinProviders?: Readonly<Record<string, Readonly<Record<string, string>>>>;
    /** Validate and normalize non-secret params before saving or querying. */
    normalizeParams(raw: Readonly<Record<string, string>> | undefined): Record<string, string>;
    /** Execute the host-side upstream query using resolved secrets and params. */
    query(ctx: CustomQuotaTemplateQueryContext): Promise<QuotaQueryResult>;
}
/**
 * Deterministic, DSH-safe credential record id segment for one provider route.
 * `dsh-credentials` requires lowercase hyphenated identifiers (`[a-z0-9-]`);
 * hashing the provider route key guarantees arbitrary user-defined names
 * (uppercase, underscores, Unicode) map cleanly and never collide.
 */
export declare function customQuotaCredentialId(provider: string): string;
/**
 * Extract the Volcengine region encoded in an Ark inference host such as
 * `ark.cn-beijing.volces.com` or `ark.ap-southeast.bytepluses.com`.
 */
export declare function extractVolcengineRegionFromBaseUrl(baseUrl: string | undefined): string | undefined;
/**
 * Extract the Alibaba Cloud region encoded in a Bailian / Qwen Token Plan
 * inference host such as `token-plan.cn-beijing.maas.aliyuncs.com`,
 * `token-plan.ap-southeast-1.maas.aliyuncs.com`,
 * `token-plan.maas.qianwenaiapi.com`, `token-plan.maas.qwencloudapi.com`,
 * `coding.dashscope.aliyuncs.com`, or `coding-intl.dashscope.aliyuncs.com`.
 */
export declare function extractAliyunRegionFromBaseUrl(baseUrl: string | undefined): string | undefined;
/**
 * Look up a suggested custom quota template for an explicitly supported
 * built-in DSH catalog route key (e.g. `qwen-token-plan-individual-cn`).
 */
export declare function suggestBuiltinCustomQuotaTemplate(provider: string | undefined): {
    template: CustomQuotaTemplateId;
    params?: Record<string, string>;
} | undefined;
/**
 * Suggest a custom quota template (and default params) when a DSH provider's
 * inference `baseUrl` or built-in route key matches a known custom quota
 * template (Volcengine Ark or Alibaba Cloud Bailian / Qwen Token Plan).
 */
export declare function suggestCustomQuotaTemplate(baseUrl: string | undefined, provider?: string): {
    template: CustomQuotaTemplateId;
    params?: Record<string, string>;
} | undefined;
/**
 * Whether a built-in (non-user-declared) DSH catalog provider is adapted by
 * any registered custom quota template and therefore eligible for the Custom
 * Quota picker.
 */
export declare function isSupportedBuiltinCustomQuotaProvider(provider: string, baseUrl?: string): boolean;
/** Parse `GetCodingPlanUsage` JSON response into canonical 5h / weekly / monthly windows. */
export declare function parseVolcengineCodingPlanResponse(body: unknown): QuotaQueryResult;
/** Parse `GetAFPUsage` JSON response into canonical 5h / weekly / monthly windows + planTier. */
export declare function parseVolcengineAgentPlanResponse(body: unknown): QuotaQueryResult;
/** Primary Bailian console API for personal Token Plan quota usage. */
export declare const ALIYUN_TOKEN_PLAN_USAGE_API = "zeldaHttp.apikeyMgr./tokenplan/personal/api/v2/usage";
/** Optional Bailian console API for personal Token Plan subscription metadata. */
export declare const ALIYUN_TOKEN_PLAN_SUBSCRIPTION_API = "zeldaHttp.apikeyMgr./tokenplan/personal/api/v2/subscription";
/** Optional Bailian console API for personal Token Plan quota configuration. */
export declare const ALIYUN_TOKEN_PLAN_QUOTA_CONFIG_API = "zeldaHttp.apikeyMgr./tokenplan/personal/api/v2/quota-config";
/**
 * Invalidate in-memory temporary CLI access tokens cached for custom quota
 * templates. Call whenever credentials, region, or template selection changes
 * for a provider (or pass no arguments to clear all cached tokens).
 */
export declare function invalidateCustomQuotaTokenCache(provider?: string): void;
/**
 * Parse Alibaba Cloud Bailian personal Token Plan usage (plus optional
 * `subscription` / `quota-config` supplemental payloads) into canonical
 * {@link QuotaWindow} entries.
 */
export declare function parseAliyunBailianTokenPlanResponse(usagePayload: unknown, supplemental?: {
    subscription?: unknown;
    quotaConfig?: unknown;
}): QuotaQueryResult;
/** Ordered catalog of built-in custom quota templates. */
export declare const CUSTOM_QUOTA_TEMPLATES: readonly CustomQuotaTemplateDefinition[];
/** Look up a custom quota template by its id. */
export declare function resolveCustomQuotaTemplate(id: string): CustomQuotaTemplateDefinition | undefined;
/** Serialize the client-safe descriptor list (no functions, safe for JSON wire). */
export declare function customQuotaTemplateDescriptors(): CustomQuotaTemplateDescriptor[];
/**
 * Defensive normalization of `customQuotas` read from plugin settings.
 * Drops malformed or unknown-template entries rather than breaking the whole
 * quota sub-component on hand-edited config files.
 */
export declare function normalizeCustomQuotaConfigMap(raw: unknown): CustomQuotaConfigMap;
//# sourceMappingURL=custom-templates.d.ts.map