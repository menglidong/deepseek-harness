/**
 * Secondary management dialog for custom per-provider quota lookup rules
 * ("自定义配额查询" / "Custom quota lookup"), opened from `TokenUsageCard`.
 *
 * Follows the plugin's compact dialog design: explanatory copy stays tucked
 * inside shared `HoverHint` `?` badges rather than inline helper paragraphs,
 * and the dialog uses a single unified split layout matching the rule editor
 * whether or not a provider has been selected yet.
 *
 * @module token-usage/client/CustomQuotaDialog
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import { type CustomQuotaConfigPayload } from '../wire.ts';
export interface CustomQuotaDialogProps {
    /** Called whenever rules/credentials change so the settings card summary refreshes. */
    onConfigChanged?: ((payload: CustomQuotaConfigPayload) => void) | undefined;
    /** Called once the native `<dialog>` closes. */
    onClose: () => void;
    /** Localized translator for the `token-usage` namespace. */
    t: TranslateNS<'token-usage'>;
}
/** Shared summary copy for the settings card row. */
export declare function formatCustomQuotaSummary(payload: CustomQuotaConfigPayload | null, t: TranslateNS<'token-usage'>): string;
export declare function CustomQuotaDialog({ onConfigChanged, onClose, t, }: CustomQuotaDialogProps): ReactNode;
//# sourceMappingURL=CustomQuotaDialog.d.ts.map