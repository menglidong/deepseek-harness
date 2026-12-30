/**
 * Resident left-sidebar mini summary card (browser half): registered into
 * `sidebar.footer.action` while `sidebarSummaryEnabled` is on. Renders a
 * restrained two-row summary when the sidebar is expanded (`wide === true`)
 * and degrades cleanly to a 36×36 status-ring icon on the 56px collapsed rail
 * (`wide === false`). Clicking opens the Token Usage main panel; hovering
 * reuses the shared `HoverHint` to show today's cache hit rate, next peak
 * transition countdown, budget progress, and top providers.
 *
 * @module token-usage/client/SidebarSummaryCard
 */
import { type ReactNode } from 'react';
import type { PropsLocale, PropsRuntime, TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import { type PeakScheduleStatus, type SidebarSummaryPayload } from '../wire.ts';
import { type HoverHintTone } from './HoverHint.tsx';
import type { SidebarSummaryController } from './sidebar-summary-controller.ts';
export type SidebarSummarySignalTone = 'exceeded' | 'warn' | 'peak' | 'offpeak' | 'none';
export interface SidebarSummarySignal {
    readonly tone: SidebarSummarySignalTone;
    readonly shortLabel: string;
    readonly hintTone: HoverHintTone;
}
/**
 * Resolve the single visual status slot using strict urgency precedence:
 * `budget exceeded > budget warn > peak > off-peak > none`.
 */
export declare function resolveSidebarSummarySignal(data: SidebarSummaryPayload | null, peakStatus: PeakScheduleStatus | undefined, selectedProvider: string | undefined, t: TranslateNS<'token-usage'>): SidebarSummarySignal;
export type SidebarSummaryCardProps = PropsRuntime<'sidebar.footer.action'> & PropsLocale<'token-usage'> & {
    controller: SidebarSummaryController;
    openPanel: () => void;
    isPanelActive?: (() => boolean) | undefined;
    subscribePanelActive?: ((listener: () => void) => () => void) | undefined;
};
/**
 * Render the dual-state resident left-sidebar mini summary card.
 */
export declare function SidebarSummaryCard({ wide, controller, openPanel, isPanelActive, subscribePanelActive, t, }: SidebarSummaryCardProps): ReactNode;
//# sourceMappingURL=SidebarSummaryCard.d.ts.map