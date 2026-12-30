import { type LoggerLike } from './log.ts';
import type { CustomPricingPayload, DisplayCurrency } from './wire.ts';
/** Directory epochs reject forms from an earlier directory, including a
 * round-trip back to the same path after migration. */
export declare class CustomPricingService {
    private readonly directory;
    private readonly currency;
    private readonly logger;
    private readonly onCommitted?;
    private directoryKey;
    private directoryToken;
    constructor(directory: () => string, currency?: () => DisplayCurrency, logger?: LoggerLike, onCommitted?: (() => void) | undefined);
    directoryChanged(): void;
    private capture;
    private verify;
    private payload;
    read(modelId?: string): Promise<CustomPricingPayload>;
    mutate(operation: 'save' | 'delete', value: unknown): Promise<CustomPricingPayload>;
}
//# sourceMappingURL=custom-pricing-service.d.ts.map