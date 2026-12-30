import { configuredBudgetProviders, evaluateBudgetSnapshot, hasAnyConfiguredBudget, localDayAndMonthKeys, resolveProviderBudgetLimit, } from "./budget.js";
import { attachCosts, filterSummary } from "./stats.js";
export function evaluateGlobalBudget(whole, context, config, currency, nowMs, excludedCostProviders, providerNames, providerCostMultipliers) {
    if (!hasAnyConfiguredBudget(config, currency))
        return undefined;
    const { day, month } = localDayAndMonthKeys(nowMs);
    const { table, canonical, usdExchangeRate } = context;
    const monthSlice = filterSummary(whole, `${month}-01`, day, undefined, canonical);
    const monthSummary = attachCosts({
        ...monthSlice,
        ...(whole.costState !== undefined ? { costState: whole.costState } : {}),
    }, table, canonical, context, excludedCostProviders, providerCostMultipliers);
    const providerKeys = configuredBudgetProviders(config, currency);
    const needsProviderDaily = providerKeys.some(provider => resolveProviderBudgetLimit(config, provider, 'daily', currency) !== undefined);
    const needsProviderMonthly = providerKeys.some(provider => resolveProviderBudgetLimit(config, provider, 'monthly', currency) !== undefined);
    let providerMonthlyCostRmb;
    if (needsProviderMonthly && monthSummary.costState === 'ready') {
        providerMonthlyCostRmb = new Map();
        for (const row of monthSummary.byProvider) {
            if (row.provider !== '') {
                providerMonthlyCostRmb.set(row.provider, row.cost);
            }
        }
    }
    let providerDailyCostRmb;
    if (needsProviderDaily && monthSummary.costState === 'ready') {
        const daySummary = attachCosts({
            ...filterSummary(monthSlice, day, day, undefined, canonical),
            ...(whole.costState !== undefined ? { costState: whole.costState } : {}),
        }, table, canonical, context, excludedCostProviders, providerCostMultipliers);
        providerDailyCostRmb = new Map();
        for (const row of daySummary.byProvider) {
            if (row.provider !== '') {
                providerDailyCostRmb.set(row.provider, row.cost);
            }
        }
    }
    return evaluateBudgetSnapshot({
        config,
        currency,
        costState: monthSummary.costState,
        usdExchangeRate,
        byDay: monthSummary.byDay,
        nowMs,
        ...(providerDailyCostRmb !== undefined ? { providerDailyCostRmb } : {}),
        ...(providerMonthlyCostRmb !== undefined ? { providerMonthlyCostRmb } : {}),
        ...(excludedCostProviders !== undefined ? { excludedCostProviders } : {}),
        ...(providerNames !== undefined ? { providerNames } : {}),
    });
}
//# sourceMappingURL=budget-summary.js.map