import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { ActivityInsightsCard } from "./ActivityInsightsCard.js";
import { OverheadRows } from "./OverheadRows.js";
import { UsageRows, RowSortControl, PerfToggle, PerfSpeedControl, PerfSpeedHint, AbnormalFilterToggle } from "./UsageRows.js";
import styles from './DashboardCards.module.css';
import surface from './surface.module.css';
/** Every dashboard card: the shared raised surface over the panel layout. */
const PANEL_CLASS = `${surface['surface']} ${styles['panel']}`;
/** The cards' fixed sort options: projects, models and providers pick
 * between token size and billed cost; sessions add extra overhead and last
 * activity. The models' performance view is a separate head toggle, not a
 * sort pick. */
const SORT_PROJECT = ['tokens', 'cost'];
const SORT_SESSION_BILLING = ['tokens', 'cost', 'recent'];
const SORT_SESSION_WITH_HEALTH = ['tokens', 'cost', 'loss', 'recent'];
const SORT_MODEL = ['tokens', 'cost'];
const SORT_PROVIDER = ['tokens', 'cost'];
/**
 * Render the dashboard: projects | sessions on the first row, models |
 * providers on the second, runtime overhead on the last. The lists cap
 * their own height and scroll inside the cards.
 */
export function DashboardCards({ projectRows, modelRows, sessionRows, projectSort, onProjectSortChange, modelSort, onModelSortChange, modelPerfView, onModelPerfToggle, modelPerfSpeedMode = 'total', onModelPerfSpeedModeChange, providerRows, providerNames, providerCostMultipliers, selectedProvider, onToggleProvider, modelResolutions, providerSort, onProviderSortChange, sessionSort, onSessionSortChange, sessionOnlyAbnormal = false, onSessionOnlyAbnormalChange, contextHealthEnabled = false, aux, web, activity, pricing, costState, view, t, sessionListed, onSessionOpen, onToggleModel, onModelName, unpricedModels, onToggleProviderCost, onOpenSettings, overheadCardRef, overheadFlash, }) {
    // The unattributed remainder is the difference between the named routes
    // and the top line, not a route: it never counts as a provider.
    const namedProviderCount = providerRows.filter(row => row.provider !== '').length;
    const abnormalSessionCount = contextHealthEnabled
        ? sessionRows.filter(row => {
            const level = row.contextHealth?.healthLevel;
            return level === 'warn' || level === 'critical';
        }).length
        : 0;
    const effectiveSessionSort = !contextHealthEnabled && sessionSort === 'loss' ? 'cost' : sessionSort;
    return (_jsxs("div", { className: styles['grid2'], children: [_jsxs("div", { className: PANEL_CLASS, children: [_jsxs("div", { className: styles['panelHead'], children: [_jsxs("span", { className: styles['panelTitle'], children: [t('board.projects'), _jsx("span", { className: styles['panelCount'], children: projectSort === 'cost'
                                            ? t('board.byCost', { count: projectRows.length.toLocaleString() })
                                            : t('board.byTokens', { count: projectRows.length.toLocaleString() }) })] }), _jsx(RowSortControl, { value: projectSort, options: SORT_PROJECT, onChange: onProjectSortChange, ariaLabel: t('board.projects'), t: t })] }), _jsx(UsageRows, { kind: "project", projectRows: projectRows, sort: projectSort, pricing: pricing, costState: costState, view: view, t: t })] }), _jsxs("div", { className: PANEL_CLASS, children: [_jsxs("div", { className: styles['panelHead'], children: [_jsx("span", { className: styles['panelHeadLeft'], children: _jsxs("span", { className: styles['panelTitle'], children: [t('board.sessions'), _jsx("span", { className: styles['panelCount'], children: t('board.sessionsCount', { count: sessionRows.length.toLocaleString() }) })] }) }), _jsxs("span", { className: styles['panelHeadRight'], children: [contextHealthEnabled && onSessionOnlyAbnormalChange !== undefined && (_jsx(AbnormalFilterToggle, { pressed: sessionOnlyAbnormal, abnormalCount: abnormalSessionCount, onToggle: onSessionOnlyAbnormalChange, t: t })), _jsx(RowSortControl, { value: effectiveSessionSort, options: contextHealthEnabled ? SORT_SESSION_WITH_HEALTH : SORT_SESSION_BILLING, onChange: onSessionSortChange, ariaLabel: t('board.sessions'), t: t })] })] }), _jsx(UsageRows, { kind: "session", sessionRows: sessionRows, sort: effectiveSessionSort, onlyAbnormal: contextHealthEnabled ? sessionOnlyAbnormal : false, showContextHealth: contextHealthEnabled, costState: costState, view: view, t: t, sessionListed: sessionListed, onSessionOpen: onSessionOpen })] }), _jsxs("div", { className: PANEL_CLASS, children: [_jsxs("div", { className: styles['panelHead'], children: [_jsx("span", { className: styles['panelHeadLeft'], children: _jsxs("span", { className: styles['panelTitle'], children: [t('board.models'), _jsx("span", { className: styles['panelCount'], children: modelPerfView
                                                ? t(modelPerfSpeedMode === 'decode' ? 'board.byDecodeSpeed' : 'board.bySpeed', { count: modelRows.length.toLocaleString() })
                                                : modelSort === 'cost'
                                                    ? t('board.byCost', { count: modelRows.length.toLocaleString() })
                                                    : t('board.byTokens', { count: modelRows.length.toLocaleString() }) })] }) }), _jsxs("span", { className: styles['panelHeadRight'], children: [modelPerfView && onModelPerfSpeedModeChange !== undefined
                                        ? (_jsxs(_Fragment, { children: [_jsx(PerfSpeedControl, { value: modelPerfSpeedMode, onChange: onModelPerfSpeedModeChange, t: t }), _jsx(PerfSpeedHint, { t: t })] }))
                                        : (_jsx("span", { className: modelPerfView ? styles['headHidden'] : undefined, children: _jsx(RowSortControl, { value: modelSort, options: SORT_MODEL, onChange: onModelSortChange, ariaLabel: t('board.models'), t: t }) })), _jsx(PerfToggle, { pressed: modelPerfView, onToggle: onModelPerfToggle, t: t })] })] }), _jsx(UsageRows, { kind: "model", modelRows: modelRows, providerNames: providerNames, sort: modelSort, perfView: modelPerfView, perfSpeedMode: modelPerfSpeedMode, pricing: pricing, modelResolutions: modelResolutions, costState: costState, view: view, t: t, onToggleModel: onToggleModel, onModelName: onModelName, unpricedModels: unpricedModels })] }), _jsxs("div", { className: PANEL_CLASS, children: [_jsxs("div", { className: styles['panelHead'], children: [_jsx("span", { className: styles['panelHeadLeft'], children: _jsxs("span", { className: styles['panelTitle'], children: [t('board.providers'), _jsx("span", { className: styles['panelCount'], children: providerSort === 'cost'
                                                ? t('board.byCost', { count: namedProviderCount.toLocaleString() })
                                                : t('board.byTokens', { count: namedProviderCount.toLocaleString() }) })] }) }), _jsxs("span", { className: styles['panelHeadRight'], children: [_jsx(RowSortControl, { value: providerSort, options: SORT_PROVIDER, onChange: onProviderSortChange, ariaLabel: t('board.providers'), t: t }), onOpenSettings !== undefined
                                        ? (_jsx("button", { type: "button", className: styles['allSettingsBtn'], onClick: onOpenSettings, children: t('providerCost.allSettings') }))
                                        : null] })] }), _jsx(UsageRows, { kind: "provider", providerRows: providerRows, providerNames: providerNames, providerCostMultipliers: providerCostMultipliers, selectedProvider: selectedProvider, onToggleProvider: onToggleProvider, sort: providerSort, costState: costState, view: view, t: t, onToggleProviderCost: onToggleProviderCost })] }), _jsxs("div", { ref: overheadCardRef, className: overheadFlash ? `${PANEL_CLASS} ${styles['flash']}` : PANEL_CLASS, children: [_jsx("div", { className: styles['panelHead'], children: _jsxs("span", { className: styles['panelTitle'], children: [t('aux.tab'), _jsx("span", { className: styles['panelCount'], children: t('aux.subtitle') })] }) }), _jsx(OverheadRows, { aux: aux, web: web, costState: costState, view: view, t: t })] }), activity !== undefined && (_jsxs("div", { className: PANEL_CLASS, "data-activity-card": "true", children: [_jsx("div", { className: styles['panelHead'], children: _jsxs("span", { className: styles['panelTitle'], children: [t('activity.title'), _jsx("span", { className: styles['panelCount'], children: activity.totalRequests > 0
                                        ? t('activity.subtitleActive', { count: activity.activeDays.toLocaleString() })
                                        : t('activity.subtitleEmpty') })] }) }), _jsx(ActivityInsightsCard, { activity: activity, t: t })] }))] }));
}
//# sourceMappingURL=DashboardCards.js.map