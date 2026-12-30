/**
 * Secondary management dialog for proactive light-reminder settings opened
 * from the `TokenUsageCard` settings form.
 *
 * Keeps the outer settings card to a single compact summary row as more alert
 * types are added over time. Uses a native `<dialog>` (Esc closes, focus
 * returns to opener, backdrop dims) mirroring `ExcludedProvidersDialog` and
 * `ProviderBudgetDialog`, and persists immediately on Save via the shared
 * `saveAlerts` write queue.
 *
 * @module token-usage/client/ProactiveAlertsDialog
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import { type ResolvedAlertsConfig } from '../wire.ts';
/** Count enabled reminder rules and total rules for compact summaries. */
export declare function countEnabledAlertItems(alerts: ResolvedAlertsConfig): {
    enabled: number;
    total: number;
};
/** Build a single-line human summary shared by the settings card and dialog footer. */
export declare function summarizeAlerts(alerts: ResolvedAlertsConfig, t: TranslateNS<'token-usage'>): string;
export interface ProactiveAlertsDialogProps {
    /** Currently effective proactive-alert configuration. */
    alerts: ResolvedAlertsConfig;
    /** Whether edits are locked (read-only host document or active migration). */
    locked: boolean;
    /** Whether the settings document is read-only (shows an explanatory note). */
    readOnly: boolean;
    /** Persist the full proactive-alert configuration immediately. */
    onSave: (nextAlerts: ResolvedAlertsConfig) => Promise<boolean>;
    /** Called once the native `<dialog>` closes. */
    onClose: () => void;
    /** Localized translator for the `token-usage` namespace. */
    t: TranslateNS<'token-usage'>;
}
/**
 * Secondary `<dialog>` grouping the master toggle, delivery channels, and
 * extensible per-reminder rule cards.
 */
export declare function ProactiveAlertsDialog({ alerts, locked, readOnly, onSave, onClose, t, }: ProactiveAlertsDialogProps): ReactNode;
//# sourceMappingURL=ProactiveAlertsDialog.d.ts.map