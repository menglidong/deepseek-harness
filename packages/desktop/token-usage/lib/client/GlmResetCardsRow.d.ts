/**
 * Compact footer row rendering Zhipu GLM Coding Plan reset-card inventory,
 * earliest expiry (countdown when auto-redeem is enabled), and recent
 * auto-redeem success/failure status. Shared by {@link GlobalQuotaPanel} and
 * {@link QuotaButton}.
 *
 * @module token-usage/client/GlmResetCardsRow
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { QuotaResetCardsSummary } from '../wire.ts';
export interface GlmResetCardsRowProps {
    resetCards: QuotaResetCardsSummary | undefined;
    t: TranslateNS<'token-usage'>;
    /** Slightly tighter top spacing inside the compact input-bar popover. */
    compact?: boolean;
    /** Clock seam for deterministic tests (defaults to `Date.now()`). */
    nowMs?: number;
}
export declare function GlmResetCardsRow({ resetCards, t, compact, nowMs }: GlmResetCardsRowProps): ReactNode;
//# sourceMappingURL=GlmResetCardsRow.d.ts.map