/**
 * The stats HTTP route of the token-usage plugin: a webServer exact route
 * serving the JSON summary at `/token-usage/stats` for the web settings page.
 * The /api prefix is owned by the browser-transport connection plugin and its
 * RPC method table is closed, so the plugin data channel is its own route.
 *
 * @module token-usage/stats-route
 */
import type { IncomingMessage } from 'node:http';
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver';
import type { RouteAdmission } from './route-admission.ts';
import type { MigrationProgress } from './migrate.ts';
import { type LoggerLike } from './log.ts';
import type { PricingContext } from './pricing.ts';
import type { LiveSnapshot } from './request-observe.ts';
import { type ContextAdvisoryRecord } from './context-health/advisory-log.ts';
import { type ImageCompressionLogRecord } from './context-health/image-compression-log.ts';
import type { SessionMeta } from './session-meta.ts';
import { type CacheHitPredictor } from './cache-survival.ts';
import type { BudgetConfig, CostedSummary, DirectoryGuardView, DisplayCurrency, FullSyncView, GlobalAdvisoryOverview, GlobalImageCompressionOverview, PeakRuleOverride, SessionContextHealthSnapshot, SessionRequestDetails } from './wire.ts';
import { type UsageRecord } from './usage-record.ts';
import { type PricingSyncResult } from './wire.ts';
/** The stats endpoint path, exported for tests and the client half. */
export { STATS_PATH } from './wire.ts';
/** The migration-progress endpoint path, exported for the client half. */
export { MIGRATION_PATH } from './wire.ts';
/** The directory-guard endpoint path, exported for the client half. */
export { DIR_GUARD_PATH } from './wire.ts';
/** The full-sync endpoint path, exported for the client half. */
export { FULL_SYNC_PATH } from './wire.ts';
/** The pricing-overview endpoint path, exported for the client half. */
export { PRICING_PATH } from './wire.ts';
/** Sentinel query value representing sessions without a working directory. */
export { UNTITLED_PROJECT_KEY } from './stats-query.ts';
/** Sentinel query value representing records without a provider route key. */
export { MISSING_PROVIDER_KEY } from './wire.ts';
/**
 * Whether a request may read the stats: same-origin browser fetches only.
 * Browsers send `Sec-Fetch-Site` on cross-origin requests; a cross-site value
 * (or a cross-site GET from a page on another origin) is refused. The header
 * is absent for non-browser clients (curl, tests), which are allowed.
 * @param req - the incoming request.
 * @returns whether the request originates from the served page.
 */
export declare function isSameOriginFetch(req: IncomingMessage): boolean;
/** Host admission handed to a route factory; see {@link routeRejection}. */
export interface RouteGuardOptions {
    /**
     * The host peer admission check (adapted by `connectionAdmissionOf`).
     * Omitted by unit callers, which leaves the same-origin guard alone.
     */
    admission?: RouteAdmission;
}
/**
 * Whether a request may reach a route handler: the host's admission verdict
 * first, then this plugin's own same-origin guard as the second fence.
 * @param req - the incoming request.
 * @param admission - the host admission check, when the composition has one.
 * @returns the status refusing the request, or `undefined` when it may proceed.
 */
export declare function routeRejection(req: IncomingMessage, admission?: RouteAdmission, peer?: unknown): number | undefined;
/** Plain-text headers of a refused request; a refusal is never cacheable. */
export declare const REFUSAL_HEADERS: {
    readonly 'content-type': "text/plain; charset=utf-8";
    readonly 'cache-control': "no-store";
};
/**
 * The plain-text body answering a refusal status, mirroring the connection
 * package's own `/api` answers.
 * @param status - the refusal status the route is answering with.
 * @returns `unauthorized` for 401, `service unavailable` for 503, `forbidden` otherwise.
 */
export declare function refusalText(status: number): string;
/**
 * The machine error code a JSON route answers a refusal with.
 * @param status - the refusal status the route is answering with.
 * @returns the `error` code naming that refusal.
 */
export declare function refusalCode(status: number): string;
/** How the route resolves the display currency per request; a thunk so a
 * live settings change (the region pick) lands without rebuilding the route. */
