/**
 * Shared proactive light-reminder configuration validation, pure DeepSeek
 * peak/off-peak & holiday transition evaluators, spending-budget crossing
 * evaluators, and day-scoped localStorage dedupe/mute persistence.
 *
 * Zero Node I/O so both the host plugin (`src/index.ts`, `src/stats-route.ts`)
 * and the browser runtime (`src/client/*`) share one deterministic module.
 *
 * @module token-usage/alerts
 */
import { type ActivePeakSchedule, type AlertsConfig, type BudgetPeriodKind, type BudgetSnapshot, type DisplayCurrency, type PeakAlertLeadMinutes, type RequestPoint, type ResolvedAlertsConfig } from './wire.ts';
/** Grace window after entering off-peak (`[endMs, endMs + grace]`) so a brief
 * refresh or focus return right around switchover still delivers once. */
export declare const OFFPEAK_ENTRY_GRACE_MS: number;
/** Versioned `localStorage` key storing cycle dedupe keys & "mute today" categories. */
export declare const ALERTS_LEDGER_STORAGE_KEY = "dsh-token-usage:alerts-ledger:v1";
/** All supported proactive alert categories used for per-category "Mute today". */
export declare const PROACTIVE_ALERT_CATEGORIES: readonly ["peak", "budget", "context"];
/** Alert category identifier used for "Mute today" suppression. */
export type ProactiveAlertCategory = (typeof PROACTIVE_ALERT_CATEGORIES)[number];
/** Semantic severity controlling status dot color & progress accent. */
export type ProactiveAlertSeverity = 'warning' | 'success' | 'error';
/** Action affordance carried only when genuinely actionable. */
export type ProactiveAlertAction = 'open-budget-settings' | 'open-context-health';
/** Minimum consecutive main requests required to evaluate cache-collapse anomalies. */
export declare const CACHE_COLLAPSE_WINDOW = 3;
/** Minimum prompt token volume (`input + cacheRead + cacheWrite`) per turn to avoid noise on tiny contexts. */
export declare const CACHE_COLLAPSE_MIN_PROMPT_TOKENS = 16000;
/** Absolute hit-rate ceiling considered collapsed when no healthy baseline exists. */
export declare const CACHE_COLLAPSE_LOW_HIT_RATE = 0.15;
/** Minimum healthy prior baseline hit rate to flag a sudden drop ("avalanche"). */
export declare const CACHE_COLLAPSE_BASELINE_MIN_HIT_RATE = 0.5;
/** Post-drop window average ceiling for sudden-drop detection. */
export declare const CACHE_COLLAPSE_DROP_AVG_MAX = 0.25;
/** Minimum drop magnitude (`baseline - currentAvg`) for sudden-drop detection. */
export declare const CACHE_COLLAPSE_DROP_DELTA_MIN = 0.35;
/** Peak warning candidate triggered `<= leadMinutes` before entering `>1x` peak pricing. */
export interface PeakUpcomingAlertCandidate {
    kind: 'peak-upcoming';
    dedupeKey: string;
    cycleKey: string;
    category: 'peak';
    severity: 'warning';
    brandKey: string;
    brandLabel: string;
    /** Optional provider route key when driven by a provider-scoped override. */
    provider?: string;
    /** Effective UTC offset (hours) of the transition clock; omitted when UTC+8. */
    tzOffsetHours?: number;
    multiplier: number;
    leadMinutes: PeakAlertLeadMinutes;
    remainingMinutes: number;
    windowStartMinute: number;
    windowEndMinute: number;
    transitionAtMs: number;
}
/** Off-peak entry candidate triggered right when switching back into `1x` base pricing. */
export interface OffPeakStartAlertCandidate {
    kind: 'offpeak-start';
    dedupeKey: string;
    cycleKey: string;
    category: 'peak';
    severity: 'success';
    brandKey: string;
    brandLabel: string;
    /** Optional provider route key when driven by a provider-scoped override. */
    provider?: string;
    /** Effective UTC offset (hours) of the transition clock; omitted when UTC+8. */
    tzOffsetHours?: number;
    offPeakStartMinute: number;
    offPeakEndMinute: number | null;
    transitionAtMs: number;
}
/** Spending budget crossing candidate (`warn` or `exceeded` / `blocked`). */
export interface BudgetCrossedAlertCandidate {
    kind: 'budget-crossed';
    dedupeKey: string;
    cycleKey: string;
    category: 'budget';
    severity: 'warning' | 'error';
    level: 'warn' | 'exceeded';
    blocked: boolean;
    scope: 'global' | 'provider';
    provider?: string;
    providerDisplayName?: string;
    period: BudgetPeriodKind;
    currency: DisplayCurrency;
    spent: number;
    limit: number;
    ratio: number;
    pct: number;
    action: ProactiveAlertAction;
}
/** Context cache-collapse anomaly candidate triggered after consecutive low-hit turns. */
export interface CacheCollapseAlertCandidate {
    kind: 'cache-collapse';
    dedupeKey: string;
    cycleKey: string;
    category: 'context';
    severity: 'warning';
    sessionId: string;
    consecutiveTurns: number;
    avgHitRatePct: number;
    baselineHitRatePct: number | null;
    promptTokens: number;
    model: string;
    action: 'open-context-health';
}
/** Discriminated union of all proactive alert candidates. */
export type ProactiveAlertCandidate = PeakUpcomingAlertCandidate | OffPeakStartAlertCandidate | BudgetCrossedAlertCandidate | CacheCollapseAlertCandidate;
/** Minimal storage interface matching `window.localStorage`. */
export interface AlertStorageLike {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem?(key: string): void;
}
/**
 * Validate raw `alerts` plugin configuration strictly, throwing actionable
 * errors on unknown keys, wrong types, or unsupported `leadMinutes` options.
 * @param value - raw `alerts` field (after volatile unwrap).
 */
