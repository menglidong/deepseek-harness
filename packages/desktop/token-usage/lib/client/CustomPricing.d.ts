import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { CustomModelPrice, CustomModelPriceStatus } from '../wire.ts';
import type { CurrencyView } from './format.ts';
export declare function formatCustomPriceSummary(price: CustomModelPrice): string;
export declare function CustomPricingDialog({ initialModel, view, t, onClose, returnFocus, }: {
    initialModel: string | null;
    view: CurrencyView;
    t: TranslateNS<'token-usage'>;
    onClose: () => void;
    returnFocus?: HTMLElement | null;
}): ReactNode;
export declare function CloudCoveredCustomPricingNotice({ items, onManage, t, }: {
    items?: readonly CustomModelPriceStatus[] | undefined;
    onManage?: () => void;
    t: TranslateNS<'token-usage'>;
}): ReactNode;
//# sourceMappingURL=CustomPricing.d.ts.map