/**
 * Shared muted reference-cost presentation for excluded-cost providers,
 * models, requests, and KPI cost cards.
 *
 * @module token-usage/client/ExcludedCostText
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { CostState } from '../wire.ts';
import type { CurrencyView } from './format.ts';
/**
 * Format the muted KPI / CostPill subline when at least one excluded-cost
 * provider contributed requests in the active window. Returns `undefined`
 * when pricing is unavailable or no provider was excluded.
 */
export declare function excludedCostSubline(excludedCost: number | undefined, excludedProviderCount: number | undefined, costState: CostState | undefined, view: CurrencyView, t: TranslateNS<'token-usage'>): string | undefined;
/**
 * Derive the cost KPI card's main value and muted state: when every route in
 * the window is excluded (`totalCost === 0 && excludedProviderCount > 0`),
 * dims the `0.00` figure and appends the muted strikethrough catalog cost.
 */
export declare function costCardDisplay({ totalCost, excludedCost, excludedProviderCount, costState, view, }: {
    totalCost: number;
    excludedCost?: number | undefined;
    excludedProviderCount?: number | undefined;
    costState?: CostState | undefined;
    view: CurrencyView;
}): {
    value: ReactNode;
    valueMuted: boolean;
};
/**
 * Render a muted strikethrough reference cost (or `—` when unpriced /
 * unavailable) paired with the quiet 「不计入」 badge.
 */
export declare function ExcludedCostValue({ excludedCost, available, view, t, compact, }: {
    excludedCost?: number | undefined;
    available?: boolean | undefined;
    view: CurrencyView;
    t: TranslateNS<'token-usage'>;
    compact?: boolean | undefined;
}): ReactNode;
//# sourceMappingURL=ExcludedCostText.d.ts.map