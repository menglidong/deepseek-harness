/**
 * The dashboards' shared overview board (browser half): the metric cards
 * (the composite first card「请求数 · 运行开销」spanning two grid
 * tracks, then cost / total / hit rate and the four buckets), the pricing
 * status line, and the trend card — titled 趋势, plotting the day's 24
 * hours on a single-day window (fixed; no plot pick) and the daily rows
 * on any wider window. Both the main page and the settings panel render
 * this same board, so the two surfaces read as one.
 *
 * @module token-usage/client/OverviewBoard
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { AssociationStorageError, AuxSummary, BucketCosts, BudgetSnapshot, CostState, DailySlot, PeakCostBreakdown, PeriodComparison, PricingUnavailableReason, UsageDayRow, UsageHeatmapDay, UsageHourRow, UsageTotals } from '../wire.ts';
import type { TrendChartMode } from './TrendChart.tsx';
import type { CurrencyView } from './format.ts';
/** Trend modes offered in the OverviewBoard trend card header. */
export type OverviewTrendMode = TrendChartMode | 'heatmap';
/** Props for the overview board — every field is derived data the section
 * (which owns the fetch and the filter state) passes down; the board never
 * requests. */
export interface OverviewBoardProps {
    /** The window's totals (the top-line aggregate). */
    total: UsageTotals;
    /** Billed cost (¥) of the window; dashed when the cost layer is out. */
    totalCost: number;
    /** Reference catalog cost (¥) of excluded-cost providers in this window. */
    excludedCost?: number | undefined;
    /** Distinct named excluded-cost providers active in this window. */
    excludedProviderCount?: number | undefined;
    /** Per-bucket billed costs (¥) of the window when `costState === 'ready'`. */
    bucketCosts?: BucketCosts | undefined;
    /** Peak vs. off-peak split over the active window; absent when no request hit a peak slot. */
    peakBreakdown?: PeakCostBreakdown | undefined;
    /** Active models' peak/off-peak daily slots (UTC+8) for single-day 24h peak backdrop bands. */
    peakSlots?: readonly DailySlot[] | undefined;
    costState: CostState;
    pricingUnavailableReason?: PricingUnavailableReason | undefined;
    associationStorageError?: AssociationStorageError | undefined;
    customPricingStorageError?: import('../wire.ts').CustomPricingStorageError | undefined;
    cloudCoveredCustomPrices?: readonly import('../wire.ts').CustomModelPriceStatus[] | undefined;
    /** The auxiliary layer driving the composite card's overhead pill
     * (absent / zero renders no pill). */
    aux?: AuxSummary | undefined;
    /** The trend's daily points (always present). */
    byDay: readonly UsageDayRow[];
    /** The trend's hourly points (a single-day window only). */
    byHour: readonly UsageHourRow[];
    /** Multi-week active day cells backing the trend card's heatmap mode. */
    heatmapDays?: readonly UsageHeatmapDay[] | undefined;
    /** Inclusive right-end local day (`YYYY-MM-DD`) of `heatmapDays`. */
    heatmapEndDay?: string | undefined;
    /** Equal-length previous-period aggregate powering KPI delta (%) and daily average sublines. */
    periodComparison?: PeriodComparison | undefined;
    /** Controlled trend mode (`interval` | `cumulative` | `heatmap`); falls back
     * to internal state when omitted. */
    trendMode?: OverviewTrendMode | undefined;
    /** Notifies parent when the user switches trend mode. */
    onTrendModeChange?: ((mode: OverviewTrendMode) => void) | undefined;
    /** The active window bounds ('' = whole range). A single-day selection
     * (from === to, both non-empty) offers the hourly toggle. */
    from: string;
    to: string;
    /** Overhead pill click: scroll to / switch to the overhead section. */
    onOverheadActivate: () => void;
    /** Multi-day trend bar click: drill into that calendar day's 24h view. */
    onDrillDay?: ((day: string) => void) | undefined;
    /** Whether the active single-day view was entered via a trend bar drill-down. */
    canExitDrill?: boolean | undefined;
    /** Return to the pre-drill multi-day range. */
    onExitDrill?: (() => void) | undefined;
    /** The settings panel's narrow body: the metric cards fall back to the
     * section's old two-rows-of-four layout (the composite card keeps its
     * pills but reads the short label), while the page's wide column keeps
     * the demo's single nine-track row. */
    compact?: boolean | undefined;
    /** Currency display view (symbol + rate). */
    view: CurrencyView;
    /** Global spending budget snapshot; omitted when unconfigured for the active currency. */
    budget?: BudgetSnapshot | undefined;
    /** Open the plugin settings card to adjust budget limits. */
    onOpenSettings?: (() => void) | undefined;
    t: TranslateNS<'token-usage'>;
}
/**
 * Render the overview board: one metric row (the composite lead card
 * spans two tracks), the pricing status, and the trend card.
 */
export declare function OverviewBoard({ total, totalCost, excludedCost, excludedProviderCount, bucketCosts, peakBreakdown, peakSlots, costState, pricingUnavailableReason, associationStorageError, customPricingStorageError, cloudCoveredCustomPrices, aux, byDay, byHour, heatmapDays, heatmapEndDay, periodComparison, trendMode, onTrendModeChange, from, to, onOverheadActivate, onDrillDay, canExitDrill, onExitDrill, compact, view, budget, onOpenSettings, t, }: OverviewBoardProps): ReactNode;
//# sourceMappingURL=OverviewBoard.d.ts.map