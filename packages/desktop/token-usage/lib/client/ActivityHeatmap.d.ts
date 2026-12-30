/**
 * Multi-week activity heatmap rendered inside the OverviewBoard trend card
 * when the user switches trend mode to `heatmap`.
 *
 * Adapts the visible week span (12–52 weeks) to the card's live container
 * width via ResizeObserver so wide dashboards show a full year while narrow
 * settings panels and 390px viewports stay readable with zero horizontal
 * overflow. Clicking any active day triggers the trend card's existing
 * single-day 24h drill-down.
 *
 * @module token-usage/client/ActivityHeatmap
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { UsageDayRow, UsageHeatmapDay } from '../wire.ts';
import type { CurrencyView } from './format.ts';
import type { TrendActiveSummary, TrendChartMetric } from './TrendChart.tsx';
/** Minimum visible week columns (fits comfortably in 390px viewports). */
export declare const HEATMAP_MIN_WEEKS = 12;
/** Maximum visible week columns (one full year on wide dashboards). */
export declare const HEATMAP_MAX_WEEKS = 52;
/** Square cell side length in CSS pixels. */
export declare const HEATMAP_CELL_PX = 13;
/** Gap between adjacent cells in CSS pixels. */
export declare const HEATMAP_GAP_PX = 3;
/** Width reserved for the left weekday label column + body gap. */
export declare const HEATMAP_AXIS_WIDTH_PX = 30;
/** Discrete intensity tier (`0` = empty, `1..4` = active quartile buckets). */
export type HeatmapLevel = 0 | 1 | 2 | 3 | 4;
export interface HeatmapCellData {
    readonly day: string;
    readonly tokens: number;
    readonly requests: number;
    readonly cost?: number | undefined;
    readonly level: HeatmapLevel;
    readonly hasActivity: boolean;
    readonly inRange: boolean;
    readonly isSelectedDay: boolean;
    readonly colIndex: number;
    readonly rowIndex: number;
}
export interface HeatmapGridModel {
    readonly weeks: number;
    readonly endDay: string;
    readonly columns: readonly (readonly (HeatmapCellData | null)[])[];
    readonly monthLabels: readonly string[];
    readonly activeDays: number;
    readonly totalTokens: number;
    readonly totalRequests: number;
    readonly totalCost: number;
}
/**
 * Compute how many complete Monday–Sunday columns comfortably fit inside a
 * container width without shrinking cells or causing horizontal overflow.
 */
export declare function computeHeatmapWeeks(containerWidth: number, fallbackWeeks: number): number;
/** Convert legacy `UsageDayRow[]` payloads into {@link UsageHeatmapDay} entries. */
export declare function heatmapDaysFromUsageRows(rows: readonly UsageDayRow[]): UsageHeatmapDay[];
/**
 * Build the Monday-first multi-week grid ending at `endDay` (inclusive).
 * Quantiles are computed over the visible window's active days so color contrast
 * adapts naturally to each user's scale and to Token vs. Cost mode.
 */
export declare function buildHeatmapGrid(input: {
    days: readonly UsageHeatmapDay[];
    endDay: string;
    weeks: number;
    metric: TrendChartMetric;
    from: string;
    to: string;
    monthLabel: (monthIndexZeroBased: number) => string;
}): HeatmapGridModel;
/** Compact 5-step intensity scale legend for the trend card header. */
export declare function HeatmapLegend({ metric, t, }: {
    metric: TrendChartMetric;
    t: TranslateNS<'token-usage'>;
}): ReactNode;
export interface ActivityHeatmapProps {
    /** Multi-week active day cells (falls back to `byDay` when omitted on legacy hosts). */
    heatmapDays?: readonly UsageHeatmapDay[] | undefined;
    /** Fallback filtered daily rows for legacy hosts without `heatmapDays`. */
    fallbackDays?: readonly UsageDayRow[] | undefined;
    /** Inclusive right-end local day (`YYYY-MM-DD`); defaults to today. */
    endDay?: string | undefined;
    metric: TrendChartMetric;
    costAvailable: boolean;
    view: CurrencyView;
    from: string;
    to: string;
    compact?: boolean | undefined;
    onDayClick?: ((day: string) => void) | undefined;
    onActiveChange?: ((summary: TrendActiveSummary | null) => void) | undefined;
    onSummaryChange?: ((summary: {
        weeks: number;
        activeDays: number;
    }) => void) | undefined;
    t: TranslateNS<'token-usage'>;
}
export declare function ActivityHeatmap({ heatmapDays, fallbackDays, endDay, metric, costAvailable, view, from, to, compact, onDayClick, onActiveChange, onSummaryChange, t, }: ActivityHeatmapProps): ReactNode;
//# sourceMappingURL=ActivityHeatmap.d.ts.map