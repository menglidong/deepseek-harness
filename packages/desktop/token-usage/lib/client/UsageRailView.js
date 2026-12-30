import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Right-sidebar adapter for UsageView (browser half): shared by both the native
 * `sidebar.right.pane.tab(.title)` slots and `betterSidebar.registerTab`.
 * Deliberately omits `contextHealthFeature` / `contextHealthEnabled` so the
 * narrow rail stays focused on live token, cost, trend, and request metrics,
 * while preserving per-session control state across inline <-> rail transitions.
 *
 * @module token-usage/client/UsageRailView
 */
import { useCallback, useEffect, useId, useMemo, useSyncExternalStore } from 'react';
import { Toast } from '@deepseek-ai/dsh-client-ui-primitives';
import { UsageView } from "./UsageView.js";
const TAB_INFO_FALLBACK = {
    tab: { id: '', title: '' },
};
const USE_TAB_INFO_FALLBACK = () => TAB_INFO_FALLBACK;
const EMPTY_SESSIONS_STATE = {
    ids: [],
    byId: {},
    phase: 'ready',
    projectionsBySession: {},
};
/**
 * Render the focused Usage dashboard inside the right sidebar rail (`dockMode="rail"`).
 * Context Checkup is intentionally omitted by not passing `contextHealthFeature`.
 */
export function UsageRailView({ sessionId, useSession, useSessions, useProjection, useTabInfo, inspectCall, ensureHistoryThrough, dockController, passiveSessionFollow, t, }) {
    const validSessionId = typeof sessionId === 'string' && sessionId.trim() !== '';
    const tabInfo = (useTabInfo ?? USE_TAB_INFO_FALLBACK)();
    const tabId = tabInfo.tab.id;
    // DSH 0.4.0+ `ui-sidebar-right` supports `openMode: 'background-eager'`, which
    // mounts a tab body while `tab.visible === false` (or while the sidebar is
    // collapsed). Defer `onRailMounted` until the tab is actually visible so a
    // background pre-mount never steals focus away from the main Usage view.
    const tabVisible = tabInfo.tab.visible !== false && tabInfo.sidebar?.expanded !== false;
    useEffect(() => {
        if (validSessionId && tabId !== '') {
            dockController.registerNativeTabId(sessionId, tabId);
        }
    }, [dockController, sessionId, tabId, validSessionId]);
    useEffect(() => {
        if (!validSessionId || !tabVisible)
            return;
        dockController.onRailMounted(sessionId);
        if (passiveSessionFollow !== true)
            return;
        return () => {
            dockController.onRailReleased(sessionId);
        };
    }, [dockController, sessionId, validSessionId, tabVisible, passiveSessionFollow]);
    const handleExpand = useCallback(() => {
        if (!validSessionId)
            return;
        dockController.expandToInline(sessionId);
    }, [dockController, sessionId, validSessionId]);
    if (!validSessionId)
        return null;
    return (_jsx(UsageView, { useSession: useSession, useSessions: useSessions, useProjection: useProjection, sessionId: sessionId, inspectCall: inspectCall, ensureHistoryThrough: ensureHistoryThrough, dockMode: "rail", onExpandToInline: handleExpand, viewStateStore: dockController, t: t }));
}
/**
 * Colored plugin badge mirroring `icon.svg`, tightly cropped to the dial
 * (`24×24` around the `r=11` circle at `(18, 18)`) so it matches neighboring
 * sidebar icons at 14–18px. Unique gradient IDs prevent collisions when
 * multiple instances render on the same page.
 */
export function UsagePluginIcon({ size = 16, className, 'aria-hidden': ariaHidden = true, }) {
    const rawId = useId();
    const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
    const bgId = `dsh-token-usage-bg-${safeId}`;
    const arcId = `dsh-token-usage-arc-${safeId}`;
    return (_jsxs("svg", { width: size, height: size, viewBox: "6 6 24 24", fill: "none", className: className, style: { display: 'block', flexShrink: 0 }, "aria-hidden": ariaHidden, children: [_jsx("circle", { cx: "18", cy: "18", r: "11", fill: `url(#${bgId})`, fillOpacity: "0.92" }), _jsx("path", { d: "M11.85 22.15A7.1 7.1 0 1 1 24.15 22.15", stroke: "#FFFFFF", strokeOpacity: "0.34", strokeWidth: "2.1", strokeLinecap: "round" }), _jsx("path", { d: "M11.85 22.15A7.1 7.1 0 0 1 23.38 13.94", stroke: `url(#${arcId})`, strokeWidth: "2.1", strokeLinecap: "round" }), _jsx("path", { d: "M18 19.1L21.55 15.55", stroke: "#FFFFFF", strokeWidth: "2.1", strokeLinecap: "round" }), _jsx("circle", { cx: "18", cy: "19.1", r: "1.65", fill: "#FFFFFF" }), _jsxs("defs", { children: [_jsxs("linearGradient", { id: bgId, x1: "18", y1: "7", x2: "18", y2: "29", gradientUnits: "userSpaceOnUse", children: [_jsx("stop", { stopColor: "#7AC2FF" }), _jsx("stop", { offset: "1", stopColor: "#4A65E8" })] }), _jsxs("linearGradient", { id: arcId, x1: "11.85", y1: "22.15", x2: "23.38", y2: "13.94", gradientUnits: "userSpaceOnUse", children: [_jsx("stop", { stopColor: "#62F2B6" }), _jsx("stop", { offset: "1", stopColor: "#FFFFFF" })] })] })] }));
}
/** Right-sidebar tab chip title for Usage (reacts immediately to locale changes). */
export function UsageRailTitle({ useTabInfo, t }) {
    // Keep calling `useTabInfo` when supplied so hook order and host subscriptions stay consistent.
    ;
    (useTabInfo ?? USE_TAB_INFO_FALLBACK)();
    return (_jsxs(_Fragment, { children: [_jsx(UsagePluginIcon, { size: 14, "aria-hidden": "true" }), t('view.usage')] }));
}
function normalizeSessionId(candidate) {
    return typeof candidate === 'string' && candidate.trim() !== ''
        ? candidate
        : undefined;
}
function readSessionFromListState(state) {
    for (const item of Object.values(state.byId)) {
        const retainedBy = item.retainedBy;
        if ((retainedBy?.mainView ?? 0) > 0) {
            return normalizeSessionId(item.id);
        }
    }
    return undefined;
}
/**
 * Create a self-contained component for `betterSidebar.registerTab`: uses host-supplied
 * standard hooks when present, derives equivalent selector hooks from `getSessions()`
 * when `betterSidebar` omits them, and resolves the active `sessionId` from props,
 * tab params, `uiSession.adapter.current`, or `sessions.list` so the rail never falls
 * back to an unscoped global stats query.
 */
