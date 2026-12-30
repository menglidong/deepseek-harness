/**
 * Automatic redemption scheduler for expiring Zhipu GLM Coding Plan reset cards.
 *
 * This is the only component in `dsh-token-usage` that mutates upstream vendor
 * account state, so every guard is enforced here:
 * - Disabled by default (`enabled: false`) until explicitly opted in by the user.
 * - Cross-process exclusive lock (`glm-auto-redeem.lock`, 3-minute stale takeover
 *   with atomic rename + token-checked release) paired with a `0o600` atomic
 *   persistent journal (`glm-auto-redeem.json`) in the plugin data directory.
 * - Mandatory fresh inventory re-read before every redemption (confirming the
 *   target `recordId` is still available) and post-redeem verification read.
 * - Monotonic clock (`performance.now()`) for refresh/retry/cache intervals;
 *   wall clock (`Date.now()`) exclusively for upstream expiry comparison and
 *   human-readable journal timestamps.
 * - Exponential backoff (`1m, 2m, 4m, 8m`) capped at 5 attempts per card
 *   (shared across instances via the journal).
 *
 * @module token-usage/quota/glm-auto-redeem
 */
import { type GlmAutoRedeemConfig, type GlmAutoRedeemStatusView, type GlmResetCardKind, type QuotaResetCardsSummary, type QuotaSnapshot } from '../wire.ts';
import { type ExpiringGlmResetCard } from './adapters/zhipu-reset-cards.ts';
/** Heartbeat cadence (ms). A quiet tick issues zero network requests. */
export declare const GLM_AUTO_REDEEM_HEARTBEAT_MS = 30000;
/** First inventory check delay after startup so an immediate UI poll can be adopted. */
export declare const GLM_AUTO_REDEEM_INITIAL_DELAY_MS = 30000;
/** Periodic inventory refresh interval when no card is due (1 hour, monotonic). */
export declare const GLM_AUTO_REDEEM_REFRESH_MS: number;
/** First retry delay after a failed attempt; doubles on each retry (1m, 2m, 4m, 8m). */
export declare const GLM_AUTO_REDEEM_RETRY_MIN_MS = 60000;
/** Maximum attempts per card before giving up (shared via journal). */
export declare const GLM_AUTO_REDEEM_MAX_ATTEMPTS = 5;
/** Window during which recent uses / last failure stay visible in the UI (24h). */
export declare const GLM_AUTO_REDEEM_RECENT_MS: number;
/** Persistent journal filename under the plugin data directory. */
export declare const GLM_AUTO_REDEEM_JOURNAL_FILE = "glm-auto-redeem.json";
/** Cross-process lock filename adjacent to the journal. */
export declare const GLM_AUTO_REDEEM_LOCK_FILE = "glm-auto-redeem.lock";
/** Lock age threshold (3 minutes) past which an abandoned lock is taken over. */
export declare const GLM_AUTO_REDEEM_LOCK_STALE_MS: number;
/** One successful auto-redeem entry stored in the persistent journal. */
export interface GlmAutoRedeemUseEntry {
    at: number;
    kind: GlmResetCardKind;
    recordId: number;
    expireTime: string;
    provider?: string;
}
/** Last failed auto-redeem attempt stored in the persistent journal. */
export interface GlmAutoRedeemErrorEntry {
    at: number;
    recordId: number;
    kind: GlmResetCardKind;
    expireTime: string;
    message: string;
    attempts: number;
    provider?: string;
}
/** Cross-process lock handle. */
export interface GlmAutoRedeemLock {
    readonly file: string | null;
    /** Acquire the lock; returns a release callback or `null` if held by another live process. */
    acquire(): (() => void) | null;
}
/** Persistent journal handle. */
export interface GlmAutoRedeemJournal {
    readonly file: string | null;
    uses(): readonly GlmAutoRedeemUseEntry[];
    lastError(): GlmAutoRedeemErrorEntry | null;
    /** Persisted per-card failure counts keyed by `String(recordId)` across restarts. */
    failedAttempts?(): Readonly<Record<string, number>>;
    /** Re-read disk when modified by another instance (single `statSync` when unchanged). */
    refresh(): void;
    recordUse(entry: GlmAutoRedeemUseEntry): void;
    recordError(entry: GlmAutoRedeemErrorEntry): void;
}
/** One fresh GLM inventory + credential snapshot supplied by the host to the scheduler. */
export interface GlmInventoryTarget {
    provider: string;
    baseUrl: string;
    apiKey: string;
    resetCards: QuotaResetCardsSummary | undefined;
}
/** Result of one scheduler heartbeat evaluation. */
export type GlmAutoRedeemHeartbeatResult = null | {
    outcome: 'disabled';
} | {
    outcome: 'busy';
} | {
    outcome: 'unreadable';
} | {
    outcome: 'idle';
} | {
    outcome: 'skipped';
} | {
    outcome: 'used';
    card: ExpiringGlmResetCard;
    verified?: boolean;
} | {
    outcome: 'failed';
    message: string;
};
/** Options for {@link createGlmAutoRedeemScheduler}. */
export interface GlmAutoRedeemSchedulerOptions {
    /** Read current normalized auto-redeem config (`{ enabled, before }`). */
    getConfig: () => GlmAutoRedeemConfig | null;
    /** Force a fresh upstream GLM inventory + credential read (never cached). */
    readFreshInventory: () => Promise<GlmInventoryTarget | null>;
    /** Optional multi-account GLM inventory reader; when supplied, every distinct account is evaluated. */
    readFreshInventories?: () => Promise<readonly GlmInventoryTarget[]>;
    /** Peek the latest cached GLM snapshot produced by UI polling (zero network). */
    peekResetCards?: () => QuotaResetCardsSummary | undefined;
    /** Called after a successful redemption so cached quota snapshots refresh. */
    onRedeemed?: () => void;
    /** Persistent journal (defaults to in-memory journal when omitted). */
    journal?: GlmAutoRedeemJournal;
    /** Cross-process lock path, `null` to disable, or omitted to derive from `journal.file`. */
    lockFile?: string | null;
    /** Optional logger for diagnostic info/warn messages. */
    logger?: {
        info?: (message: string) => void;
        warn?: (message: string) => void;
    } | null;
    /** Transport override for tests (defaults to `globalThis.fetch`). */
    fetchFn?: typeof fetch;
    /** Wall-clock seam for expiry comparison and timestamps (defaults to `Date.now`). */
    now?: () => number;
    /** Monotonic-clock seam for refresh/retry intervals (defaults to `performance.now`). */
    mono?: () => number;
}
/** Public scheduler handle returned by {@link createGlmAutoRedeemScheduler}. */
export interface GlmAutoRedeemScheduler {
    heartbeat(): Promise<GlmAutoRedeemHeartbeatResult>;
    view(resetCards: QuotaResetCardsSummary | undefined, provider?: string): GlmAutoRedeemStatusView;
    decorateSnapshot(snapshot: QuotaSnapshot): QuotaSnapshot;
    invalidateConfig(): void;
    start(): void;
    stop(): void;
}
/**
 * Create a cross-process lock file using `O_EXCL` (`wx`) with stale-lock
 * takeover after {@link GLM_AUTO_REDEEM_LOCK_STALE_MS} (3 minutes) or when the
 * holder PID is no longer alive.
 */
export declare function createGlmAutoRedeemLock(file: string | null | undefined, warn?: ((message: string) => void) | null, options?: {
    now?: () => number;
    isPidAlive?: (pid: number) => boolean;
}): GlmAutoRedeemLock;
/**
 * Create a persistent journal (`0o600`, atomic temp-file + fsync + rename)
 * tracking recent auto-redeem successes and the last failure across restarts
 * and concurrent instances. Pass `null` for an in-memory journal (tests).
 */
export declare function createGlmAutoRedeemJournal(file: string | null | undefined, warn?: ((message: string) => void) | null): GlmAutoRedeemJournal;
/**
 * Create the GLM reset-card auto-redeem scheduler.
 */
export declare function createGlmAutoRedeemScheduler(options: GlmAutoRedeemSchedulerOptions): GlmAutoRedeemScheduler;
//# sourceMappingURL=glm-auto-redeem.d.ts.map