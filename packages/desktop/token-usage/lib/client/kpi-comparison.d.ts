/**
 * Pure formatting and calculation helpers for the OverviewBoard's 4 headline
 * KPI cards (requests, billed cost, total tokens, cache hit rate): computes
 * equal-length period-over-period delta (%) / percentage-point shifts (pp),
 * daily averages for multi-day windows, and multi-line hover comparison copy.
 *
 * @module token-usage/client/kpi-comparison
 */
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { PeriodComparison, UsageTotals } from '../wire.ts';
import type { CurrencyView } from './format.ts';
export type KpiDeltaTone = 'good' | 'warn' | 'neutral';
export interface KpiComparisonDisplay {
    /** Formatted period-over-period delta (`↑18%`, `↓12%`, `+3.2pp`), omitted when baseline is 0. */
    readonly deltaText?: string | undefined;
    /** Semantic color tone for `deltaText`. */
    readonly deltaTone?: KpiDeltaTone | undefined;
    /** Whether the single-line caption should prefix `deltaText` with `较上期 / vs prev`. */
    readonly prefixVsPrev?: boolean | undefined;
    /** Compact daily average caption (present only when `spanDays >= 2`). */
    readonly avgText?: string | undefined;
    /** Multi-line HoverHint breakdown comparing current vs. previous period. */
    readonly tooltip: string;
}
export interface OverviewKpiComparisons {
    readonly requests?: KpiComparisonDisplay | undefined;
    readonly cost?: KpiComparisonDisplay | undefined;
    readonly tokens?: KpiComparisonDisplay | undefined;
    readonly hit?: KpiComparisonDisplay | undefined;
}
/** Cache hit rate in percentage points (`0..100`), matching {@link hitRateDisplay}'s denominator. */
export declare function hitRatePercent(totals: UsageTotals): number | null;
/** Format a percentage delta against a positive baseline; returns null when baseline <= 0. */
export declare function formatDeltaPercent(current: number, previous: number): {
    text: string;
    pct: number;
} | null;
/** Format a percentage-point shift (`pp`) between two valid hit-rate percentages. */
export declare function formatDeltaPp(currentPct: number | null, previousPct: number | null): {
    text: string;
    diff: number;
} | null;
/** Compact daily-average cost matching the suffixed symbol style of {@link formatCost}. */
export declare function formatCompactDailyCost(amountRmb: number, view: CurrencyView): string;
export declare function buildOverviewKpiComparisons(input: {
    total: UsageTotals;
    totalCost: number;
    excludedCost?: number | undefined;
    excludedSubline?: string | undefined;
    canPlotCost: boolean;
    periodComparison?: PeriodComparison | undefined;
    view: CurrencyView;
    t: TranslateNS<'token-usage'>;
}): OverviewKpiComparisons;
//# sourceMappingURL=kpi-comparison.d.ts.map