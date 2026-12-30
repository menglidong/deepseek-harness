/**
 * Quota orchestration service (node half): resolve the current provider,
 * route it through the adapter registry, resolve credentials, and serve
 * normalized {@link QuotaPayload}s with a per-provider TTL cache and
 * in-flight dedupe so N open sessions polling never hammer a provider's
 * quota endpoint.
 *
 * Cache policy: ok results cache per provider for `cacheTtlMs` (default
 * 45s — under the client's poll cadence, so a poll usually hits memory).
 * Error results do not cache, so the panel's retry / open-to-refresh
 * actually re-queries; in-flight callers still collapse into one outbound
 * request. `no-provider` / `unsupported` resolutions are pure settings
 * reads and never cache. A provider CHANGE invalidates by key (cache is
 * keyed by route), so switching providers serves fresh at once.
 *
 * @module token-usage/quota/quota-service
 */
import type { CustomQuotaRuleConfig, QuotaOverviewPayload, QuotaPayload, QuotaResetCardsSummary, QuotaSnapshot } from '../wire.ts';
import type { CustomQuotaSecretPayload } from './custom-store.ts';
import { MagpieDetector } from './adapters/magpie.ts';
import type { ProviderSighting } from './provider-tracking.ts';
import { type ResolvedQuotaCredentials } from './credentials.ts';
import type { AccountBalanceReader } from './types.ts';
/** One provider route candidate considered by the global quota overview. */
export interface QuotaProviderCandidate {
    /** Provider route key (e.g. `zai-coding-cn`, `deepseek-account`, `magpie`). */
    provider: string;
    /** True when the route is currently active in `llm.listProviders()` or
     * explicitly user-declared; gates gateway probing so unconfigured catalog
     * entries never trigger outbound `/v1` probes. */
    active?: boolean;
    /** True when the route is user-declared/custom-configured (`declared: true`
     * in `llm.listConfigurableProviders()`) rather than a built-in DSH catalog route. */
    declared?: boolean;
}
/** Options for {@link QuotaService.snapshotAll}. */
export interface QuotaOverviewOptions {
    /** Bypass the per-provider TTL cache (in-flight dedupe still applies). */
    forceRefresh?: boolean;
    /** Restrict the query to one provider route (used by single-card refresh/retry). */
    provider?: string;
}
/** The seams the service runs over (index.ts wires the host services in). */
export interface QuotaServiceDeps {
    /** Route key + model of the provider the asking session uses, if
     * determinable (the request tracker's latest sighting, else the default
     * selection). The model rides along for adapters that scope a whole
     * gateway's report by it (magpie). */
    resolveSighting: (sessionId: string | undefined) => ProviderSighting | undefined;
    /** Credential chain seam; see credentials.ts. */
    resolveCredentials: (provider: string) => Promise<ResolvedQuotaCredentials>;
    /** All known provider route candidates for the global overview. Absent yields an empty list. */
    listProviders?: () => readonly QuotaProviderCandidate[];
    /** Transport (global fetch in production, a stub in tests). */
    fetchFn?: typeof fetch;
    /** The poll cadence stamped on every payload (seconds). */
    intervalSec?: number;
    /** Ok-result cache lifetime; tests shrink it. Errors never cache. */
    cacheTtlMs?: number;
    /** Clock seam; tests freeze it. */
    now?: () => number;
    /** DeepSeek account wallets. Absent readers make that route `signed-out`. */
    readAccountBalance?: AccountBalanceReader;
    /** The magpie-gateway probe consulted when no registry adapter matches
     * a route; tests stub it. Defaults to a plain detector instance. */
    magpieDetector?: MagpieDetector;
    /** Resolve a user-configured custom quota rule for one provider route, if any. */
    resolveCustomRule?: (provider: string) => CustomQuotaRuleConfig | undefined;
    /** List provider route keys that currently carry a custom quota rule. */
    listCustomProviders?: () => readonly string[];
    /** Read host-stored secrets for a custom quota provider (called ONLY when enabled). */
    readCustomSecrets?: (provider: string) => Promise<CustomQuotaSecretPayload | undefined>;
    /** Optional hook decorating a cached/fresh ok snapshot right before returning it. */
    decorateSnapshot?: (snapshot: QuotaSnapshot) => QuotaSnapshot;
}
/** The quota orchestration service. */
export declare class QuotaService {
    #private;
    constructor(deps: QuotaServiceDeps);
    /** The poll cadence every payload carries. */
    get intervalSec(): number;
    /** Clear cached quota snapshots (called when custom rules or credentials change). */
    clearCache(): void;
    /** Peek the newest cached reset-card summary for one adapter id (zero network). */
    peekResetCardsByAdapter(adapterId: string): QuotaResetCardsSummary | undefined;
    /**
     * The payload for one asking session: hidden variants short-circuit
     * without any network; a supported provider serves its cached window
     * set or queries it (deduped per provider while in flight).
     * @param sessionId - the asking conversation session ('' / undefined
     * when the caller has no session context).
     * @param providerHint - the provider the session's model chip currently
     * selects (the host-reported NEXT selection), when the browser could read
     * one. It wins over the request tracker: the chip is the user's live
     * intent.
     * @param modelHint - that chip selection's model, paired with the live
     * provider. Without a provider hint, only the tracker's model is trusted.
     */
    snapshot(sessionId?: string, providerHint?: string, modelHint?: string): Promise<QuotaPayload>;
    /**
     * Aggregated overview across every configured, adapter-backed provider route.
     * Unconfigured (`no-credential` / `signed-out`) and unsupported routes are
     * omitted completely; real runtime failures stay as error cards so the user
     * can inspect and retry them.
     */
    snapshotAll(options?: QuotaOverviewOptions): Promise<QuotaOverviewPayload>;
}
//# sourceMappingURL=quota-service.d.ts.map