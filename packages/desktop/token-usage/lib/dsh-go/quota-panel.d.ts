/**
 * Pure View v2 builder, structure signature, and data binder for the
 * "Provider Quotas" tab inside `usage-panel`.
 *
 * Uses native View v2 rings (`progress` with `shape: 'ring'`), badges,
 * compact key-value details for balances/resets, and `emptyState` with its
 * single built-in refresh button so the panel stays clean and well within the
 * 120-node / 8-depth / 32 KiB budget.
 *
 * @module token-usage/dsh-go/quota-panel
 */
import type { QuotaOverviewPayload, QuotaWindow } from '../wire.ts';
import type { DshGoCaps, DshGoKeyValueItem, DshGoTone, DshGoViewNode } from './types.ts';
/** Hard caps keeping combined tabs well within the 120-node panel budget. */
export declare const MAX_QUOTA_PROVIDERS = 6;
export declare const MAX_WINDOWS_PER_PROVIDER = 6;
export interface QuotaRingBindingData {
    label: string;
    remainingPct: number;
    caption: string;
    tone: 'good' | 'warn' | 'bad' | 'info';
}
export interface QuotaProviderBindingData {
    name: string;
    plan?: string;
    error?: string;
    rings?: QuotaRingBindingData[];
    details?: DshGoKeyValueItem[];
}
export interface QuotaPanelData {
    updatedAt: string;
    providers: QuotaProviderBindingData[];
}
/** Resolve integer remaining percentage (0..100) for a quota window, if any. */
export declare function remainingPercentOfWindow(window: QuotaWindow): number | undefined;
/** Semantic tone for a remaining percentage (`<= 10%` bad, `<= 25%` warn). */
export declare function quotaToneOfRemaining(remainingPct: number | undefined): DshGoTone | undefined;
/** Whether the client explicitly advertises support for View v2 `emptyState`. */
export declare function supportsEmptyState(caps?: DshGoCaps): boolean;
/**
 * Compute a deterministic structural signature of the quota view subtree.
 * When this signature changes between snapshots, the host triggers
 * `ctx.dshGo.refresh('usage-panel')` so the client re-fetches the matching
 * view structure before applying new bound data.
 */
export declare function quotaViewSignature(overview: QuotaOverviewPayload | undefined, caps?: DshGoCaps): string;
/** Build the children for the "Provider Quotas" tab, bound under `data.quota.*`. */
export declare function buildQuotaTabChildren(overview: QuotaOverviewPayload | undefined, caps?: DshGoCaps): DshGoViewNode[];
/** Standalone wrapper kept for unit testing and backwards-compatible inspection. */
export declare function buildQuotaPanelView(overview: QuotaOverviewPayload | undefined, caps?: DshGoCaps): DshGoViewNode;
/** Build the bound data payload matching {@link buildQuotaTabChildren} under `data.quota.*`. */
export declare function buildQuotaPanelData(overview: QuotaOverviewPayload | undefined, locale?: string, nowMs?: number): QuotaPanelData;
//# sourceMappingURL=quota-panel.d.ts.map