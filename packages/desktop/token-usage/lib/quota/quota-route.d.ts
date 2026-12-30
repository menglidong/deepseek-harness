/**
 * The quota HTTP route of the token-usage plugin: a webServer exact route
 * serving the current provider's quota payload at `/token-usage/quota`.
 * The browser half's input-bar button polls it (`?session=<id>`); the
 * same-origin guard mirrors the stats route's.
 *
 * @module token-usage/quota/quota-route
 */
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver';
import { type CustomQuotaConfigPayload, type CustomQuotaSaveRequest, type CustomQuotaTestPayload, type CustomQuotaTestRequest, type GlmAutoRedeemConfig, type GlmAutoRedeemConfigPayload, type QuotaOverviewPayload, type QuotaPayload } from '../wire.ts';
import { type RouteGuardOptions } from '../stats-route.ts';
import type { QuotaOverviewOptions } from './quota-service.ts';
/** The quota endpoint paths, exported for tests and the client half. */
export { QUOTA_CUSTOM_CONFIG_PATH, QUOTA_CUSTOM_TEST_PATH, QUOTA_GLM_AUTO_REDEEM_PATH, QUOTA_PATH, QUOTAS_PATH, } from '../wire.ts';
/**
 * Build the quota route over the orchestration service.
 * @param snapshot - resolves the payload for one asking session (the
 * `session` query parameter, undefined when absent) and its model chip's
 * current selection (`provider` + `model`, undefined when the browser
 * could not read them).
 * @param options - the host admission check; omitted leaves the same-origin guard alone.
 * @returns the exact GET route answering the quota JSON.
 */
export declare function createQuotaRoute(snapshot: (sessionId: string | undefined, providerHint: string | undefined, modelHint: string | undefined) => Promise<QuotaPayload>, options?: RouteGuardOptions): WebRoute;
/**
 * Build the aggregated global quota overview route (`/token-usage/quotas`).
 * Supports `?refresh=1` to bypass the per-provider TTL cache and `?provider=<id>`
 * to refresh a single provider card.
 */
export declare function createQuotaOverviewRoute(snapshotAll: (options: QuotaOverviewOptions) => Promise<QuotaOverviewPayload>, options?: RouteGuardOptions): WebRoute;
/** Handlers backing `/token-usage/quota/custom`. */
export interface CustomQuotaConfigRouteHandlers {
    getConfig: () => Promise<CustomQuotaConfigPayload>;
    saveRule?: (request: CustomQuotaSaveRequest) => Promise<CustomQuotaConfigPayload>;
    deleteRule?: (provider: string) => Promise<CustomQuotaConfigPayload>;
}
/**
 * Build the custom quota configuration route (`/token-usage/quota/custom`):
 * - `GET` returns templates, active DSH providers, and saved rules (boolean secret flags only);
 * - `PUT` validates and persists one rule (secrets → host `credentials`, non-secrets → settings);
 * - `DELETE ?provider=<id>` removes the rule and deletes its stored credential record.
 */
export declare function createCustomQuotaConfigRoute(handlers: CustomQuotaConfigRouteHandlers, options?: RouteGuardOptions): WebRoute;
/**
 * Build the custom quota live test route (`POST /token-usage/quota/custom/test`).
 * Runs a one-shot upstream probe on the host without persisting secrets or
 * mutating the quota cache.
 */
export declare function createCustomQuotaTestRoute(testRule: (request: CustomQuotaTestRequest) => Promise<CustomQuotaTestPayload>, options?: RouteGuardOptions): WebRoute;
/** Handlers backing `/token-usage/quota/glm-auto-redeem`. */
export interface GlmAutoRedeemConfigRouteHandlers {
    getConfig: () => Promise<GlmAutoRedeemConfigPayload>;
    saveConfig?: (config: GlmAutoRedeemConfig) => Promise<GlmAutoRedeemConfigPayload>;
}
/**
 * Build the GLM reset-card auto-redeem configuration route
 * (`/token-usage/quota/glm-auto-redeem`):
 * - `GET` returns `{ status: 'ok', settingsWritable, config }` (or `{ status: 'disabled' }`);
 * - `PUT` validates `{ enabled, before }` and persists it to settings.
 */
export declare function createGlmAutoRedeemConfigRoute(handlers: GlmAutoRedeemConfigRouteHandlers, options?: RouteGuardOptions): WebRoute;
//# sourceMappingURL=quota-route.d.ts.map