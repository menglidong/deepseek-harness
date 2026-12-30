/**
 * Per-session docking controller and lifted view-control state for UsageView
 * (browser half): coordinates mutual exclusion between the main conversation
 * "Usage" tab (`inline`) and the right sidebar tab (`rail`), caches the host
 * `openView` callback per session, commits transitions directly so host layout
 * and right-sidebar slide transitions stay authoritative, and adapts between
 * `betterSidebar` and native `ui-sidebar-right` without introducing a runtime
 * dependency on `@deepseek-ai/dsh-client-ui-sidebar-right`.
 *
 * @module token-usage/client/usage-dock
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type { SessionId } from '@deepseek-ai/dsh-client-connection/client';
import type { ConversationFocus } from '@deepseek-ai/dsh-client-ui-conversation/client';
import type { ComponentType, ReactNode } from 'react';
import type { BucketKey, TrendChartMetric, TrendChartMode } from './TrendChart.tsx';
/** Stable id/kind shared across native rightbar and better-sidebar adapters. */
export declare const USAGE_RAIL_TAB_ID = "dsh-token-usage:usage";
export declare const USAGE_RAIL_TAB_KIND = "dsh-token-usage:usage";
/** The view's scope switch: the session alone, or its whole subagent subtree. */
export type UsageScope = 'session' | 'tree';
/** Per-session docking state: main tab (`inline`), right sidebar (`rail`), or neither (`closed`). */
export type DockState = 'inline' | 'rail' | 'closed';
/** Active right-sidebar host adapter kind. */
export type DockHostKind = 'none' | 'better-sidebar' | 'native';
/** Direction of a recent user-triggered dock transition (consumed once for lightweight entry motion). */
export type DockTransitionDirection = 'to-rail' | 'to-inline';
/** Lifted UsageView control state preserved across inline <-> rail transitions. */
export interface UsageViewControlState {
    readonly scope: UsageScope;
    readonly chartMode: TrendChartMode;
    readonly chartMetric: TrendChartMetric;
    readonly chartAxis: 'time' | 'sequence';
    readonly includeAux: boolean;
    readonly hiddenBuckets: ReadonlySet<BucketKey>;
    readonly selectedModel: string | null;
    readonly focusId: SessionId;
}
/** Store seam consumed by UsageView to lift and restore control state per session. */
export interface UsageViewStateStore {
    getViewState(sessionId: SessionId): UsageViewControlState;
    setViewState(sessionId: SessionId, updater: Partial<UsageViewControlState> | ((prev: UsageViewControlState) => UsageViewControlState)): void;
    subscribe(listener: () => void): () => void;
    /** Consume a recent dock transition direction once for lightweight entry motion. */
    consumeDockTransition?(sessionId: SessionId, target: 'inline' | 'rail'): DockTransitionDirection | null;
}
/** Observable boolean source used to expose live right-sidebar availability. */
export interface ObservableBooleanSource {
    getSnapshot(): boolean;
    subscribe(listener: () => void): () => void;
}
/** Fallback notice emitted when `expandToInline` cannot switch the main tab automatically. */
export interface DockFallbackNotice {
    readonly seq: number;
    readonly sessionId: SessionId;
    readonly message: string;
}
/** Observable fallback-notice source consumed by the overlay toast and tests. */
export interface ObservableFallbackNoticeSource {
    getSnapshot(): DockFallbackNotice | null;
    subscribe(listener: () => void): () => void;
}
/** Minimal native `sidebar.right.pane.tab(.title)` `useTabInfo()` snapshot. */
export interface SidebarRightTabInfoLike {
    readonly sidebar?: {
        readonly expanded?: boolean;
        readonly fullscreen?: boolean;
    };
    readonly panel?: {
        readonly id?: string;
        readonly isFloating?: boolean;
    };
    readonly tab: {
        readonly id: string;
        readonly kind?: string;
        readonly title: string;
        readonly visible?: boolean;
        readonly actions?: {
            readonly close?: () => void;
        };
    };
}
export type UseSidebarRightTabInfoLike = () => SidebarRightTabInfoLike;
/** Minimal native `ctx.sidebarRightTabs` face (pure interface, zero runtime import). */
export interface SidebarRightTabsLike {
    register(definition: {
        readonly id: string;
        readonly kind: string;
        readonly title: (address: string) => string;
        readonly keepMounted?: boolean;
        readonly guide?: readonly {
            readonly id: string;
            readonly order: number;
            readonly title: () => string;
            readonly description?: () => string;
            readonly icon?: ComponentType<{
                readonly size?: number;
            }>;
        }[];
    }): () => void;
}
/** Minimal native open-tab entry published by `ctx.sidebarRight.openTabs`. */
export interface SidebarRightOpenTabLike {
    readonly sessionId: SessionId;
    readonly tabId: string;
    readonly kind: string;
    readonly contentId?: string;
}
/** Minimal native tab record delivered to `registerCloseHandler`. */
export interface SidebarRightTabRecordLike {
    readonly id: string;
    readonly kind: string;
    readonly contentId?: string;
}
/** Minimal native `ctx.sidebarRight` face (pure interface, zero runtime import). */
export interface SidebarRightLike {
    openTab(kind: string, options?: Record<string, unknown>): void;
    openTabIn?(sessionId: SessionId, kind: string, options?: Record<string, unknown>): void;
    close(tabId: string): void;
    closeIn?(sessionId: SessionId, tabId: string): void;
    tabsIn?(sessionId: SessionId): readonly SidebarRightTabRecordLike[];
    readonly openTabs?: {
        getSnapshot(): readonly SidebarRightOpenTabLike[];
        subscribe(listener: () => void): () => void;
    };
    readonly mounted?: {
        getSnapshot(): SessionId | undefined;
    };
    registerCloseHandler?(kind: string, handler: (sessionId: SessionId, tab?: SidebarRightTabRecordLike) => void): () => void;
}
/** Minimal `ctx.betterSidebar` face (third-party plugin, optional). */
export interface BetterSidebarTabSpecLike {
    readonly id: string;
    readonly title: string | (() => string);
    readonly description?: string | (() => string);
    readonly icon?: ReactNode | ((size: number) => ReactNode);
    readonly single?: boolean;
    readonly component: ComponentType<Record<string, unknown>>;
    readonly dedupeKey?: (tab?: unknown) => string | undefined;
    readonly onClose?: (tabOrSession?: unknown, scope?: {
        readonly sessionId?: SessionId;
    }) => void;
}
export interface BetterSidebarLike {
    registerTab(spec: BetterSidebarTabSpecLike): (() => void) | void;
    openTab(seed: {
        readonly type: string;
        readonly sessionId?: SessionId;
    }, scope?: {
        readonly sessionId: SessionId;
    }): void;
    closeTab(tabId: string, scope?: {
        readonly sessionId: SessionId;
    }): void;
}
/** Slot registration adapters provided by `src/client/index.ts`. */
export interface UsageDockHostAdapters {
    /** Register `sidebar.right.pane.tab` & `sidebar.right.pane.tab.title` and return a unified disposer. */
    registerNativeSlots(): () => void;
    /** Component passed to `betterSidebar.registerTab`. */
    betterSidebarComponent: ComponentType<Record<string, unknown>>;
}
export interface UsageDockControllerOptions {
    readonly getLayout?: () => {
        selectPanel?: (id: null) => void;
    } | undefined;
    readonly getTabTitle?: () => string;
    readonly getTabDescription?: () => string;
    readonly getTabIcon?: (size: number) => ReactNode;
    readonly nativeGuideIcon?: ComponentType<{
        readonly size?: number;
    }>;
    readonly getExpandFallbackMessage?: () => string;
}
/** Type guard for `betterSidebar` service availability. */
export declare function isBetterSidebarLike(candidate: unknown): candidate is BetterSidebarLike;
/** Type guard for native `sidebarRightTabs` service availability. */
export declare function isSidebarRightTabsLike(candidate: unknown): candidate is SidebarRightTabsLike;
/** Type guard for native `sidebarRight` service availability. */
export declare function isSidebarRightLike(candidate: unknown): candidate is SidebarRightLike;
/**
 * Commit a dock transition directly so the host's native right-sidebar slide
 * and grid-track transitions drive motion without competing View Transition
 * snapshots or `flushSync` main-thread stalls.
 */
