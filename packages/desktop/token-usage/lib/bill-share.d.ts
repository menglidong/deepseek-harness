/**
 * Range bill-share aggregation: folds a costed stats summary plus the raw
 * records of the same filter window into the snapshot a share card needs
 * (totals, model shares, daily points, savings, previous-range comparison).
 *
 * The token/cost/daily/model facts come from the already filtered
 * `CostedSummary` so the share card reconciles with the stats page. Only the
 * pricing-derived savings and the project attribution need the raw records.
 *
 * @module token-usage/bill-share
 */
import { type PricingContext } from './pricing.ts';
import { type SessionMetaEntry } from './stats.ts';
import { type UsageRecord } from './usage-record.ts';
import { type BillShareSummary, type CostedSummary, type PeriodCompareMode } from './wire.ts';
/** Inclusive range bounds of a share snapshot. */
export interface BillShareRange {
    from: string;
    to: string;
}
/** Inputs for {@link computeBillShare}. */
export interface ComputeBillShareInput {
    /** Inclusive local day bounds; both must be real `YYYY-MM-DD` days with `from <= to`. */
    from: string;
    to: string;
    /** Costed summary for exactly `[from, to]`, already scoped by the active project/model filters. */
    summary: CostedSummary;
    /** Raw records behind the same filter window, used for savings pricing. */
    records: readonly UsageRecord[];
    /** Session metadata used to attribute the top project. */
    meta: ReadonlyMap<string, SessionMetaEntry>;
    /** Pricing context that produced the summary's costs. */
    pricing: PricingContext;
    /** Cost of the equal-length range immediately before `from`, or null when it has no usage. */
    previousCost: number | null;
    /** Provider route keys excluded from saved-cost estimates; defaults to none. */
    excludedCostProviders?: ReadonlySet<string>;
    /** Custom billing multipliers keyed by provider route key. */
    providerCostMultipliers?: ReadonlyMap<string, number>;
    /** Clock for `generatedAt`; defaults to the current time. */
    now?: Date;
}
/** Shift a `YYYY-MM-DD` local day key by whole days (UTC arithmetic avoids DST). */
export declare function shiftDay(day: string, deltaDays: number): string;
/** Number of days in the inclusive range, or 0 when either bound is missing or inverted. */
export declare function daysInclusive(from: string, to: string): number;
/** Every local day key in the inclusive range, ascending. */
export declare function eachDay(from: string, to: string): string[];
/** The equal-length range immediately before `[from, to]`. */
export declare function previousRangeOf(from: string, to: string): BillShareRange;
/**
 * Resolve the comparison baseline range for `[from, to]` under a comparison
 * alignment strategy:
 * - `'prev-week'`: the full previous Monday–Sunday calendar week preceding
 *   `from`'s week (e.g. WTD Mon–Fri vs. full last week Mon–Sun).
 * - `'prev-month'`: the full previous calendar month (e.g. MTD Dec 1–25 or
 *   Dec 1–31 vs. full Nov 1–30); falls back to contiguous when `[from, to]`
 *   crosses months.
 * - `'contiguous'` (default): equal-length range immediately preceding `from`.
 */
export declare function comparisonRangeOf(from: string, to: string, mode?: PeriodCompareMode): BillShareRange;
/**
 * Build one range's bill-share snapshot from the costed summary, raw records,
 * session metadata, and pricing context.
 */
export declare function computeBillShare(input: ComputeBillShareInput): BillShareSummary;
//# sourceMappingURL=bill-share.d.ts.map