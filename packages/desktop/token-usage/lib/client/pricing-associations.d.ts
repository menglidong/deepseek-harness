import type { CustomPricingPayload, ModelResolution, PricingAssociationsPayload } from '../wire.ts';
export declare function getPricingRevision(): number;
/** Clear every cached summary and refresh mounted usage views after a real commit. */
export declare function pricingAssociationsChanged(): void;
export declare function customPricingChanged(): void;
export declare function pricingTableChanged(): void;
export declare function excludedCostProvidersChanged(): void;
export declare function providerCostMultipliersChanged(): void;
export declare function peakRulesChanged(): void;
export declare function budgetChanged(): void;
export declare function usePricingAssociationRefresh(refresh: () => void): void;
export declare class AssociationRequestError extends Error {
    readonly code: string;
    readonly current?: PricingAssociationsPayload | undefined;
    constructor(code: string, current?: PricingAssociationsPayload | undefined);
}
export declare class CustomPricingRequestError extends Error {
    readonly code: string;
    readonly current?: CustomPricingPayload | undefined;
    constructor(code: string, current?: CustomPricingPayload | undefined);
}
/** Optional pricing references and the current feed version; no usage or credentials. */
export declare function pricingIssueUrl(resolution: ModelResolution, version?: number): string;
//# sourceMappingURL=pricing-associations.d.ts.map