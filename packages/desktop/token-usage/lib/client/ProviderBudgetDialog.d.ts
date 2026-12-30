/**
 * Secondary management dialog for per-provider spending budgets opened from
 * the `TokenUsageCard` settings form.
 *
 * Persists immediately on Save via the shared budget write queue while
 * enforcing same-period, same-currency bounds against the global limits.
 *
 * @module token-usage/client/ProviderBudgetDialog
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import { type BudgetConfig, type DisplayCurrency, type ProviderBudgetConfig } from '../wire.ts';
export interface ProviderBudgetDialogProps {
    /** Active display currency (`CNY` or `USD`). */
    currency: DisplayCurrency;
    /** Effective global limits for same-period bound validation. */
    globalLimits: Pick<BudgetConfig, 'daily' | 'monthly' | 'warnRatio' | 'hardBlock'>;
    /** Currently effective per-provider budgets. */
    providerBudgets: Readonly<Record<string, ProviderBudgetConfig>>;
    /** Providers currently excluded from billing (shown with an informational badge). */
    excludedCostProviders: readonly string[];
    /** Whether edits are locked (read-only host document or active migration). */
    locked: boolean;
    /** Whether the settings document is read-only (shows notice and hides save). */
    readOnly?: boolean;
    /** Whether the parent card has an unsaved `pricingRegion` draft change. */
    regionDraftPending?: boolean;
    /** Commit the full per-provider budget map immediately (legacy callback). */
    onSave?: (nextProviders: Readonly<Record<string, ProviderBudgetConfig>>) => Promise<boolean>;
    /** Commit the complete spending budget (global + per-provider) immediately. */
    onSaveBudget?: (nextBudget: BudgetConfig | undefined) => Promise<boolean>;
    /** Called once the native `<dialog>` closes. */
    onClose: () => void;
    /** Localized translator for the `token-usage` namespace. */
    t: TranslateNS<'token-usage'>;
}
/**
 * Secondary `<dialog>` for configuring per-provider daily/monthly caps and
 * over-budget policy overrides (`follow` / `block` / `warn`).
 */
export declare function ProviderBudgetDialog({ currency, globalLimits, providerBudgets, excludedCostProviders, locked, readOnly, regionDraftPending, onSave, onSaveBudget, onClose, t, }: ProviderBudgetDialogProps): ReactNode;
//# sourceMappingURL=ProviderBudgetDialog.d.ts.map