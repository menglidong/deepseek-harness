/**
 * Client-side proactive light-reminder controller:
 * - Coordinates cycle idempotency & "Mute today" persistence in `localStorage`.
 * - Reuses `/token-usage/stats` payloads already fetched by CostPill / UsageView
 *   and fetches lightweight `fields=alerts` snapshots only on startup, session /
 *   model switches, live config edits, or session churn when needed.
 * - Schedules at most one local wall-clock timeout only when peak-priced models
 *   are active (zero idle timers for flat-rate users).
 * - Routes alerts exclusively between foreground in-app Toast (`max 2`, `5.5s`
 *   auto-dismiss, pause on hover) and background Web `Notification` API
 *   (`document.hidden === true` & opt-in enabled), degrading gracefully if
 *   unavailable or denied.
 *
 * @module token-usage/client/proactive-alerts-controller
 */
import { AlertsLedgerStore, type ProactiveAlertCandidate, type ProactiveAlertCategory } from '../alerts.ts';
import { type AlertsStatsPayload, type ResolvedAlertsConfig, type StatsPayload } from '../wire.ts';
import type { FormattedProactiveAlert } from './proactive-alert-copy.ts';
/** Custom window event fired by `ProactiveAlertsDialog` to preview a test alert without mutating the ledger. */
export declare const ALERTS_TEST_TRIGGER_EVENT = "token-usage:alerts-test-trigger";
/** Custom window event fired when "Mute today" entries are updated inside the current tab. */
export declare const ALERTS_MUTE_CHANGED_EVENT = "token-usage:alerts-mute-changed";
/** Outcome filled synchronously onto {@link ALERTS_TEST_TRIGGER_EVENT}'s `detail`. */
export interface AlertsTestTriggerResult {
    inAppSent: boolean;
    osSent: boolean;
}
/** Detail payload carried by {@link ALERTS_TEST_TRIGGER_EVENT}. */
export interface AlertsTestTriggerDetail {
    osNotification?: boolean;
    result?: AlertsTestTriggerResult;
}
/** Default Toast visibility duration before auto-dismiss (ms). */
export declare const PROACTIVE_TOAST_DURATION_MS = 5500;
/** Maximum simultaneously displayed in-app proactive alert toasts. */
export declare const MAX_VISIBLE_PROACTIVE_TOASTS = 2;
/** Minimal Web `Notification` constructor contract for safe testing & degradation. */
export interface NotificationConstructorLike {
    readonly permission?: NotificationPermission;
    new (title: string, options?: NotificationOptions): {
        onclick?: ((this: Notification, ev: Event) => unknown) | null;
        close?: () => void;
    };
}
/** One active in-app Toast item displayed in the bottom-right portal stack. */
export interface ActiveProactiveToast {
    readonly uid: number;
    readonly alert: ProactiveAlertCandidate;
    readonly durationMs: number;
    readonly paused: boolean;
    readonly isTest?: true;
    readonly customCopy?: FormattedProactiveAlert;
}
export interface ProactiveAlertsControllerOptions {
    getConfig: () => ResolvedAlertsConfig;
    subscribeConfig?: ((listener: () => void) => () => void) | undefined;
    getActiveSessionId?: (() => string | undefined) | undefined;
    getModelSelection?: ((sessionId: string) => {
        provider?: string | undefined;
        model?: string | undefined;
    } | undefined) | undefined;
    subscribeSessionChanges?: ((listener: () => void) => () => void) | undefined;
    subscribeModelSelection?: ((sessionId: string, listener: () => void) => () => void) | undefined;
    onOpenBudgetSettings?: (() => void) | undefined;
    onOpenContextHealth?: ((sessionId: string) => void) | undefined;
    formatAlert: (alert: ProactiveAlertCandidate) => FormattedProactiveAlert;
    formatTestAlert?: (() => FormattedProactiveAlert) | undefined;
    now?: (() => number) | undefined;
    ledger?: AlertsLedgerStore | undefined;
    fetchAlerts?: ((options: {
        root?: string;
        model?: string;
        provider?: string;
        signal: AbortSignal;
    }) => Promise<AlertsStatsPayload>) | undefined;
    getNotificationConstructor?: (() => NotificationConstructorLike | undefined) | undefined;
    isDocumentHidden?: (() => boolean) | undefined;
}
/**
 * Stateful coordinator managing foreground Toast stack, background OS
 * notification dispatch, peak clock scheduling, and clean Cordis teardown.
 */