export interface StatsRouteOptions {
    currency?: () => DisplayCurrency;
    /** Host admission check; omitted leaves the same-origin guard alone. */
    admission?: RouteAdmission;
    /** Reads the data directory's provider-name registry (route key → latest
     * display name) for the payload's `providerNames`; omitted serves the
     * payload without it and the client falls back to the raw keys. */
    providerNames?: () => Promise<Readonly<Record<string, string>>>;
    /** Returns currently configured/active provider route keys from the host LLM
     * directory for `fields=providers` responses. */
    activeProviders?: () => readonly string[] | undefined;
    /** Diagnostic sink for data reads; defaults to console. */
    logger?: LoggerLike;
    /** Optional pluggable pre-send cache hit predictor; defaults to the
     * recency-weighted survival-curve predictor. */
    cacheHitPredictor?: CacheHitPredictor;
    /** Reads the live request-pool display cap (default `REQUEST_POOL_LIMIT` = 20)
     * per request, so a settings update lands without re-registering the route. */
    requestPoolLimit?: () => number;
    /** The live request observer backing the usage tab's request pool. A host
     * without an observer (headless, or attached before this seam existed)
     * omits it and `fields=session` reads degrade to settled-only details. */
    live?: () => {
        snapshot: (sessionIds: readonly string[], asOf?: number) => LiveSnapshot;
        capability: SessionRequestDetails['liveCapability'];
    };
    /** Optional Beta gate for single-session and global context health features.
     * When provided and returning `false`, the route omits `contextHealth`,
     * `contextHealthOverview`, and per-row `contextHealth` summaries. Defaults to
     * enabled (`true`) when omitted so unit callers remain backward-compatible. */
    contextHealthEnabled?: () => boolean;
    /** Optional single-session runtime context health provider (`fields=session` only). */
    contextHealth?: (input: {
        sessionId: string;
        records: readonly UsageRecord[];
        pricing: PricingContext;
        currency: DisplayCurrency;
        costState: CostedSummary['costState'];
    }) => Promise<SessionContextHealthSnapshot | undefined>;
    /** Optional session-scoped active-compaction advisory ledger reader (`fields=session`). */
    sessionAdvisories?: (sessionIds: readonly string[]) => Promise<readonly ContextAdvisoryRecord[]>;
    /** Optional global active-compaction advisory aggregation reader (`scope=whole`). */
    globalAdvisoryOverview?: (options: {
        from?: string;
        to?: string;
        model?: string;
        projectSessionIds?: ReadonlySet<string>;
        meta?: ReadonlyMap<string, SessionMeta> | Readonly<Record<string, SessionMeta>>;
    }) => Promise<GlobalAdvisoryOverview | undefined>;
    /** Optional session-scoped request-image compression ledger reader (`fields=session`). */
    sessionImageCompressions?: (sessionIds: readonly string[]) => Promise<readonly ImageCompressionLogRecord[]>;
    /** Optional global request-image compression aggregation reader (`scope=whole`). */
    globalImageCompressionOverview?: (options: {
        from?: string;
        to?: string;
        model?: string;
        projectSessionIds?: ReadonlySet<string>;
    }) => Promise<GlobalImageCompressionOverview | undefined>;
    /** Reads the live spending-budget config per request so updates take effect without rebuilding the route. */
    budgetConfig?: () => BudgetConfig | undefined;
    /** Reads the set of provider route keys excluded from cost billing per request. */
    excludedCostProviders?: () => ReadonlySet<string>;
    /** Reads the map of custom billing multipliers per provider route key. */
    providerCostMultipliers?: () => ReadonlyMap<string, number>;
    /** Reads the active user peak-pricing overrides per request. */
    peakRules?: () => readonly PeakRuleOverride[];
    /** Reads runtime routeKey → canonicalProviderId aliases inferred from provider base URLs. */
    providerPricingAliases?: () => Readonly<Record<string, string>>;
    /** Optional hook awaited before reading pricing so a first-launch sync can land (or seed) cleanly. */
    ensurePricingReady?: (dataDir: string) => Promise<void>;
}
/** Live progress of a data-directory relocation; undefined when none runs. */
export type MigrationStatus = MigrationProgress | undefined;
/**
 * Build the migration-progress route the browser card polls while a move
 * runs. Read-only by construction: it answers the shared status object and
 * nothing else.
 * @param status - reads the live migration state.
 * @param options - the host admission check; omitted leaves the same-origin guard alone.
 * @returns the exact GET route answering the progress JSON.
 */
