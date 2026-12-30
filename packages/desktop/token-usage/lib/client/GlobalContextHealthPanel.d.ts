/**
 * Global context health summary panel (Step 2A): renders cross-session health
 * distribution, currency-separated extra overhead breakdown, structural
 * averages, and a triage list of heavy / action-advised sessions. Shared by
 * the main page's full-width 6th card and Settings → Context tab.
 *
 * Strictly read-only — never mutates compaction config, never mixes currencies,
 * and never triggers automatic full scans on load.
 *
 * @module token-usage/client/GlobalContextHealthPanel
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { DisplayCurrency, GlobalAdvisoryOverview, GlobalContextHealthOverview } from '../wire.ts';
export declare function GlobalAdvisorySection({ advisories, compact, canOpen, onSessionOpen, t, }: {
    advisories: GlobalAdvisoryOverview;
    compact: boolean;
    canOpen: (sessionId: string) => boolean;
    onSessionOpen?: ((sessionId: string) => void) | undefined;
    t: TranslateNS<'token-usage'>;
}): ReactNode;
/** Issue-cause filter dedicated to the global Context Analysis view. */
export type ContextReasonFilter = '' | 'axis-rot' | 'axis-pressure' | 'axis-locality' | 'multiplier-pressure-x-locality' | 'compaction-page-fault' | 'model-switch';
/** Review list sort mode inside Context Analysis. */
export type ContextReviewSort = 'loss' | 'pressure' | 'rot' | 'recent';
/** Page size for the abnormal sessions triage list. */
export declare const ABNORMAL_REVIEW_PAGE_SIZE = 10;
/** Format a monetary figure already denominated in `currency` (no FX division). */
export declare function formatHealthAmount(amount: number, currency: DisplayCurrency): string;
export interface GlobalContextHealthPanelProps {
    overview: GlobalContextHealthOverview | undefined;
    t: TranslateNS<'token-usage'>;
    /** Compact spacing for narrower containers. */
    compact?: boolean | undefined;
    /** Dedicated full-page view: lifts the triage list height cap so rows flow naturally. */
    fullPage?: boolean | undefined;
    /** Optional issue-cause filter controlled by the Context Analysis filter bar. */
    reasonFilter?: ContextReasonFilter | undefined;
    /** Optional callback to toggle `reasonFilter` when clicking row cause/model-switch tags. */
    onReasonFilterChange?: ((reason: ContextReasonFilter) => void) | undefined;
    sessionListed?: ((id: string) => boolean) | undefined;
    onSessionOpen?: ((id: string) => void) | undefined;
    /** Navigates to the plugin settings card where the user can run a full scan. */
    onOpenPluginSettings?: (() => void) | undefined;
}
export declare function GlobalContextHealthPanel({ overview, t, compact, fullPage, reasonFilter, onReasonFilterChange, sessionListed, onSessionOpen, onOpenPluginSettings, }: GlobalContextHealthPanelProps): ReactNode;
//# sourceMappingURL=GlobalContextHealthPanel.d.ts.map