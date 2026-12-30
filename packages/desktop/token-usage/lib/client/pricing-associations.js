import { useEffect, useRef } from 'react';
import { clearUsageViewCache } from "./usage-view-cache.js";
const CHANGED_EVENT = 'token-usage:pricing-associations-changed';
const CUSTOM_PRICING_CHANGED_EVENT = 'token-usage:custom-pricing-changed';
const TABLE_CHANGED_EVENT = 'token-usage:pricing-table-changed';
const EXCLUDED_COST_PROVIDERS_CHANGED_EVENT = 'token-usage:excluded-cost-providers-changed';
const PROVIDER_COST_MULTIPLIERS_CHANGED_EVENT = 'token-usage:provider-cost-multipliers-changed';
const PEAK_RULES_CHANGED_EVENT = 'token-usage:peak-rules-changed';
const BUDGET_CHANGED_EVENT = 'token-usage:budget-changed';
let pricingRevision = 0;
export function getPricingRevision() { return pricingRevision; }
function publishPricingChange(event) {
    pricingRevision += 1;
    clearUsageViewCache();
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event(event));
    }
}
/** Clear every cached summary and refresh mounted usage views after a real commit. */
export function pricingAssociationsChanged() { publishPricingChange(CHANGED_EVENT); }
export function customPricingChanged() { publishPricingChange(CUSTOM_PRICING_CHANGED_EVENT); }
export function pricingTableChanged() { publishPricingChange(TABLE_CHANGED_EVENT); }
export function excludedCostProvidersChanged() { publishPricingChange(EXCLUDED_COST_PROVIDERS_CHANGED_EVENT); }
export function providerCostMultipliersChanged() { publishPricingChange(PROVIDER_COST_MULTIPLIERS_CHANGED_EVENT); }
export function peakRulesChanged() { publishPricingChange(PEAK_RULES_CHANGED_EVENT); }
export function budgetChanged() { publishPricingChange(BUDGET_CHANGED_EVENT); }
export function usePricingAssociationRefresh(refresh) {
    const latest = useRef(refresh);
    latest.current = refresh;
    useEffect(() => {
        const changed = () => { latest.current(); };
        window.addEventListener(CHANGED_EVENT, changed);
        window.addEventListener(CUSTOM_PRICING_CHANGED_EVENT, changed);
        window.addEventListener(TABLE_CHANGED_EVENT, changed);
        window.addEventListener(EXCLUDED_COST_PROVIDERS_CHANGED_EVENT, changed);
        window.addEventListener(PROVIDER_COST_MULTIPLIERS_CHANGED_EVENT, changed);
        window.addEventListener(PEAK_RULES_CHANGED_EVENT, changed);
        window.addEventListener(BUDGET_CHANGED_EVENT, changed);
        return () => {
            window.removeEventListener(CHANGED_EVENT, changed);
            window.removeEventListener(CUSTOM_PRICING_CHANGED_EVENT, changed);
            window.removeEventListener(TABLE_CHANGED_EVENT, changed);
            window.removeEventListener(EXCLUDED_COST_PROVIDERS_CHANGED_EVENT, changed);
            window.removeEventListener(PROVIDER_COST_MULTIPLIERS_CHANGED_EVENT, changed);
            window.removeEventListener(PEAK_RULES_CHANGED_EVENT, changed);
            window.removeEventListener(BUDGET_CHANGED_EVENT, changed);
        };
    }, []);
}
export class AssociationRequestError extends Error {
    code;
    current;
    constructor(code, current) {
        super(code);
        this.code = code;
        this.current = current;
    }
}
export class CustomPricingRequestError extends Error {
    code;
    current;
    constructor(code, current) {
        super(code);
        this.code = code;
        this.current = current;
    }
}
/** Optional pricing references and the current feed version; no usage or credentials. */
export function pricingIssueUrl(resolution, version) {
    const lines = [
        '1. Pricing reference (optional)',
        '   - Currency:',
        '   - Input price per 1 million tokens:',
        '   - Output price per 1 million tokens:',
        '   - Cache read price per 1 million tokens:',
        '   - Cache write price per 1 million tokens:',
        '   - Context window (tokens):',
        '',
        '2. Official pricing URL (optional)',
        '   - URL:',
        '',
        '3. Current pricing table version',
        `   - ${version ?? 'Unknown'}`,
    ];
    const url = new URL('https://github.com/LaoYueHanNi/model-price-table/issues/new');
    url.searchParams.set('title', `Add model pricing: ${resolution.rawName}`);
    url.searchParams.set('body', lines.join('\n'));
    return url.href;
}
//# sourceMappingURL=pricing-associations.js.map