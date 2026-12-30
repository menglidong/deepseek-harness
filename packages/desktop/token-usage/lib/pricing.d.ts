/**
 * Pricing vocabulary and store of the token-usage plugin: the per-model
 * price rules (¥ per million tokens) backing the cost figures of the stats
 * page. The single source is the cloud feed mirrored on every dsh startup
 * into `<data dir>/pricing.ccsa.json` (the same model-price-table source
 * cc-switch-analyzer pulls); an absent or malformed mirror reports costs
 * unavailable while usage remains readable. Pricing
 * data used to layer a hand-edited `pricing.json` on top, but that path was
 * removed (see docs/decisions/implemented/2026-09-05-abolish-manual-pricing-json.md):
 * no UI entry point, wholesale-replace semantics silently drop time rules
 * and tiers, and corrections belong upstream in the model-price-table feed.
 *
 * Every record is priced individually through the analyzer's rule chain —
 * time-rule container first, then context tier, then peak slot (a slot may be
 * restricted to ISO weekdays via `daysOfWeek`, matched on the request's local
 * day) — and the aggregation keeps rows per (day, model, rate identity), so
 * a pricing-context change rebuilds stored identities from raw history.
 * Context size is approximated by the request's input-side tokens (input +
 * cacheRead + cacheWrite): the log does not carry the raw context size.
 *
 * @module token-usage/pricing
 */
import { type AssociationSnapshot } from './pricing-associations.ts';
import { type CustomPricingSnapshot } from './custom-pricing.ts';
import { type LoggerLike } from './log.ts';
export { DEFAULT_USD_EXCHANGE_RATE } from './wire.ts';
import type { BucketCosts, CustomModelPriceStatus, ModelPricing, ModelRates, ModelResolution, PeakRuleOverride, PricingOverviewModel, PricingTable, PricingUnavailableReason, PricingAssociationStatus, PricingSyncResult, ProviderPricingKind, ProviderPricingMeta, RateKey, UsageTotals } from './wire.ts';
export type { BucketCosts } from './wire.ts';
/** The cloud-feed mirror written on every startup. */
export declare const PRICING_CCSA_FILE = "pricing.ccsa.json";
/**
 * The default domestic (China) cloud pricing feed: the model-price-table
 * repository the analyzer also pulls from (¥ per million tokens, currency
 * RMB). Overridden through the `pricingUrlDomestic` config key.
 */
export declare const DEFAULT_PRICING_URL_DOMESTIC = "https://gitee.com/oyw125/model-price-table/raw/master/model_pricing.json";
/**
 * The default overseas cloud pricing feed: the same model-price-table,
 * mirrored to GitHub because the gitee CDN is slow or unreliable outside
 * mainland China. Overridden through the `pricingUrlOverseas` config key.
 */
export declare const DEFAULT_PRICING_URL_OVERSEAS = "https://raw.githubusercontent.com/LaoYueHanNi/model-price-table/master/model_pricing.json";
/** Backward-compatible alias: the domestic (gitee) default feed. */
export declare const DEFAULT_PRICING_URL = "https://gitee.com/oyw125/model-price-table/raw/master/model_pricing.json";
/** Per-mirror HTTP timeout for cloud pricing fetches (Gitee redirects through CDN/WAF). */
export declare const PRICING_SYNC_TIMEOUT_MS = 10000;
/** Bundled offline seed mirror packaged alongside the plugin (same upstream RMB schema). */
export declare const BUNDLED_PRICING_URL: URL;
/** Which cloud mirror the pricing sync prefers when no explicit URL is set. */
export type PricingRegion = 'domestic' | 'overseas';
/** The URL inputs of the pricing sync: an explicit single feed, or the
 * per-region mirrors plus the chosen region. */
export interface PricingSourceInput {
    /** Explicit single feed URL; wins over every region/mirror setting. */
    pricingUrl?: string;
    /** Domestic mirror override; defaults to the gitee feed. */
    pricingUrlDomestic?: string;
    /** Overseas mirror override; defaults to the github feed. */
    pricingUrlOverseas?: string;
    /** Which mirror to pull when `pricingUrl` is unset; defaults to `domestic`. */
    pricingRegion?: PricingRegion;
}
/**
 * Resolve the feed URL to fetch: an explicit `pricingUrl` wins outright;
 * otherwise `pricingRegion` picks the domestic (default) or overseas mirror,
 * each overridable through its own key. Deliberately no IP sniffing — the
 * deployer sets the region once in the profile config, so the choice is
 * predictable and never depends on a third-party geo lookup.
 */
