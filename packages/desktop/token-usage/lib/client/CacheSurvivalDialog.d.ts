/**
 * Global cache-expiry observation dialog opened from the FilterBar tail action
 * next to the pricing table. Shows every `(provider, modelFamily)` observed in
 * the rolling 45-day window, whether a one-way expiry warning threshold is
 * active or still collecting timeout misses, and per-route observation details
 * tucked into HoverHint badges.
 *
 * @module token-usage/client/CacheSurvivalDialog
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
export declare function CacheSurvivalDialog({ onClose, t }: {
    onClose: () => void;
    t: TranslateNS<'token-usage'>;
}): ReactNode;
//# sourceMappingURL=CacheSurvivalDialog.d.ts.map