import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { AssociationStorageError, CostState, CustomModelPriceStatus, CustomPricingStorageError, PricingUnavailableReason } from '../wire.ts';
export declare function costsAvailable(state?: CostState): boolean;
/** Shared failure reasons and cloud-covered custom-price prompts; matching and prices remain on the host. */
export declare function PricingStatus({ costState, pricingUnavailableReason, associationStorageError, customPricingStorageError, cloudCoveredCustomPrices, t, }: {
    costState?: CostState | undefined;
    pricingUnavailableReason?: PricingUnavailableReason | undefined;
    associationStorageError?: AssociationStorageError | undefined;
    customPricingStorageError?: CustomPricingStorageError | undefined;
    cloudCoveredCustomPrices?: readonly CustomModelPriceStatus[] | undefined;
    t: TranslateNS<'token-usage'>;
}): ReactNode;
//# sourceMappingURL=PricingStatus.d.ts.map