export declare function resolvePricingUrl(input?: PricingSourceInput): string;
/**
 * Resolve the ordered list of feed URLs to try during one sync:
 * - An explicit `pricingUrl` stays single-source (no unexpected fallback).
 * - Otherwise the preferred region mirror goes first, and the alternate region
 *   mirror follows as an automatic fallback when distinct.
 */
export declare function resolvePricingUrls(input?: PricingSourceInput): string[];
/** True when no custom feed URL overrides are configured (official upstream mirrors only). */
export declare function usesDefaultPricingSource(input?: PricingSourceInput): boolean;
/** One raw rate node of the cloud feed. */
interface CloudRates {
    inputCostPerMillion: number;
    outputCostPerMillion: number;
    cacheReadCostPerMillion?: number;
    cacheCreationCostPerMillion?: number;
    dailySlots?: CloudSlot[];
}
/** One raw context tier of the cloud feed. */
interface CloudTier extends CloudRates {
    threshold: number;
}
/** One raw time rule of the cloud feed. */
interface CloudTimeRule extends CloudRates {
    label?: string;
    startTime: number;
    endTime: number;
    contextTiers?: CloudTier[];
}
/** One raw holiday/exception calendar of the cloud feed. */
export interface CloudCalendar {
    label?: string;
    timeZone?: string;
    offDays?: string[];
    workDays?: string[];
}
/** One raw peak slot of the cloud feed. */
interface CloudSlot {
    label?: string;
    windows: Array<{
        startMinute: number;
        endMinute: number;
    }>;
    /** ISO weekdays 1..7 the slot applies to; absent = every day. */
    daysOfWeek?: number[];
    /** Optional key in top-level `calendars` overriding `daysOfWeek`. */
    calendar?: string;
    inputCostPerMillion: number;
    outputCostPerMillion: number;
    cacheReadCostPerMillion?: number;
    cacheCreationCostPerMillion?: number;
}
/** One raw provider metadata entry in the top-level `providers` registry. */
export interface CloudProviderMeta {
    label: string;
    kind?: ProviderPricingKind;
    aliases?: string[];
    url?: string;
}
/** One raw per-provider pricing override inside a model row. */
export interface CloudProviderPricing extends CloudRates {
    providerId: string;
    contextTiers?: CloudTier[];
    timeRules?: CloudTimeRule[];
}
/** One raw model row of the cloud feed. */
export interface CloudPricingModel extends CloudRates {
    modelId: string;
    /** Upstream family grouping (the feed's authoritative classification);
     * absent when the feed row carries none or a non-string value. */
    family?: string;
    contextTiers?: CloudTier[];
    timeRules?: CloudTimeRule[];
    aliasPatterns?: string[];
    providerOnly?: boolean;
    providers?: CloudProviderPricing[];
}
/** The cloud feed envelope. */
export interface CloudPricingData {
    version: number;
    updatedAt: number;
    currency: string;
    /** RMB per USD for display conversion; absent when the feed omits it or
     * the value is not a positive finite number. */
    usdExchangeRate?: number;
    /** Optional named holiday/exception calendars referenced by `dailySlots[].calendar`. */
    calendars?: Record<string, CloudCalendar>;
    /** Optional canonical provider/channel/subscription registry. */
    providers?: Record<string, CloudProviderMeta>;
    models: CloudPricingModel[];
}
/**
 * Coerce an unknown value into the cloud feed shape, dropping invalid model
 * rows. A wrong envelope (non-array models, non-object) reads as null, and
 * so does a non-RMB `currency` — this plugin bills in ¥ only.
 * @param value - the parsed `pricing.ccsa.json` content.
 * @returns the feed, or null when the value is not a usable RMB feed.
 */
export declare function coerceCloudPricing(value: unknown): CloudPricingData | null;
/**
 * Seed model IDs and resolve observed regex/provider names on demand.
 * Patterns cannot be expanded into a finite list of dictionary keys.
 * @param feed - the coerced cloud feed.
 * @returns a table keyed by model IDs and successfully looked-up names.
 */