export declare function createMigrationRoute(status: () => MigrationStatus, options?: RouteGuardOptions): WebRoute;
/**
 * Build the directory-guard route the browser card consults before saving a
 * staged directory edit: the settings wire never delivers a refused write's
 * reason, so the card asks here whether the save would be refused and shows
 * the verdict's count itself. Read-only by construction: it answers the
 * caller's judge verdict and writes nothing.
 * @param judge - answers the verdict for one proposed stored path
 * (`undefined` when the save would clear the override).
 * @param options - the host admission check; omitted leaves the same-origin guard alone.
 * @returns the exact GET route answering the verdict JSON.
 */
export declare function createDirectoryGuardRoute(judge: (proposed: string | undefined) => DirectoryGuardView, options?: RouteGuardOptions): WebRoute;
/** How the pricing-overview route resolves the display currency per
 * request; a thunk so a live settings change (the region pick) lands without
 * rebuilding the route — same contract as {@link StatsRouteOptions}. */
export interface PricingRouteOptions {
    currency?: () => DisplayCurrency;
    /** Diagnostic sink for data reads; defaults to console. */
    logger?: LoggerLike;
    /** Host admission check; omitted leaves the same-origin guard alone. */
    admission?: RouteAdmission;
    /** Optional hook awaited before reading pricing so a first-launch sync can land (or seed) cleanly. */
    ensurePricingReady?: (dataDir: string) => Promise<void>;
}
/**
 * Manual refresh uses the host's saved source, never a client-supplied URL.
 * @param sync - runs one mirror refresh for the host's saved source.
 * @param options - the host admission check; omitted leaves the same-origin guard alone.
 * @returns the exact POST route answering the sync result JSON.
 */
export declare function createPricingSyncRoute(sync: () => Promise<PricingSyncResult>, options?: RouteGuardOptions): WebRoute;
/**
 * Build the pricing-overview route the settings page's overview dialog reads:
 * the full cloud-mirror model list in its model-row shape (modelId + aliasPatterns
 * + family + rules, never flattened into the alias-keyed table). The overview
 * is deliberately filter-free — it serves every model the mirror carries, so
 * it takes no query parameters and stays independent of the stats filters.
 * @param dir - reads the directory currently in force (per request, so a
 * settings-driven move starts answering from the new location at once).
 * @param options - the currency thunk; defaults to CNY (the domestic default).
 * @returns the exact GET route serving the overview JSON.
 */
export declare function createPricingRoute(dir: () => string, options?: PricingRouteOptions): WebRoute;
/**
 * Outcome of one manual full-sync trigger.
 * - `started: true` — the run kicked off; the next poll will see the live counts.
 * - `started: false, reason: 'already-running'` — a run is still in flight;
 *   the card surfaces this as the button's disabled state and a 409 response.
 */
export type FullSyncTrigger = {
    started: true;
} | {
    started: false;
    reason: 'already-running';
};
/**
 * Build the full-sync route backing the card's manual "scan again" button.
 * The handler is small by design: it only owns the request/response shape
 * (GET polls the live status, POST kicks off a run). The actual scan lives
 * on the host half and updates the shared status object, which `status()`
 * reads. The scan is fire-and-forget on POST so the request never blocks
 * behind a long walk; the card polls until the status leaves `running`.
 * @param status - reads the shared status (the same view the card renders).
 * @param trigger - kicks off a new run when the host is idle.
 * @param options - the host admission check; omitted leaves the same-origin guard alone.
 * @returns the exact route serving both methods.
 */
export declare function createFullSyncRoute(status: () => FullSyncView, trigger: () => FullSyncTrigger, options?: RouteGuardOptions): WebRoute;
/**
 * Build the stats route over a data directory the caller may relocate live.
 * @param dir - reads the directory currently in force (per request, so a
 * settings-driven move starts answering from the new location at once).
 * @param options - the currency thunk; defaults to CNY (the domestic default).
 * @returns the exact GET route serving the JSON summary.
 */
export declare function createStatsRoute(dir: () => string, options?: StatsRouteOptions): WebRoute;
//# sourceMappingURL=stats-route.d.ts.map