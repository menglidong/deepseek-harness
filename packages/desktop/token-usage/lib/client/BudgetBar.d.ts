/**
 * Compact global spending budget status strip mounted below the KPI grid on
 * both the full Usage Analytics page and the Settings section. Self-gates to
 * `null` when no limit is configured for the active currency.
 *
 * @module token-usage/client/BudgetBar
 */
import { type ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { BudgetPeriodStatus, BudgetSnapshot } from '../wire.ts';
/** Monthly spending linear projection result. */
export interface MonthlyBudgetProjection {
    projected: number;
    overLimit: boolean;
}
/**
 * Linearly extrapolate month-end spending from month-to-date spent and local
 * calendar day (`spent / elapsedDays * totalDaysInMonth`). Returns `null` when
 * pricing is unready, the period is not monthly, spent is non-positive, or
 * inputs are non-finite.
 */
export declare function projectMonthlyBudget(item: BudgetPeriodStatus, costReady: boolean, now?: () => Date): MonthlyBudgetProjection | null;
/** Props for {@link BudgetBar}. */
export interface BudgetBarProps {
    /** Global spending budget snapshot; omitted or empty periods renders nothing. */
    budget?: BudgetSnapshot | undefined;
    /** Optional navigation callback to the plugin settings card. */
    onOpenSettings?: (() => void) | undefined;
    /** Optional clock override for deterministic tests. */
    now?: (() => Date) | undefined;
    t: TranslateNS<'token-usage'>;
}
/**
 * Compute progress bar fill percentage in `[0, 100]`: unavailable or zero
 * spent stays `0%`; any positive spent clamps into `[2%, 100%]` so tiny
 * positive progress remains perceptible.
 * @param item - evaluated period status.
 * @param costReady - whether pricing is ready for cost calculation.
 */
export declare function budgetFillPercent(item: BudgetPeriodStatus, costReady: boolean): number;
/**
 * Render the single-line compact global spending budget bar, or `null` when
 * neither global nor per-provider budget periods are configured for the active
 * display currency.
 */
export declare function BudgetBar({ budget, onOpenSettings, now, t }: BudgetBarProps): ReactNode;
//# sourceMappingURL=BudgetBar.d.ts.map