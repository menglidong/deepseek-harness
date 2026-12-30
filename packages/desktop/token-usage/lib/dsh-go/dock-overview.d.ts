/**
 * Pure View v2 builder and data formatter for `overview.cards`
 * (`session-overview`), mounted inside Session Details → Overview.
 *
 * Strictly budgeted: <= 16 KiB / <= 40 nodes / depth <= 6 (currently 7 nodes,
 * depth 3).
 *
 * @module token-usage/dsh-go/dock-overview
 */
import type { CostedSummary, DisplayCurrency } from '../wire.ts';
import type { DshGoCaps, DshGoKeyValueItem, DshGoViewNode } from './types.ts';
export interface LiveSessionMetrics {
    /** True while at least one non-aux model request in this session is waiting or streaming. */
    streaming: boolean;
    /** Rolling live speed while streaming, or most recent settled speed (tokens/s). */
    tokensPerSec?: number;
    /** Calibrated in-flight output tokens generated so far in the active stream. */
    inFlightOutputTokens: number;
}
export interface SessionOverviewCardData {
    cost: string;
    tokens: string;
    cacheHit: string;
    cacheTone: 'good' | 'info';
    meta: DshGoKeyValueItem[];
}
/** Build the compact View v2 tree for `overview.cards` (`session-overview`). */
export declare function buildSessionOverviewCardView(caps?: DshGoCaps): DshGoViewNode;
export interface SessionOverviewCardInput {
    summary: CostedSummary;
    currency: DisplayCurrency;
    usdExchangeRate: number;
    locale?: string;
    live?: LiveSessionMetrics;
}
/** Build the bound data payload for `overview.cards` (`session-overview`). */
export declare function buildSessionOverviewCardData(input: SessionOverviewCardInput): SessionOverviewCardData;
//# sourceMappingURL=dock-overview.d.ts.map