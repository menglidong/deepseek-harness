import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Global subscription quota overview panel (browser half): renders every
 * configured, adapter-backed provider's quota snapshot in a responsive card
 * grid on the main Token Usage page (`pageView === 'quota'`).
 *
 * Fetches `/token-usage/quotas` on demand when the tab opens (never polls in
 * the background). Unconfigured and unsupported providers are omitted by the
 * host route; runtime errors stay as retryable cards.
 *
 * @module token-usage/client/GlobalQuotaPanel
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import { DEFAULT_GLM_AUTO_REDEEM_CONFIG, GLM_AUTO_REDEEM_BEFORE_KEYS, QUOTA_GLM_AUTO_REDEEM_PATH, excludedCostProviderSet, } from "../wire.js";
import { localizedProviderLabel } from "./format.js";
import { errorText, formatQuotaClock, groupQuotaWindows } from "./quota-format.js";
import { REFRESH_INTERVAL_OPTIONS, useQuotaOverview } from "./quota-overview.js";
import { QuotaWindowColumn } from "./QuotaWindowColumn.js";
import { GlmResetCardsRow } from "./GlmResetCardsRow.js";
import { HoverHint } from "./HoverHint.js";
import { MenuSelect } from "./MenuSelect.js";
import styles from './GlobalQuotaPanel.module.css';
import surface from './surface.module.css';
export { clearGlobalQuotaCache } from "./quota-overview.js";
const ZHIPU_CODING_PLAN_ADAPTER_ID = 'zhipu-coding-plan';
function RefreshIcon({ spinning }) {
    return (_jsx("svg", { width: "13", height: "13", viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "1.5", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", className: spinning ? styles['spinning'] : undefined, children: _jsx("path", { d: "M13.5 8a5.5 5.5 0 1 1-1.35-3.6M13.5 2.5v2.4h-2.4" }) }));
}
export function GlobalQuotaPanel({ openPluginSettings, excludedCostProviders, onToggleProviderCosts, t, }) {
    const { resource, intervalSec, changeInterval, refreshingAll, refreshingProviders, refreshError, cardErrors, isStaleManual, refreshAll, refreshOne } = useQuotaOverview();
    const payload = resource.status === 'ready' ? resource.value : null;
    const excludedSet = useMemo(() => excludedCostProviderSet(excludedCostProviders), [excludedCostProviders]);
    const [costWrites, setCostWrites] = useState(() => new Map());
    const [glmAutoRedeem, setGlmAutoRedeem] = useState(null);
    const [glmAutoRedeemSaving, setGlmAutoRedeemSaving] = useState(false);
    const [glmAutoRedeemError, setGlmAutoRedeemError] = useState(false);
    const mountedRef = useRef(true);
    const optimisticExcludedRef = useRef(new Set(excludedSet));
    const pendingWritesRef = useRef(new Map());
    const writeQueueRef = useRef(Promise.resolve());
    const queueDepthRef = useRef(0);
    useEffect(() => {
        mountedRef.current = true;
        return () => { mountedRef.current = false; };
    }, []);
    const zhipuProviders = useMemo(() => (payload?.status === 'ok'
        ? payload.items
            .filter(item => item.adapterId === ZHIPU_CODING_PLAN_ADAPTER_ID)
            .map(item => item.provider)
        : []), [payload]);
    const hasZhipuCard = zhipuProviders.length > 0;
    useEffect(() => {
        if (!hasZhipuCard)
            return;
        let cancelled = false;
        const loadGlmAutoRedeem = async () => {
            try {
                const response = await fetch(QUOTA_GLM_AUTO_REDEEM_PATH, {
                    headers: { accept: 'application/json' },
                    cache: 'no-store',
                });
                if (!response.ok)
                    return;
                const data = (await response.json());
                if (!cancelled && (data.status === 'ok' || data.status === 'disabled')) {
                    setGlmAutoRedeem(data);
                }
            }
            catch {
                // Ignore when quota sub-component route is absent in minimal/test environments.
            }
        };
        void loadGlmAutoRedeem();
        return () => { cancelled = true; };
    }, [hasZhipuCard]);
    const saveGlmAutoRedeem = useCallback(async (next) => {
        setGlmAutoRedeemSaving(true);
        setGlmAutoRedeemError(false);
        try {
            const response = await fetch(QUOTA_GLM_AUTO_REDEEM_PATH, {
                method: 'PUT',
                headers: { 'content-type': 'application/json', accept: 'application/json' },
                body: JSON.stringify(next),
            });
            if (!response.ok) {
                if (mountedRef.current)
                    setGlmAutoRedeemError(true);
                return;
            }
            const data = (await response.json());
            if (data.status === 'ok' || data.status === 'disabled') {
                if (mountedRef.current)
                    setGlmAutoRedeem(data);
                for (const provider of zhipuProviders) {
                    void refreshOne(provider);
                }
            }
            else if (mountedRef.current) {
                setGlmAutoRedeemError(true);
            }
        }
        catch {
            if (mountedRef.current)
                setGlmAutoRedeemError(true);
        }
        finally {
            if (mountedRef.current)
                setGlmAutoRedeemSaving(false);
        }
    }, [refreshOne, zhipuProviders]);
    // Keep the optimistic ref aligned with authoritative props for keys that are
    // not currently being saved/queued, so in-flight toggles never get reverted
    // by stale prop snapshots.
    useEffect(() => {
        const activeKeys = new Set();
        for (const pending of pendingWritesRef.current.values()) {
            for (const key of pending.routeKeys)
                activeKeys.add(key);
        }
        const next = new Set(optimisticExcludedRef.current);
        for (const key of next) {
            if (!activeKeys.has(key) && !excludedSet.has(key))
                next.delete(key);
        }
        for (const key of excludedSet) {
            if (!activeKeys.has(key))
                next.add(key);
        }
        optimisticExcludedRef.current = next;
    }, [excludedSet]);
    const handleToggleCost = (provider, routeKeys, includeInCost) => {
        if (onToggleProviderCosts === undefined || pendingWritesRef.current.has(provider))
            return;
        const prevExcluded = new Map();
        for (const key of routeKeys) {
            prevExcluded.set(key, optimisticExcludedRef.current.has(key));
            if (includeInCost)
                optimisticExcludedRef.current.delete(key);
            else
                optimisticExcludedRef.current.add(key);
        }
        pendingWritesRef.current.set(provider, { routeKeys, includeInCost });
        setCostWrites(previous => new Map(previous).set(provider, 'pending'));
        const runTask = async () => {
            let saved = false;
            try {
                saved = await onToggleProviderCosts(routeKeys, includeInCost);
            }
            catch {
                saved = false;
            }
            pendingWritesRef.current.delete(provider);
            if (!saved) {
                // Roll back only this card's route keys without touching other cards.
                for (const [key, wasExcluded] of prevExcluded) {
                    if (wasExcluded)
                        optimisticExcludedRef.current.add(key);
                    else
                        optimisticExcludedRef.current.delete(key);
                }
            }
            queueDepthRef.current -= 1;
            if (!mountedRef.current)
                return;
            setCostWrites(previous => {
                const next = new Map(previous);
                if (saved)
                    next.delete(provider);
                else
                    next.set(provider, 'failed');
                return next;
            });
        };
        queueDepthRef.current += 1;
        if (queueDepthRef.current === 1) {
            writeQueueRef.current = runTask();
        }
        else {
            writeQueueRef.current = writeQueueRef.current.then(runTask, runTask);
        }
    };
    return (_jsxs("section", { className: styles['panel'], "data-page-view": "quota", "aria-label": t('page.view.quota'), children: [_jsxs("div", { className: styles['toolbar'], children: [_jsx("p", { className: styles['subtitle'], children: t('globalQuota.subtitle') }), payload?.status === 'ok' && (_jsxs("div", { className: styles['actions'], children: [_jsx("span", { className: isStaleManual ? `${styles['updated']} ${styles['updatedStale']}` : styles['updated'], "data-stale": isStaleManual ? 'true' : undefined, children: t('quota.updatedAt', { time: formatQuotaClock(payload.fetchedAt) }) }), _jsx(MenuSelect, { value: String(intervalSec), options: REFRESH_INTERVAL_OPTIONS.map(option => ({
                                    value: option.value,
                                    label: t(option.labelKey),
                                })), ariaLabel: t('globalQuota.interval.label'), onChange: changeInterval }), _jsxs("button", { type: "button", className: isStaleManual ? `${styles['refreshBtn']} ${styles['refreshBtnStale']}` : styles['refreshBtn'], "data-stale-prompt": isStaleManual ? 'true' : undefined, disabled: refreshingAll, onClick: () => { void refreshAll(); }, children: [_jsx(RefreshIcon, { spinning: refreshingAll }), _jsx("span", { children: refreshingAll ? t('globalQuota.refreshing') : t('globalQuota.refreshAll') })] })] }))] }), resource.status === 'loading' && (_jsx("div", { className: `${surface['surface']} ${styles['stateBox']}`, children: _jsx("span", { children: t('globalQuota.loading') }) })), resource.status === 'error' && (_jsxs("div", { className: `${surface['surface']} ${styles['stateBox']}`, children: [_jsx("span", { className: styles['stateError'], children: t('globalQuota.loadFailed', { message: resource.message }) }), _jsx("button", { type: "button", className: styles['retryBtn'], onClick: () => { void refreshAll(); }, children: t('quota.retry') })] })), payload?.status === 'disabled' && (_jsxs("div", { className: `${surface['surface']} ${styles['stateBox']}`, "data-quota-state": "disabled", children: [_jsx("span", { children: t('globalQuota.disabled') }), _jsxs("div", { className: styles['stateActions'], children: [_jsx("button", { type: "button", className: styles['retryBtn'], disabled: refreshingAll, onClick: () => { void refreshAll(); }, children: refreshingAll ? t('globalQuota.refreshing') : t('quota.retry') }), openPluginSettings !== undefined && (_jsx("button", { type: "button", className: styles['retryBtn'], onClick: openPluginSettings, children: t('globalQuota.openPlugins') }))] })] })), refreshError !== null && payload?.status === 'ok' && (_jsxs("div", { className: `${surface['surface']} ${styles['stateBox']}`, role: "alert", children: [_jsx("span", { className: styles['stateError'], children: t('globalQuota.loadFailed', { message: refreshError }) }), _jsx("button", { type: "button", className: styles['retryBtn'], disabled: refreshingAll, onClick: () => { void refreshAll(); }, children: t('quota.retry') })] })), payload?.status === 'ok' && payload.items.length === 0 && (_jsx("div", { className: `${surface['surface']} ${styles['stateBox']}`, "data-quota-state": "empty", children: _jsx("span", { children: t('globalQuota.empty') }) })), payload?.status === 'ok' && payload.items.length > 0 && (_jsx("div", { className: styles['grid'], children: payload.items.map(item => {
                    const label = localizedProviderLabel(item.provider, item.providerName, t);
                    const groups = item.status === 'ok' ? groupQuotaWindows(item.windows) : [];
                    const isMultiCard = groups.length > 1;
                    const busy = refreshingAll || refreshingProviders.has(item.provider);
                    const routeKeys = [...new Set([item.provider, ...(item.mergedProviders ?? [])])];
                    const excludedCount = routeKeys.filter(key => excludedSet.has(key)).length;
                    const isCostExcluded = excludedCount === routeKeys.length;
                    const isCostIncluded = excludedCount === 0;
                    const isCostMixed = !isCostIncluded && !isCostExcluded;
                    const costWrite = costWrites.get(item.provider);
                    const cardRefreshError = cardErrors.get(item.provider);
                    return (_jsxs("article", { className: `${surface['surface']} ${styles['card']} ${isMultiCard ? styles['cardWide'] : ''}`.trim(), "data-quota-provider": item.provider, children: [_jsxs("div", { className: styles['cardHead'], children: [_jsxs("div", { className: styles['cardTitleWrap'], children: [_jsx("h3", { className: styles['cardTitle'], children: label }), item.status === 'ok' && item.planTier !== undefined && (_jsxs("span", { className: styles['cardPlan'], children: ["\u00B7 ", item.planTier] })), isCostExcluded && (_jsx("span", { className: styles['excludedBadge'], children: t('providerCost.excludedBadge') })), isCostMixed && (_jsx("span", { className: styles['excludedBadge'], children: t('globalQuota.costMixed') }))] }), _jsxs("div", { className: styles['cardHeadRight'], children: [onToggleProviderCosts !== undefined && (_jsxs("label", { className: isCostIncluded ? `${styles['costSwitch']} ${styles['costSwitchOn']}` : styles['costSwitch'], children: [_jsx("span", { className: styles['costSwitchLabel'], "aria-hidden": "true", children: t('providerCost.toggleLabel') }), _jsx(Switch, { className: styles['compactSwitch'], checked: isCostIncluded, label: isCostMixed
                                                            ? t('providerCost.toggleMixedAria', { provider: label })
                                                            : t('providerCost.toggleAria', { provider: label }), disabled: costWrite === 'pending', onChange: nextInclude => {
                                                            handleToggleCost(item.provider, routeKeys, nextInclude);
                                                        } })] })), _jsx("span", { className: styles['cardTime'], children: formatQuotaClock(item.fetchedAt) }), _jsx("button", { type: "button", className: styles['cardRefreshBtn'], "aria-label": t('globalQuota.refreshOne'), title: t('globalQuota.refreshOne'), disabled: busy, onClick: () => { void refreshOne(item.provider); }, children: _jsx(RefreshIcon, { spinning: busy }) })] })] }), costWrite === 'failed' && (_jsx("span", { className: styles['errorText'], role: "alert", children: t('globalQuota.costSaveFailed') })), cardRefreshError !== undefined && (_jsx("span", { className: styles['errorText'], role: "alert", children: t('globalQuota.loadFailed', { message: cardRefreshError }) })), item.status === 'error'
                                ? (_jsxs("div", { className: styles['errorBody'], children: [_jsx("span", { className: styles['errorText'], children: errorText(item.error, t) }), _jsx("button", { type: "button", className: styles['retryBtn'], disabled: busy, onClick: () => { void refreshOne(item.provider); }, children: t('quota.retry') })] }))
                                : isMultiCard
                                    ? (_jsx("div", { className: styles['subcardGrid'], children: groups.map((group, gi) => (_jsxs("div", { className: styles['subcard'], children: [group.card !== undefined && (_jsx("div", { className: styles['subcardTitle'], title: group.card, children: group.card })), _jsx("div", { className: styles['windowGrid'], style: { '--cols': String(Math.min(group.windows.length, 2)) }, children: group.windows.map((window, index) => (_jsx(QuotaWindowColumn, { window: window, t: t, styles: styles }, `${window.tier}:${String(index)}`))) })] }, group.card ?? String(gi)))) }))
                                    : (_jsx("div", { className: styles['windowGrid'], style: { '--cols': String(Math.min(Math.max(groups[0]?.windows.length ?? 1, 1), 3)) }, children: (groups[0]?.windows ?? []).map((window, index) => (_jsx(QuotaWindowColumn, { window: window, t: t, styles: styles }, `${window.tier}:${String(index)}`))) })), item.status === 'ok' && item.resetCards !== undefined && (_jsx(GlmResetCardsRow, { resetCards: item.resetCards, t: t })), item.adapterId === ZHIPU_CODING_PLAN_ADAPTER_ID && glmAutoRedeem?.status !== 'disabled' && (() => {
                                const effective = glmAutoRedeem?.status === 'ok'
                                    ? glmAutoRedeem.config
                                    : DEFAULT_GLM_AUTO_REDEEM_CONFIG;
                                const canWrite = (glmAutoRedeem?.status === 'ok' ? glmAutoRedeem.settingsWritable : false)
                                    && !glmAutoRedeemSaving;
                                const beforeOptions = GLM_AUTO_REDEEM_BEFORE_KEYS.map(key => ({
                                    value: key,
                                    label: t('card.glmAutoRedeem.beforeOption', {
                                        before: t(`quota.resetCards.before.${key}`),
                                    }),
                                }));
                                return (_jsxs("div", { className: styles['glmAutoRedeemBar'], "data-glm-auto-redeem-section": "true", children: [_jsxs("div", { className: styles['glmAutoRedeemControls'], children: [_jsxs("label", { className: styles['glmAutoRedeemToggle'], children: [_jsx(Switch, { className: styles['compactSwitch'], checked: effective.enabled, disabled: !canWrite, label: t('card.glmAutoRedeem.enableLabel'), onChange: checked => {
                                                                void saveGlmAutoRedeem({
                                                                    enabled: checked,
                                                                    before: effective.before,
                                                                });
                                                            } }), _jsx("span", { className: styles['glmAutoRedeemLabel'], children: t('card.glmAutoRedeem.enableLabel') })] }), _jsx(HoverHint, { label: t('card.glmAutoRedeem.hint'), side: "top", align: "start", maxWidth: 420, children: _jsx("span", { className: styles['helpBadge'], tabIndex: 0, role: "note", "aria-label": t('card.hintBadgeAria'), onClick: event => {
                                                            event.preventDefault();
                                                            event.stopPropagation();
                                                        }, children: "?" }) }), _jsx("div", { className: styles['glmAutoRedeemSelect'], children: _jsx(MenuSelect, { id: `global-quota-glm-auto-redeem-before-${item.provider}`, ariaLabel: t('card.glmAutoRedeem.beforeLabel'), value: effective.before, disabled: !canWrite || !effective.enabled, options: beforeOptions, onChange: next => {
                                                            void saveGlmAutoRedeem({
                                                                enabled: effective.enabled,
                                                                before: next,
                                                            });
                                                        } }) })] }), glmAutoRedeemError && (_jsx("p", { className: styles['glmAutoRedeemError'], role: "alert", children: t('card.glmAutoRedeem.saveFailed') }))] }));
                            })()] }, item.provider));
                }) }))] }));
}
//# sourceMappingURL=GlobalQuotaPanel.js.map