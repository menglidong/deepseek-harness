/**
 * CSV export dropdown (browser half): a borderless trigger matching the
 * filter bar's pricing overview link, opening a grouped menu over the six
 * export dimensions (`EXPORT_KINDS`) with full keyboard navigation and
 * programmatic Blob download.
 *
 * @module token-usage/client/ExportMenu
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import { type ExportKind } from '../wire.ts';
/** Props accepted by {@link ExportMenu}. */
export interface ExportMenuProps {
    from: string;
    to: string;
    project: string;
    model: string;
    provider?: string | undefined;
    /** Active narrow-panel detail tab when applicable, tagged beside its matching entry. */
    activeTab?: ExportKind;
    /** Opens the range bill-share dialog with the same filters as the CSV exports. */
    onOpenShare: () => void;
    onError: (message: string) => void;
    onNotice?: (message: string) => void;
    t: TranslateNS<'token-usage'>;
}
/**
 * Render the lightweight CSV export trigger and grouped dropdown menu.
 * @param props - active filters, optional active tab badge, callbacks, and translator.
 * @returns the wrapper containing the trigger and, while open, the menu popover.
 */
export declare function ExportMenu({ from, to, project, model, provider, activeTab, onOpenShare, onError, onNotice, t, }: ExportMenuProps): ReactNode;
//# sourceMappingURL=ExportMenu.d.ts.map