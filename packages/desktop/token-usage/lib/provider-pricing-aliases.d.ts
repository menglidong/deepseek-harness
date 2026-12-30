/**
 * Runtime URL-based provider alias inference for pricing resolution.
 *
 * When a user registers a third-party provider under an arbitrary custom route
 * key in DSH (most commonly Command Code, which is absent from pi-ai's catalog,
 * or a custom-named OpenCode Go / Vercel AI Gateway route), the configured
 * base URL still identifies the upstream billing platform. This module maps
 * such custom route keys onto canonical `model_pricing.json` provider IDs so
 * two-dimensional `(provider, model)` pricing matches automatically.
 *
 * @module token-usage/provider-pricing-aliases
 */
/** Infer a canonical `model_pricing.json` provider ID from a route's base URL. */
export declare function canonicalProviderIdFromBaseUrl(baseUrl: string | undefined): string | undefined;
/** Extract `routeKey → canonicalProviderId` aliases from `llm-pi-ai` settings and configurable providers. */
export declare function inferProviderPricingAliases(input: {
    piAiSettings?: unknown;
    configurableProviders?: ReadonlyArray<{
        id?: string;
        defaultBaseURL?: unknown;
        baseUrl?: unknown;
    }>;
}): Readonly<Record<string, string>>;
//# sourceMappingURL=provider-pricing-aliases.d.ts.map