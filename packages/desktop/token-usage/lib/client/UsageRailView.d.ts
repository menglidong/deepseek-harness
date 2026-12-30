/**
 * Right-sidebar adapter for UsageView (browser half): shared by both the native
 * `sidebar.right.pane.tab(.title)` slots and `betterSidebar.registerTab`.
 * Deliberately omits `contextHealthFeature` / `contextHealthEnabled` so the
 * narrow rail stays focused on live token, cost, trend, and request metrics,
 * while preserving per-session control state across inline <-> rail transitions.
 *
 * @module token-usage/client/UsageRailView
 */
import type { ReactNode } from 'react';
import type { ISessions, SessionListState, SessionSnapshot, UseProjection } from '@deepseek-ai/dsh-api-session-controller/client';
import type { SessionId } from '@deepseek-ai/dsh-client-connection/client';
import type { SnapshotSelectorHook, TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { UsageDockController, UseSidebarRightTabInfoLike } from './usage-dock.ts';
export interface UsageRailViewProps {
    readonly sessionId: SessionId;
    readonly useSession?: SnapshotSelectorHook<SessionSnapshot> | undefined;
    readonly useSessions: SnapshotSelectorHook<SessionListState>;
    readonly useProjection: UseProjection;
    readonly useTabInfo?: UseSidebarRightTabInfoLike | undefined;
    readonly inspectCall?: ((callId: string) => void) | undefined;
    readonly ensureHistoryThrough?: ((seq: number) => Promise<void> | void) | undefined;
    readonly dockController: UsageDockController;
    /**
     * When true, `sessionId` is derived passively from the active conversation in a shared
     * global rail (no explicit per-session prop from host): claims `'rail'` for the active
     * session and releases the previous session back to `'inline'` on session switch or unmount,
     * keeping main and rail mutually exclusive while never affecting sessions when the rail is closed.
     */
    readonly passiveSessionFollow?: boolean | undefined;
    readonly t: TranslateNS<'token-usage'>;
}
/**
 * Render the focused Usage dashboard inside the right sidebar rail (`dockMode="rail"`).
 * Context Checkup is intentionally omitted by not passing `contextHealthFeature`.
 */
export declare function UsageRailView({ sessionId, useSession, useSessions, useProjection, useTabInfo, inspectCall, ensureHistoryThrough, dockController, passiveSessionFollow, t, }: UsageRailViewProps): ReactNode;
export interface UsagePluginIconProps {
    readonly size?: number;
    readonly className?: string;
    readonly 'aria-hidden'?: boolean | 'true' | 'false';
}
/**
 * Colored plugin badge mirroring `icon.svg`, tightly cropped to the dial
 * (`24×24` around the `r=11` circle at `(18, 18)`) so it matches neighboring
 * sidebar icons at 14–18px. Unique gradient IDs prevent collisions when
 * multiple instances render on the same page.
 */
export declare function UsagePluginIcon({ size, className, 'aria-hidden': ariaHidden, }: UsagePluginIconProps): ReactNode;
export interface UsageRailTitleProps {
    readonly useTabInfo?: UseSidebarRightTabInfoLike | undefined;
    readonly t: TranslateNS<'token-usage'>;
}
/** Right-sidebar tab chip title for Usage (reacts immediately to locale changes). */
export declare function UsageRailTitle({ useTabInfo, t }: UsageRailTitleProps): ReactNode;
export interface BetterSidebarRailProps {
    readonly sessionId?: SessionId | undefined;
    readonly scope?: {
        readonly sessionId?: SessionId | undefined;
    } | undefined;
    readonly params?: {
        readonly sessionId?: SessionId | undefined;
    } | undefined;
    readonly tab?: {
        readonly id?: string | undefined;
        readonly params?: {
            readonly sessionId?: SessionId | undefined;
        } | undefined;
    } | undefined;
    readonly useSession?: SnapshotSelectorHook<SessionSnapshot> | undefined;
    readonly useSessions?: SnapshotSelectorHook<SessionListState> | undefined;
    readonly useProjection?: UseProjection | undefined;
    readonly t?: TranslateNS<'token-usage'> | undefined;
}
export interface CurrentSessionKeySource {
    getSnapshot(): {
        readonly key?: string | undefined;
    } | undefined;
    subscribe(listener: () => void): () => void;
}
/**
 * Create a self-contained component for `betterSidebar.registerTab`: uses host-supplied
 * standard hooks when present, derives equivalent selector hooks from `getSessions()`
 * when `betterSidebar` omits them, and resolves the active `sessionId` from props,
 * tab params, `uiSession.adapter.current`, or `sessions.list` so the rail never falls
 * back to an unscoped global stats query.
 */
export declare function createBetterSidebarUsageRailComponent(deps: {
    readonly dockController: UsageDockController;
    readonly getSessions: () => ISessions | undefined;
    readonly getCurrentSessionSource?: () => CurrentSessionKeySource | undefined;
    readonly t: TranslateNS<'token-usage'>;
}): (props: BetterSidebarRailProps) => ReactNode;
/** Shell overlay toast displaying the fallback guidance when `expandToInline` cannot switch tabs automatically. */
export declare function DockFallbackNoticeToast({ dockController, }: {
    readonly dockController: UsageDockController;
}): ReactNode;
//# sourceMappingURL=UsageRailView.d.ts.map