export declare class ProactiveAlertsController {
    private readonly options;
    private readonly ledger;
    private readonly now;
    private readonly fetchAlerts;
    private readonly getNotificationConstructor;
    private readonly isDocumentHidden;
    private readonly toastListeners;
    private readonly activeToasts;
    private toastsSnapshot;
    private nextUid;
    private latestBudget;
    private latestSchedules;
    private latestContextAnomaly;
    private readonly knownProviderNames;
    private readonly lastChipRequestsBySession;
    private lastStatsSettledAt;
    private wakeTimer;
    private churnTimer;
    private inflightAbort;
    private started;
    private disposed;
    private stopDisposers;
    private modelUnsub;
    private watchedModelSessionId;
    private lastSelectionKey;
    private pendingSelectionRefresh;
    private readonly ingestedFromSubscription;
    constructor(options: ProactiveAlertsControllerOptions);
    /** Current immutable snapshot of active visible Toast items (for `useSyncExternalStore`). */
    getToastsSnapshot: () => readonly ActiveProactiveToast[];
    /** Subscribe to visible Toast stack updates. */
    subscribeToasts: (listener: () => void) => (() => void);
    /** Begin background monitoring, listeners, and initial state fetch (idempotent). */
    start(): void;
    /** Rebind the active session's model directory listener when host `modelDirectories` attaches lazily. */
    onModelDirectoryReady(): void;
    /** Pause monitoring and release DOM/network timers cleanly. */
    stop(): void;
    /** Permanently dispose controller, active timers, and visible toasts. */
    dispose(): void;
    /** Manually feed a snapshot (used directly by tests and live stats hooks). */
    ingestStatsPayload(payload: StatsPayload, options?: {
        requestedRoot?: string;
    }): void;
    /** Fetch the latest `fields=alerts` state from the host and evaluate immediately. */
    refreshFromServer(): Promise<void>;
    /** Evaluate cached peak schedules and budget state at `this.now()`. */
    evaluateNow(): void;
    /** Dismiss one visible Toast by uid. */
    dismissToast(uid: number): void;
    /** Pause the auto-dismiss countdown while pointer/focus rests on a Toast. */
    pauseToast(uid: number): void;
    /** Resume the auto-dismiss countdown when pointer/focus leaves a Toast. */
    resumeToast(uid: number): void;
    /** Mute one alert category for its calendar day (`UTC+8` for `peak`, local for others) and dismiss matching active toasts. */
    muteToday(category: ProactiveAlertCategory, uid?: number): void;
    /** Emit a preview Toast (and optional OS Notification) without touching the dedupe/mute ledger. */
    sendTestAlert(osNotificationOverride?: boolean): AlertsTestTriggerResult;
    /** Execute the lightweight action link on a Toast and dismiss it. */
    triggerToastAction(uid: number): void;
    private handleConfigChanged;
    private handleSessionOrSelectionEvent;
    private bindActiveSessionModelWatch;
    private currentSelectionKey;
    private upsertSchedule;
    private dispatchCandidate;
    private dispatchOsNotification;
    private tryEnqueueToast;
    private clearToastsWhere;
    private clearAllToasts;
    private publishToasts;
    private scheduleNextWake;
    private clearWakeTimer;
    private clearChurnTimer;
    private abortInflight;
}
//# sourceMappingURL=proactive-alerts-controller.d.ts.map