export declare function cloudToTable(feed: CloudPricingData): PricingTable;
/** One model row's identity for alias → modelId folding. */
export interface CanonicalModelRef {
    modelId: string;
    aliasPatterns?: readonly string[];
}
/**
 * Resolve names lazily through the same ID/regex chain as pricing.
 * Only IDs and observed matches are enumerated; ambiguous names stay absent.
 * @param models - the feed's model rows (or the overview projection).
 * @returns name → modelId; unpriced names are not keys.
 */
export declare function canonicalMapOf(models: readonly CanonicalModelRef[]): Map<string, string>;
/**
 * The canonical model-id of one usage name under a {@link canonicalMapOf}
 * map: a priced alias (or the modelId itself) resolves to the feed's
 * modelId; an unpriced name is returned unchanged.
 * @param name - the raw model string on a record or row.
 * @param map - the alias → modelId map; undefined / missing key → `name`.
 * @returns the name the byModel table should fold onto.
 */
export declare function canonicalName(name: string, map?: ReadonlyMap<string, string>): string;
/**
 * Resolve the rate one request was billed at, mirroring the analyzer's chain:
 * the time rule covering the timestamp first (its tiers, its slots), else
 * the model root (its tiers, its slots), else the base rates.
 * @param rates - the model's full rule set.
 * @param timeMs - the request's epoch milliseconds.
 * @param contextTokens - the request's input-side tokens (tier approximation).
 * @param tzOffsetHours - timezone offset in hours for peak windows
 * (defaults to {@link SLOT_TZ_OFFSET_HOURS}, UTC+8 Beijing time).
 * @returns the billed prices plus the identity they resolved through.
 */
export declare function resolveRate(rates: ModelRates, timeMs: number, contextTokens: number, tzOffsetHours?: number): {
    prices: ModelPricing;
    key: RateKey;
};
/**
 * Look the prices of a rate identity back up under the current rule set —
 * the re-pricing path for aggregated rows. Structural drift (a rule window
 * or tier threshold that no longer exists) falls back toward the base rates,
 * so an edited table degrades gracefully instead of mis-billing.
 * A zero tier key selects the zero-threshold tier if the active rules have one.
 * For non-negative context sizes, that tier always matches below higher tiers.
 * @param rates - the model's full rule set.
 * @param key - the identity one aggregation row carries.
 * @returns the prices the key resolves to.
 */
export declare function ratesForKey(rates: ModelRates, key: RateKey): ModelPricing;
/**
 * Per-bucket billed costs (¥) of one totals row at resolved prices: each
 * bucket billed at its own per-million rate, with cache buckets falling back
 * to the plain input rate when their own rate is omitted.
 * @param totals - the aggregated token buckets.
 * @param prices - the resolved per-million prices.
 * @returns the four bucket costs in ¥.
 */
export declare function costBucketsOf(totals: UsageTotals, prices: ModelPricing): BucketCosts;
/**
 * Billed cost of one totals row at resolved prices: sum of {@link costBucketsOf}
 * so scalar totals and four-bucket splits never diverge.
 * @param totals - the aggregated token buckets.
 * @param prices - the resolved per-million prices.
 * @returns the cost in ¥.
 */
export declare function costOf(totals: UsageTotals, prices: ModelPricing): number;
/**
 * The synced cloud table of one data directory plus the alias → modelId
 * lookup, compiled identity resolver, exchange rate and history fingerprint
 * from one validated feed and association snapshot.
 * @param dir - the plugin's data directory.
 * @param logger - diagnostic sink (defaults to console).
 * @returns the flat table and the canonical map (both empty when absent).
 */