export declare function validateAlertsConfig(value: unknown): void;
/**
 * Resolve partial or missing `alerts` config into full concrete defaults.
 * Missing or malformed fields fall back cleanly to {@link DEFAULT_ALERTS_CONFIG}.
 */
export declare function resolveAlertsConfig(raw: unknown): ResolvedAlertsConfig;
/** Serialize a resolved config into a plain object ready for settings persistence. */
export declare function serializeAlertsConfig(resolved: ResolvedAlertsConfig): AlertsConfig;
/** Compare two raw `alerts` settings values after default resolution. */
export declare function alertsConfigEquals(left: unknown, right: unknown): boolean;
/** Format a local minute of day (`0..1440`) as `HH:MM`. */
export declare function formatAlertClockMinute(minute: number): string;
/** Derive unified brand identity from a canonical model name so sibling models
 * (e.g. `deepseek-chat` and `deepseek-reasoner`) share one alert per transition. */
export declare function peakBrandOfModel(model: string): {
    brandKey: string;
    brandLabel: string;
};
/**
 * Evaluate DeepSeek (or any slotted model's) peak/off-peak transitions at `nowMs`:
 * - Fires `peak-upcoming` when currently off-peak on an active schedule day and
 *   within `(0, leadMinutes]` before a `>1x` peak span opens.
 * - Fires `offpeak-start` when `notifyOffPeak` is true and `nowMs` is within
 *   `[endMs, endMs + OFFPEAK_ENTRY_GRACE_MS]` after a peak span ended on an
 *   active schedule day.
 * - Remains completely silent on weekends and statutory holidays where no slot
 *   applies on the UTC+8 calendar day (`offDays` > `workDays` > `daysOfWeek`).
 */
export declare function evaluatePeakAlerts(schedules: readonly ActivePeakSchedule[], nowMs: number, config: ResolvedAlertsConfig, tzOffsetHours?: number): Array<PeakUpcomingAlertCandidate | OffPeakStartAlertCandidate>;
/**
 * Compute the earliest future epoch timestamp (`> nowMs`) at which a peak
 * warning or off-peak transition notification should wake up and evaluate.
 * Returns `null` when alerts or peak notifications are disabled or no schedule
 * is active (preserving zero-idle-timer operation for flat-rate users).
 */
