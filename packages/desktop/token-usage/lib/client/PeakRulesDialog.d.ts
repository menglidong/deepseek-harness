/**
 * Secondary management dialog for scoped peak-pricing window, UTC offset,
 * and extra full-day off-peak date overrides opened from `TokenUsageCard`.
 *
 * Uses a native `<dialog>` (Esc closes, focus returns to opener, backdrop dims)
 * with single-layer navigation between the rules list (+ read-only cloud defaults
 * loaded lazily from `/token-usage/pricing`) and the rule editor form.
 *
 * @module token-usage/client/PeakRulesDialog
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import { type PeakRuleOverride } from '../wire.ts';
/** Single-line summary shared by `TokenUsageCard` and tests. */
export declare function summarizePeakRules(rules: readonly PeakRuleOverride[], t: TranslateNS<'token-usage'>): string;
export interface PeakRulesDialogProps {
    /** Currently effective normalized custom peak rules. */
    peakRules: readonly PeakRuleOverride[];
    /** Whether edits are locked (read-only host document or active migration). */
    locked: boolean;
    /** Whether the settings document is read-only. */
    readOnly: boolean;
    /** Persist the full custom peak-rules list immediately. */
    onSave: (nextRules: readonly PeakRuleOverride[]) => Promise<boolean>;
    /** Called once the native `<dialog>` closes. */
    onClose: () => void;
    /** Localized translator for the `token-usage` namespace. */
    t: TranslateNS<'token-usage'>;
}
/**
 * Secondary `<dialog>` managing scoped peak-pricing rules (`provider` + `model`)
 * and displaying read-only cloud default schedules below the custom list.
 */
export declare function PeakRulesDialog({ peakRules, locked, readOnly, onSave, onClose, t, }: PeakRulesDialogProps): ReactNode;
//# sourceMappingURL=PeakRulesDialog.d.ts.map