export interface PricingContext {
    feedVersion?: number;
    associations: AssociationSnapshot;
    associationStatuses: PricingAssociationStatus[];
    customPricing: CustomPricingSnapshot;
    customPriceStatuses: CustomModelPriceStatus[];
    unavailableReason?: PricingUnavailableReason;
    table: PricingTable;
    canonical: Map<string, string>;
    available: boolean;
    fingerprint: string;
    usdExchangeRate: number;
    /** Canonical provider/subscription metadata from the cloud feed (empty when absent). */
    providers: Readonly<Record<string, ProviderPricingMeta>>;
    models: PricingOverviewModel[];
    /** Active normalized user peak-pricing overrides (empty when using cloud defaults). */
    peakRules: readonly PeakRuleOverride[];
    resolveModel(name: string, provider?: string): ModelResolution;
    resolveAutomatic(name: string, provider?: string): ModelResolution;
    /** Resolve effective rate rules for `(name, provider?)`, applying the highest-precedence peak override if any. */
    ratesForModel(name: string, provider?: string): ModelRates | undefined;
}
/** One immutable feed snapshot; its indexes are private and resolutions lazy. */
export declare function pricingContextOf(feed: CloudPricingData | null, unavailableReason?: PricingUnavailableReason, associations?: AssociationSnapshot, peakRules?: readonly PeakRuleOverride[], customPricing?: CustomPricingSnapshot, runtimeProviderAliases?: Readonly<Record<string, string>>): PricingContext;
export declare function readPricingContext(dir: string, logger?: LoggerLike, peakRules?: readonly PeakRuleOverride[], runtimeProviderAliases?: Readonly<Record<string, string>>): Promise<PricingContext>;
/** Internal seam for association/custom-pricing mutations that already hold the directory queue. */
export declare function readPricingContextLocked(dir: string, logger?: LoggerLike, peakRules?: readonly PeakRuleOverride[], runtimeProviderAliases?: Readonly<Record<string, string>>): Promise<PricingContext>;
/**
 * Load the pricing table of one data directory: the synced cloud mirror
 * flattened through {@link cloudToTable}. Absent or malformed mirrors read
 * as empty so the stats route stays alive while the user retries the sync.
 * @param dir - the plugin's data directory.
 * @param logger - diagnostic sink (defaults to console).
 * @returns the validated table (possibly empty).
 */
export declare function readPricingTable(dir: string, logger?: LoggerLike): Promise<PricingTable>;
/**
 * The effective USD conversion rate (RMB per USD) of one data directory:
 * the cloud feed envelope's `usdExchangeRate` when it carries a usable one,
 * else {@link DEFAULT_USD_EXCHANGE_RATE}. Absent, malformed, or non-RMB
 * mirrors fall back the same way — display conversion never blocks on a
 * broken feed.
 * @param dir - the plugin's data directory.
 * @param logger - diagnostic sink (defaults to console).
 * @returns the positive rate the stats page converts display costs with.
 */
export declare function readUsdExchangeRate(dir: string, logger?: LoggerLike): Promise<number>;
/**
 * The cloud feed of one data directory in its model-row shape (not flattened
 * through {@link cloudToTable}): one row per model carrying the modelId, the
 * alias patterns, upstream family, and full rule set — one row per model.
 * Absent, malformed, or non-RMB mirrors read as an
 * empty list, matching {@link readPricingTable}'s stay-alive semantics.
 * @param dir - the plugin's data directory.
 * @param logger - diagnostic sink (defaults to console).
 * @returns the model rows (possibly empty).
 */
export declare function readPricingOverview(dir: string, logger?: LoggerLike): Promise<PricingOverviewModel[]>;
/** The outcome of one successful cloud sync, for the command's reply. */
export type CloudSyncResult = PricingSyncResult;
/** Load and validate the bundled offline pricing snapshot once per process. */
export declare function readBundledPricingSeed(): Promise<{
    text: string;
    version: number;
    models: number;
}>;
/**
 * Write the bundled official snapshot into `<data dir>/pricing.ccsa.json` only
 * when no local mirror file exists yet. Existing mirrors — including freshly
 * synced cloud copies or corrupt files — are never overwritten.
 */
export declare function seedBundledPricingIfMissing(dir: string, logger?: LoggerLike, isCurrent?: () => boolean): Promise<boolean>;
/**
 * Fetch the cloud pricing feed and mirror it verbatim into
 * `<data dir>/pricing.ccsa.json` (atomically: temp file + rename). When given
 * multiple candidate URLs (primary + fallback mirror), falls back on network,
 * HTTP, timeout, JSON, or schema failures while never masking concurrency or
 * source-change aborts.
 * @param dir - the plugin's data directory.
 * @param url - one feed URL or an ordered primary/fallback list.
 * @param isCurrent - guard confirming directory & source have not changed.
 * @param logger - diagnostic sink for fallback warnings.
 * @returns the sync summary.
 */
export declare function syncCloudPricing(dir: string, url: string | readonly string[], isCurrent?: () => boolean, logger?: LoggerLike): Promise<CloudSyncResult>;
//# sourceMappingURL=pricing.d.ts.map