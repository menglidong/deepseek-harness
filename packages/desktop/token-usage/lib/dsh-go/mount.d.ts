/**
 * Host lifecycle coordinator mounting `@laoyuehanni/dsh-token-usage` onto
 * `ctx.dshGo`:
 * - `composer.actions` (`open-usage`, static manifest capsule): compact
 *   "用量 / Usage" pill above the composer that opens `usage-panel` directly.
 * - `overview.cards` (`session-overview`): compact conversation summary inside
 *   Session Details → Overview.
 * - `panels` (`usage-panel`, placed in `session.tab` and `features`): focused
 *   session detail sheet when `sessionId` is present; full global Usage +
 *   Provider Quotas tabs when opened from "All features".
 *
 * Zero-overhead when no `dshGo` bridge exists and compatible with older
 * bridges lacking NA v1.5 `overviewCard`.
 *
 * @module token-usage/dsh-go/mount
 */
import type { ContextHealthSnapshotRequest } from '../context-health/contract.ts';
import type { LoggerLike } from '../log.ts';
import type { UsageRecord } from '../usage-record.ts';
import { type DisplayCurrency, type PeakRuleOverride, type QuotaOverviewPayload, type SessionContextHealthSnapshot } from '../wire.ts';
import { type LiveSessionMetrics } from './dock-overview.ts';
import type { DshGoBridge } from './types.ts';
export declare const USAGE_PANEL_ID = "usage-panel";
export declare const SESSION_OVERVIEW_ID = "session-overview";
export interface DshGoMountDeps {
    /** True only when loaded inside the offline `check.mjs --load` sandbox without Cordis sessions. */
    isOfflineCheck?: boolean;
    dir: () => string;
    currency: () => DisplayCurrency;
    excludedCostProviders: () => ReadonlySet<string>;
    providerCostMultipliers: () => ReadonlyMap<string, number>;
    peakRules: () => readonly PeakRuleOverride[];
    ensurePricingReady?: (dir: string) => Promise<void>;
    contextHealthEnabled?: () => boolean;
    readContextHealth?: (input: ContextHealthSnapshotRequest) => Promise<SessionContextHealthSnapshot | undefined>;
    getSessionLiveRecords?: (sessionId: string) => Promise<readonly UsageRecord[]>;
    readLiveSession?: (sessionId: string) => LiveSessionMetrics | undefined;
    readQuotaOverview: (options?: {
        forceRefresh?: boolean;
        signal?: AbortSignal;
    }) => Promise<QuotaOverviewPayload>;
    onUsageRecorded: (listener: (sessionId?: string) => void) => () => void;
    onInvalidated: (listener: () => void) => () => void;
    logger?: LoggerLike;
    now?: () => number;
    debounceMs?: number;
}
/**
 * Mount `dsh-go` native surfaces (`usage-panel` + `session-overview`) onto
 * `bridge` and return a disposer cleaning up every registration and timer.
 */
export declare function mountDshGo(bridge: DshGoBridge, deps: DshGoMountDeps): () => void;
//# sourceMappingURL=mount.d.ts.map