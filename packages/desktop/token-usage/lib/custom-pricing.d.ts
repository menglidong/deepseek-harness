import type { CustomModelPrice, CustomPricingStorageError } from './wire.ts';
export declare const CUSTOM_PRICING_FILE = "custom-pricing.json";
export interface CustomPricingFile {
    version: 1;
    revision: number;
    prices: CustomModelPrice[];
}
export type CustomPricingSnapshot = {
    state: 'ready';
    file: CustomPricingFile;
    source: string | null;
} | {
    state: 'unavailable';
    error: CustomPricingStorageError;
    source: string | null;
};
export declare function coerceCustomModelPrice(value: unknown): CustomModelPrice | null;
export declare function coerceCustomPricing(value: unknown): CustomPricingFile | null;
/** Missing file reads as empty; malformed or unreadable durable choices are never erased. */
export declare function readCustomPricing(dir: string): Promise<CustomPricingSnapshot>;
/** Caller holds the directory queue. Verify both the directory epoch and
 * original bytes immediately before replacing durable custom prices. */
export declare function writeCustomPricing(dir: string, expected: CustomPricingSnapshot & {
    state: 'ready';
}, file: CustomPricingFile, verifyDirectory: () => void): Promise<void>;
//# sourceMappingURL=custom-pricing.d.ts.map