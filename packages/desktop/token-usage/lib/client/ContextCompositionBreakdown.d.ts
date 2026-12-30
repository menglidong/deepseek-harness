/**
 * Second-level context composition UI (pure presentation on top of the
 * `composition.breakdown` contract):
 * - {@link LastStaticShiftBanner}: one-line explanation of the latest
 *   significant static-base / large-injection change;
 * - {@link ContextCompositionDetailPanel}: single-surface two-column breakdown
 *   separated by a 1px hairline — fixed startup overhead on the left (system
 *   prompt, tool-schema origin mix bar, top heaviest tools) and dynamic session
 *   content on the right (largest-first, aligned numeric columns, micro bars).
 *
 * Rows that carry concrete metadata lists (system prompt sections, tool origin
 * groups, loaded instruction paths, skill names, snapshot sections) open a
 * lightweight portal popover on click — never on hover — so the main panel
 * stays uncluttered while every item remains inspectable.
 *
 * @module token-usage/client/ContextCompositionBreakdown
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { ContextCompositionBreakdown, ContextCompositionSnapshot, ContextStaticShift } from '../wire.ts';
/** Column briefly tinted after a main-legend click. */
export type BreakdownColumn = 'fixed' | 'dynamic';
/**
 * One-line explanation of the latest significant static-base or live-injection
 * change. Rendered independently of the detail panel's fold state, right below
 * the main legend. When concrete changed items are available, previews them
 * inline and opens a click-triggered detail popover for the full list.
 */
export declare function LastStaticShiftBanner(props: {
    shift: ContextStaticShift;
    t: TranslateNS<'token-usage'>;
}): ReactNode;
/**
 * Single-surface two-column composition breakdown panel:
 * - Left column: fixed startup overhead (system prompt + tool definition
 *   origin mix bar + top heaviest tools exposed immediately).
 * - Right column: dynamic session content ordered largest-first so the real
 *   context drivers lead visually, with aligned numeric columns and subtle
 *   tree hairlines for sub-items.
 * - Any row with concrete metadata entries opens a compact click popover.
 */
export declare function ContextCompositionDetailPanel(props: {
    composition: ContextCompositionSnapshot;
    breakdown: ContextCompositionBreakdown;
    /** Stale tool-output count of the rot axis; drives the linkage row. */
    staleCount: number;
    /** Stale tool-output tokens of the rot axis. */
    staleTokens: number;
    /** Column briefly tinted after a main-legend click. */
    highlightColumn: BreakdownColumn | null;
    /** Opens the heavy stale tool-output panel below; omitted when there is nothing to open. */
    onOpenStale?: (() => void) | undefined;
    t: TranslateNS<'token-usage'>;
}): ReactNode;
//# sourceMappingURL=ContextCompositionBreakdown.d.ts.map