/**
 * Single-session runtime context health UI components (ADR-0001 / Step 1):
 * - {@link ContextHealthPill}: lightweight top-toolbar anchor capsule;
 * - {@link CompactionRoiInline}: expandable real ROI + working-set page-fault
 *   audit badge attached to Compaction rows in the live request pool;
 * - {@link ContextHealthCard}: standalone orthogonal health diagnostic card
 *   mounted directly below the live request pool.
 *
 * All monetary figures carried by `SessionContextHealthSnapshot` are already
 * expressed in `snapshot.currency` (`'CNY' | 'USD'`), or `null` when unpriced.
 *
 * @module token-usage/client/ContextHealthCard
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { CompactionRoiRecord, SessionContextHealthSnapshot } from '../wire.ts';
/** Anchor id of the bottom context health section for smooth jump scrolling. */
export declare const CONTEXT_HEALTH_SECTION_ID = "context-health-section";
/** Format a snapshot-currency amount (already converted by the host) with 2–3 decimals. */
export declare function formatHealthAmount(amount: number | null, currency: 'CNY' | 'USD' | null, options?: {
    signed?: boolean;
    preciseSmall?: boolean;
}): string;
/**
 * Addition #1: Top-toolbar lightweight context health capsule.
 * Hidden for cold / zero-request sessions; subdued grey-green when `level === 'ok'`.
 */
export declare function ContextHealthPill(props: {
    snapshot: SessionContextHealthSnapshot | undefined;
    hasRequests: boolean;
    isTreeScope: boolean;
    onJump: () => void;
    t: TranslateNS<'token-usage'>;
}): ReactNode;
/**
 * Addition #2: Expandable real ROI + working-set page-fault audit badge for a
 * Compaction row in the live request pool.
 */
export declare function CompactionRoiInline(props: {
    roi: CompactionRoiRecord;
    currency: 'CNY' | 'USD' | null;
    t: TranslateNS<'token-usage'>;
}): ReactNode;
/** Result returned by a one-click manual `/compact` trigger from the health card. */
export interface ManualCompactResult {
    readonly ok: boolean;
    readonly error?: string;
}
/**
 * Whether the current health snapshot warrants offering a direct one-click
 * manual `/compact` action in the card footer.
 *
 * Offered whenever the footer explicitly recommends `/compact` (pressure
 * approaching auto-compaction, high-pressure + cache-miss multiplier, or
 * stale-tool rot at >= 40% pressure) and the snapshot is not streaming-stale.
 */
export declare function shouldOfferManualCompact(snapshot: SessionContextHealthSnapshot | undefined): boolean;
/**
 * Addition #3: Standalone context burden & orthogonal health card placed
 * immediately below the live request pool.
 */
export declare const ContextHealthCard: import("react").NamedExoticComponent<{
    snapshot: SessionContextHealthSnapshot | undefined;
    hasRequests: boolean;
    isTreeScope: boolean;
    /** Incremented when the top health pill is clicked to expand axes & highlight the card. */
    expandSignal: number;
    /** Optional host callback to jump to a tool call inside the official Trajectory view and open its details drawer. */
    onInspectCall?: (callId: string, seq?: number) => void;
    /**
     * Optional callback to execute `/compact` on the active root session.
     * Omitted whenever the session is busy/running, is a subagent, or lacks a live command seam.
     */
    onCompactNow?: () => Promise<ManualCompactResult>;
    t: TranslateNS<"token-usage">;
}>;
//# sourceMappingURL=ContextHealthCard.d.ts.map