export declare function nextPeakAlertWakeMs(schedules: readonly ActivePeakSchedule[], nowMs: number, config: ResolvedAlertsConfig, dedupedKeys?: ReadonlySet<string>, tzOffsetHours?: number): number | null;
/**
 * Evaluate global and per-provider spending budget crossings (`warn` and
 * `exceeded` / `blocked`). Jumps directly from `ok` to `exceeded` emit only
 * the `exceeded` alert without back-firing `warn`.
 */
export declare function evaluateBudgetAlerts(budget: BudgetSnapshot | undefined, config: ResolvedAlertsConfig): BudgetCrossedAlertCandidate[];
/**
 * Evaluate whether a session's recent main-conversation requests exhibit a
 * prefix-cache collapse / sustained low hit-rate anomaly.
 *
 * Strictly filters out expected cache invalidations to avoid false positives:
 * - ignores auxiliary calls (`isAux === true`) and failed attempts;
 * - skips tiny contexts (`promptTokens < 16k`);
 * - requires uniform model across the trailing window (ignores model switches);
 * - requires no compaction or first-time image compression in the trailing window;
 * - requires at least one earlier same-model main turn (ignores cold session starts).
 *
 * Dedupes by the start timestamp of the current anomalous run so a continuous
 * outage alerts only once until hit rate recovers or context is reset.
 */
export declare function evaluateCacheCollapseAlert(points: readonly RequestPoint[], options: {
    sessionId: string;
    nowMs: number;
    config: ResolvedAlertsConfig;
}): CacheCollapseAlertCandidate | undefined;
/** Return the calendar day key governing "Mute today" for one alert category:
 * `peak` aligns with the peak evaluator's UTC+8 calendar day, while `budget`
 * and `context` follow the user's local calendar day. */
export declare function muteDayKeyFor(category: ProactiveAlertCategory, nowMs: number, tzOffsetHours?: number): string;
/**
 * Local-storage backed + in-memory idempotency ledger storing cycle dedupe
 * entries and per-category "Mute today" flags with automatic cross-day cleanup.
 */
export declare class AlertsLedgerStore {
    private ledger;
    private readonly storage;
    constructor(storage?: AlertStorageLike);
    private readFromStorage;
    /** Merge latest persisted keys from shared `localStorage` so sibling tabs stay coordinated. */
    syncFromStorage(): void;
    /** Re-sync ledger from shared `localStorage` after a `storage` event or
     * explicit unmute action: merges `deduped` monotonically while replacing
     * `muted` verbatim so cross-tab unmute/clear operations propagate. */
    reloadFromStorage(cleared?: boolean): void;
    private writeToStorage;
    /**
     * Drop expired `muted` categories (`mutedDay !== today`) and expired cycle
     * dedupe keys (keeping active/upcoming daily/slot-day and monthly cycle keys).
     * Returns true if any expired entry was removed.
     */
    prune(nowMs: number, tzOffsetHours?: number): boolean;
    hasDeduped(dedupeKey: string, nowMs: number): boolean;
    markDeduped(dedupeKey: string, cycleKey: string, nowMs: number): void;
    dedupedKeySet(nowMs: number): Set<string>;
    isMutedToday(category: ProactiveAlertCategory, nowMs: number, tzOffsetHours?: number): boolean;
    muteToday(category: ProactiveAlertCategory, nowMs: number, tzOffsetHours?: number): void;
    /** Return all categories actively muted for their respective calendar day (`UTC+8` for `peak`, local for `budget`/`context`). */
    listMutedToday(nowMs?: number, tzOffsetHours?: number): ProactiveAlertCategory[];
    /** Remove "Mute today" suppression for one alert category and persist immediately. */
    unmuteToday(category: ProactiveAlertCategory, nowMs?: number, tzOffsetHours?: number): void;
    /** Clear all active "Mute today" flags and persist immediately. */
    clearMutedToday(nowMs?: number, tzOffsetHours?: number): void;
    clear(): void;
}
//# sourceMappingURL=alerts.d.ts.map