export declare function runDockTransition(commit: () => void): void;
/**
 * Per-session docking controller managing state isolation (`inline` | `rail` | `closed`),
 * lifted view-control state, cached `openView` callbacks, and mutually exclusive
 * dual-host adapters (`betterSidebar` preferred over native `sidebarRight`).
 */
export declare class UsageDockController implements UsageViewStateStore {
    private readonly options;
    private readonly dockStates;
    private readonly viewStates;
    private readonly openViewCallbacks;
    private readonly nativeTabIds;
    private readonly betterSidebarTabIds;
    private readonly expandingSessions;
    private readonly recentTransitions;
    private readonly listeners;
    private readonly availableListeners;
    private readonly fallbackListeners;
    private activeHostKind;
    private betterSidebar;
    private betterSidebarDispose;
    private lastBetterSidebarSessionId;
    private nativeTabs;
    private nativeSidebar;
    private nativeDisposers;
    private nativeOpenSessions;
    private adapters;
    private connectDisposers;
    private noticeSeq;
    private fallbackNotice;
    private disposed;
    readonly availableSource: ObservableBooleanSource;
    readonly fallbackNoticeSource: ObservableFallbackNoticeSource;
    constructor(options?: UsageDockControllerOptions);
    /** Whether any right-sidebar host (`betterSidebar` or native `sidebarRight`) is currently active. */
    isDockAvailable(): boolean;
    /** Active right-sidebar host adapter kind. */
    getActiveHostKind(): DockHostKind;
    /** Current dock state for `sessionId` (defaults to `'inline'`). */
    getDockState(sessionId: SessionId): DockState;
    /** Lifted view-control state for `sessionId` (reference-stable across identical reads). */
    getViewState(sessionId: SessionId): UsageViewControlState;
    /** Update lifted view-control state for `sessionId` and notify subscribers on real changes. */
    setViewState(sessionId: SessionId, updater: Partial<UsageViewControlState> | ((prev: UsageViewControlState) => UsageViewControlState)): void;
    /** Subscribe to dock-state and view-state updates. */
    subscribe(listener: () => void): () => void;
    /** Current fallback notice (or `null` when none is active). */
    getExpandFallbackNotice(): DockFallbackNotice | null;
    /** Dismiss the active fallback notice (optionally scoped to one session). */
    dismissExpandFallbackNotice(sessionId?: SessionId): void;
    /** Last session id explicitly docked or opened via betterSidebar (fallback when props omit sessionId). */
    getLastDockedSessionId(): SessionId | undefined;
    /**
     * Consume a recent user-triggered dock transition direction once when the target
     * surface (`inline` or `rail`) mounts, so entry motion only plays on explicit
     * dock <-> expand switches and never on routine tab/session switches.
     */
    consumeDockTransition(sessionId: SessionId, target: 'inline' | 'rail'): DockTransitionDirection | null;
    /**
     * Called when the right-sidebar `UsageRailView` mounts for `sessionId`
     * (including external opens from the right-sidebar "+" menu):
     * ensures state is `'rail'` and switches the main view back to `'chat'` so
     * inline and rail views never render simultaneously.
     */
    onRailMounted(sessionId: SessionId): void;
    /** Cache the latest `tabId` observed inside a mounted native `UsageRailView`. */
    registerNativeTabId(sessionId: SessionId, tabId: string): void;
    /** Cache the latest runtime `tab.id` observed inside a mounted `betterSidebar` tab. */
    registerBetterSidebarTabId(sessionId: SessionId, tabId: string): void;
    /**
     * Dock `sessionId`'s Usage view to the right sidebar:
     * - No-ops when no right-sidebar host is active;
     * - Marks state as `'rail'`;
     * - Switches main view back to `'chat'` via cached `openView` (error-guarded);
     * - Opens the right-sidebar tab via the active host adapter.
     */
    dockToRail(sessionId: SessionId, explicitOpenView?: ((view: string, focus: ConversationFocus) => void) | undefined): void;
    /**
     * Expand `sessionId`'s Usage view back to the main `usage` tab:
     * - Dismisses any active global panel (`ctx.layout?.selectPanel?.(null)`);
     * - Closes the session's right-sidebar tab;
     * - Invokes cached `openView('usage', '')` inside `try/catch`;
     * - Falls back to `'closed'` + observable fallback notice when `openView` is absent or throws.
     */
    expandToInline(sessionId: SessionId): void;
    /**
     * Called when the inline `UsageView` mounts or receives an updated `openView` callback:
     * - Caches `openView` for `sessionId`;
     * - If `sessionId` was in `'rail'` (user clicked the main "Usage" tab directly),
     *   switches back to `'inline'` and closes the right-sidebar tab to prevent duplicates;
     * - If `sessionId` was in `'closed'`, transitions to `'inline'`.
     */
    onInlineMounted(sessionId: SessionId, openView?: ((view: string, focus: ConversationFocus) => void) | undefined): void;
    /**
     * Called when a passive shared right-sidebar rail stops displaying `sessionId`
     * (on session switch or unmount): returns `'rail'` sessions to `'inline'`
     * while preserving explicit `'closed'` states set by close handlers or fallbacks.
     */
    onRailReleased(sessionId: SessionId): void;
    /**
     * Called when the right-sidebar tab is closed externally (tab close button / context menu):
     * ignores closes initiated by `expandToInline` or `onInlineMounted`; otherwise sets `'closed'`.
     */
    onRailClosed(sessionId: SessionId): void;
    /**
     * Connect to host right-sidebar services (`betterSidebar` preferred over native
     * `sidebarRightTabs` + `sidebarRight`), ensuring only one host adapter is active at any time.
     */
    connect(ctx: ClientContext, adapters: UsageDockHostAdapters): () => void;
    /** Dispose all host registrations, subscriptions, and cached callbacks. */
    dispose(): void;
    private setDockState;
    private handleExpandFallback;
    private tryClickMainChatTab;
    private tryClickMainUsageTab;
    private openHostRailTab;
    private closeHostRailTab;
    private findSessionIdByBetterSidebarTabId;
    private resolveBetterSidebarClosedSession;
    private findNativeTabId;
    private activateBetterSidebar;
    private deactivateBetterSidebar;
    private tryActivateNativeHost;
    private teardownNativeHost;
    private setActiveHostKind;
    private notifyState;
    private notifyFallback;
}
//# sourceMappingURL=usage-dock.d.ts.map