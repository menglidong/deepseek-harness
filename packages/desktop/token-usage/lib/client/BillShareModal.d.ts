/**
 * Range bill-share dialog: a live card preview on the left, and a compact
 * control rail on the right (date range, temporary include-excluded-providers
 * switch, and single-row copy / download PNG actions). Data follows the
 * project/model filters that opened the dialog.
 *
 * @module token-usage/client/BillShareModal
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { CurrencyView } from './format.ts';
export interface BillShareModalProps {
    /** The exporter's current inclusive date filter; matched to a preset or used as custom. */
    initialFrom: string;
    initialTo: string;
    /** Active project filter as sent to the stats endpoint ('' = all projects). */
    project: string;
    /** Active model filter ('' = all models). */
    model: string;
    /** Active provider filter ('' = all providers). */
    provider?: string | undefined;
    /** Display label for the active project filter, when one is applied. */
    projectLabel?: string | undefined;
    /** Display label for the active provider filter, when one is applied. */
    providerLabel?: string | undefined;
    /** Display currency view of the stats page that opened the dialog. */
    view: CurrencyView;
    onClose: () => void;
    t: TranslateNS<'token-usage'>;
    /** Test seam for the panel's local "today" day key. */
    todayKey?: string | undefined;
}
/**
 * Render the bill-share dialog for the stats filter that opened it.
 */
export declare function BillShareModal({ initialFrom, initialTo, project, model, provider, projectLabel, providerLabel, view, onClose, t, todayKey: todayKeyProp, }: BillShareModalProps): ReactNode;
//# sourceMappingURL=BillShareModal.d.ts.map