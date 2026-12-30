/**
 * Annual report computation for a target calendar year: aggregates completed
 * conversation & compaction requests (plus compaction, web-tool, and
 * RATE_LIMIT failure counters) into overview, habits, spend, workflow, and
 * two-segment developer title sections matching {@link AnnualReportPayload}.
 *
 * @module token-usage/annual-report
 */
import { type PricingContext } from './pricing.ts';
import { type SessionMetaEntry } from './stats.ts';
import { type UsageRecord } from './usage-record.ts';
import { type AnnualReportPayload, type AnnualReportPrivacy, type CostState, type DailySlot, type DisplayCurrency, type ModelRates, type UsageTotals } from './wire.ts';
/** Input parameters for {@link computeAnnualReport}. */
export interface ComputeAnnualReportInput {
    year: number;
    records: readonly UsageRecord[];
    meta: ReadonlyMap<string, SessionMetaEntry>;
    pricing: PricingContext;
    currency: DisplayCurrency;
    costState: CostState;
    excludedCostProviders?: ReadonlySet<string>;
    providerCostMultipliers?: ReadonlyMap<string, number>;
    privacy?: Partial<AnnualReportPrivacy>;
    /** 当前本地时间（用于判断 isYtd 以及 `to` 日期），默认 `new Date()` */
    now?: Date;
}
/** Resolve the daily peak slots for the same rule/tier node `resolveRate` picks. */
export declare function resolveNodeSlots(rates: ModelRates, timeMs: number, contextTokens: number): readonly DailySlot[];
/** Highest catalog cost among a node's daily peak slots for one totals row. */
export declare function maxPeakSlotCost(totals: UsageTotals, slots: readonly DailySlot[]): number;
/**
 * Compute the complete annual report payload for `input.year` from raw usage
 * records, session metadata, and pricing context.
 */
export declare function computeAnnualReport(input: ComputeAnnualReportInput): AnnualReportPayload;
//# sourceMappingURL=annual-report.d.ts.map