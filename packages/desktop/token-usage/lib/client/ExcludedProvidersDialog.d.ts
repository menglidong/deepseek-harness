/**
 * Secondary management dialog for per-provider cost billing exclusions opened
 * from the `TokenUsageCard` settings form.
 *
 * Uses a native `<dialog>` (Esc closes, focus returns to opener, backdrop dims)
 * and loads the lightweight `fields=providers` route lazily on open so the
 * settings card stays compact and incurs zero extra network traffic until the
 * user chooses to manage providers.
 *
 * @module token-usage/client/ExcludedProvidersDialog
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
/** Shared summary copy for the settings card and dialog footer. */
export declare function formatProviderCostSummary(excludedCostProviders: readonly string[], providerCostMultipliers: Readonly<Record<string, number>> | undefined, t: TranslateNS<'token-usage'>): string;
export interface ExcludedProvidersDialogProps {
    /** Currently effective excluded provider route keys from the settings store. */
    excludedCostProviders: readonly string[];
    /** Currently effective non-1 custom billing multipliers keyed by route key. */
    providerCostMultipliers?: Readonly<Record<string, number>> | undefined;
    /** Whether edits are locked (read-only host document or active migration). */
    locked: boolean;
    /** Whether the settings document is read-only (shows an explanatory note). */
    readOnly: boolean;
    /** Commit the full excluded provider list to the settings store. */
    onSave: (nextList: readonly string[]) => Promise<boolean>;
    /** Optional combined save callback persisting exclusions and multipliers together. */
    onSaveAll?: ((nextExcluded: readonly string[], nextMultipliers: Readonly<Record<string, number>>) => Promise<boolean>) | undefined;
    /** Called once the native `<dialog>` closes. */
    onClose: () => void;
    /** Localized translator for the `token-usage` namespace. */
    t: TranslateNS<'token-usage'>;
}
/**
 * Secondary `<dialog>` listing the union of ledger providers and configured
 * excluded route keys, with per-provider switches and explicit Cancel/Save.
 */
export declare function ExcludedProvidersDialog({ excludedCostProviders, providerCostMultipliers, locked, readOnly, onSave, onSaveAll, onClose, t, }: ExcludedProvidersDialogProps): ReactNode;
//# sourceMappingURL=ExcludedProvidersDialog.d.ts.map