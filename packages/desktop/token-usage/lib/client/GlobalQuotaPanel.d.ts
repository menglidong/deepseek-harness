/**
 * Global subscription quota overview panel (browser half): renders every
 * configured, adapter-backed provider's quota snapshot in a responsive card
 * grid on the main Token Usage page (`pageView === 'quota'`).
 *
 * Fetches `/token-usage/quotas` on demand when the tab opens (never polls in
 * the background). Unconfigured and unsupported providers are omitted by the
 * host route; runtime errors stay as retryable cards.
 *
 * @module token-usage/client/GlobalQuotaPanel
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
export { clearGlobalQuotaCache } from './quota-overview.ts';
export interface GlobalQuotaPanelProps {
    /** Open the plugin's settings card (used when the quota sub-component is disabled). */
    openPluginSettings?: (() => void) | undefined;
    /** Effective provider route keys currently excluded from cost totals. */
    excludedCostProviders?: readonly string[] | undefined;
    /** Commit all routes behind this card together. Omitted when read-only/unavailable. */
    onToggleProviderCosts?: ((providerKeys: readonly string[], includeInCost: boolean) => Promise<boolean>) | undefined;
    t: TranslateNS<'token-usage'>;
}
export declare function GlobalQuotaPanel({ openPluginSettings, excludedCostProviders, onToggleProviderCosts, t, }: GlobalQuotaPanelProps): ReactNode;
//# sourceMappingURL=GlobalQuotaPanel.d.ts.map