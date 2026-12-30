import type { PricingContext } from './pricing.ts';
import type { BudgetConfig, BudgetSnapshot, CostState, DisplayCurrency, TokenSummary } from './wire.ts';
export declare function evaluateGlobalBudget(whole: TokenSummary & {
    dataDir: string;
    costState?: CostState;
}, context: PricingContext, config: BudgetConfig | undefined, currency: DisplayCurrency, nowMs: number, excludedCostProviders?: ReadonlySet<string>, providerNames?: Readonly<Record<string, string>>, providerCostMultipliers?: ReadonlyMap<string, number>): BudgetSnapshot | undefined;
//# sourceMappingURL=budget-summary.d.ts.map