export function createBetterSidebarUsageRailComponent(deps) {
    const { dockController, getSessions, getCurrentSessionSource, t: boundT } = deps;
    return function BetterSidebarUsageRailView(props) {
        const fallbackUseSessions = useMemo(() => (selector) => {
            const listSource = getSessions()?.list;
            const subscribe = useCallback((listener) => (listSource !== undefined ? listSource.subscribe(listener) : () => { }), [listSource]);
            const getSnapshot = useCallback(() => (listSource !== undefined ? listSource.getSnapshot() : EMPTY_SESSIONS_STATE), [listSource]);
            const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
            return selector(snapshot);
        }, [getSessions]);
        const effectiveUseSessions = props.useSessions ?? fallbackUseSessions;
        const currentSessionSource = getCurrentSessionSource?.();
        const subscribeCurrentSession = useCallback((listener) => (currentSessionSource !== undefined ? currentSessionSource.subscribe(listener) : () => { }), [currentSessionSource]);
        const getCurrentSessionKey = useCallback(() => currentSessionSource?.getSnapshot()?.key, [currentSessionSource]);
        const uiSessionKey = useSyncExternalStore(subscribeCurrentSession, getCurrentSessionKey, getCurrentSessionKey);
        const listSessionId = effectiveUseSessions(readSessionFromListState);
        const explicitSessionId = normalizeSessionId(props.scope?.sessionId)
            ?? normalizeSessionId(props.sessionId)
            ?? normalizeSessionId(props.params?.sessionId)
            ?? normalizeSessionId(props.tab?.params?.sessionId);
        const sessionId = explicitSessionId
            ?? normalizeSessionId(uiSessionKey)
            ?? listSessionId
            ?? normalizeSessionId(dockController.getLastDockedSessionId());
        const runtimeTabId = typeof props.tab?.id === 'string' ? props.tab.id : '';
        useEffect(() => {
            if (sessionId !== undefined && runtimeTabId !== '') {
                dockController.registerBetterSidebarTabId(sessionId, runtimeTabId);
            }
        }, [dockController, sessionId, runtimeTabId]);
        const fallbackUseSession = useMemo(() => (selector) => {
            const sessionFace = sessionId !== undefined ? getSessions()?.binding(sessionId)?.session : undefined;
            const subscribe = useCallback((listener) => (sessionFace !== undefined ? sessionFace.subscribe(listener) : () => { }), [sessionFace]);
            const getSnapshot = useCallback(() => (sessionFace !== undefined ? sessionFace.getSnapshot() : undefined), [sessionFace]);
            const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
            return selector(snapshot);
        }, [getSessions, sessionId]);
        const fallbackUseProjection = useMemo(() => ((key, selector) => {
            const face = sessionId !== undefined ? getSessions()?.binding(sessionId)?.session.projections.faceOf(key) : undefined;
            const subscribe = useCallback((listener) => (face !== undefined ? face.subscribe(listener) : () => { }), [face]);
            const getSnapshot = useCallback(() => (face !== undefined ? face.getSnapshot() : undefined), [face]);
            const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
            return typeof selector === 'function' ? selector(snapshot) : snapshot;
        }), [getSessions, sessionId]);
        if (sessionId === undefined)
            return null;
        return (_jsx(UsageRailView, { sessionId: sessionId, useSession: props.useSession ?? fallbackUseSession, useSessions: effectiveUseSessions, useProjection: props.useProjection ?? fallbackUseProjection, dockController: dockController, passiveSessionFollow: explicitSessionId === undefined, t: props.t ?? boundT }));
    };
}
/** Shell overlay toast displaying the fallback guidance when `expandToInline` cannot switch tabs automatically. */
export function DockFallbackNoticeToast({ dockController, }) {
    const source = dockController.fallbackNoticeSource;
    const subscribe = useCallback((listener) => source.subscribe(listener), [source]);
    const getSnapshot = useCallback(() => source.getSnapshot(), [source]);
    const notice = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
    if (notice === null)
        return null;
    return (_jsx(Toast, { text: notice.message, holdMs: 5000, onDone: () => dockController.dismissExpandFallbackNotice(notice.sessionId) }, notice.seq));
}
//# sourceMappingURL=UsageRailView.js.map