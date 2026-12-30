/**
 * Activity insights computation for whole-scope stats responses: 24-hour
 * distribution, contiguous 3-hour peak window, global active-day streak,
 * workday peak-schedule hours, peak/off-peak split, weekday/weekend split,
 * subagent delegation split, and top model.
 *
 * @module token-usage/activity-insights
 */
import { type PricingContext } from './pricing.ts';
import { type SessionMetaEntry } from './stats.ts';
import { type UsageRecord } from './usage-record.ts';
import { type ActivityInsights, type UsageDayRow } from './wire.ts';
/**
 * Compute consecutive active-day streaks and total distinct active days across
 * the full unfiltered ledger. Uses `Date.UTC` integer day numbers so local DST
 * transitions (23h / 25h days) never break day-difference `=== 1` checks.
 *
 * @param byDay - unfiltered `whole.byDay` rows.
 * @param nowMs - wall-clock timestamp in epoch milliseconds.
 * @returns global `current`, `longest`, and `totalActiveDays` streak metrics.
 */
export declare function computeGlobalStreak(byDay: readonly UsageDayRow[], nowMs: number): ActivityInsights['streak'];
type CandidateModelEntry = string | {
    readonly model: string;
    readonly provider?: string;
};
/**
 * Derive sorted unique local hour indices (`0..23`) that fall inside active
 * peak pricing slots for the observed `candidateModels`. Never falls back to
 * unrelated pricing-table models when the observed traffic is flat-rate. When
 * `singleDayKey` is provided (a single-day filter such as `1d`), evaluates that
 * exact calendar day so weekends and holidays naturally return `[]`.
 *
 * @param pricing - loaded pricing context.
 * @param nowMs - reference wall-clock timestamp in epoch milliseconds.
 * @param candidateModels - observed model names (or `(model, provider)` pairs) in the active filter window.
 * @param singleDayKey - optional `YYYY-MM-DD` when `from === to`.
 * @returns deduplicated ascending local hours (`0..23`), or `[]` when flat-rate / off-day / unavailable.
 */
export declare function resolvePeakScheduleHours(pricing: PricingContext, nowMs: number, candidateModels?: readonly CandidateModelEntry[], singleDayKey?: string): number[];
/** Input parameters for {@link computeActivityInsights}. */
export interface ComputeActivityInsightsInput {
    /** Raw usage records (unfiltered or pre-loaded whole-ledger records). */
    records: readonly UsageRecord[];
    /** Unfiltered whole-ledger `byDay` rows for global streak calculation. */
    wholeByDay: readonly UsageDayRow[];
    /** Session metadata index used to separate main vs. subagent requests. */
    meta: ReadonlyMap<string, SessionMetaEntry>;
    /** Loaded pricing context for canonical model folding and peak evaluation. */
    pricing: PricingContext;
    /** Reference wall-clock timestamp in epoch milliseconds (defaults to `Date.now()`). */
    nowMs?: number | undefined;
    /** Optional inclusive start day filter (`YYYY-MM-DD`). */
    from?: string | undefined;
    /** Optional inclusive end day filter (`YYYY-MM-DD`). */
    to?: string | undefined;
    /** Optional model filter (raw or canonical id). */
    model?: string | undefined;
    /** Optional session id filter (from project resolution). */
    projectSessionIds?: readonly string[] | undefined;
}
/**
 * Aggregate whole-scope usage habits (`ActivityInsights`) over completed main
 * and compaction requests matching the active date, project, and model filters,
 * while computing `streak` across the full unfiltered ledger.
 *
 * @param input - raw records, unfiltered `whole.byDay`, session metadata, pricing, and active filters.
 * @returns complete {@link ActivityInsights} payload.
 */
export declare function computeActivityInsights(input: ComputeActivityInsightsInput): ActivityInsights;
export {};
//# sourceMappingURL=activity-insights.d.ts.map