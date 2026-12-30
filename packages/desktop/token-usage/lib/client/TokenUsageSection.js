import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Token-usage settings page (browser half): fetches the stats summary from
 * the host route and renders the filter bar (inclusive day range, model
 * select, 1d/7d/30d quick ranges where 1d spans today 00:00–23:59), the
 * total-usage strip, the daily-token trend chart, and the per-model detail
 * table with the hit rate last — all following the active filters. A
 * priced model name is the row's price affordance (one click opens
 * PricingDialog.tsx); unpriced rows keep the in-cell tag. The filter
 * row's tail link opens the filter-free pricing-overview dialog
 * (PricingOverviewDialog.tsx). There is no refresh
 * button: entering the page or changing a filter refetches (the route
 * answers no-store); only the error state keeps a retry.
 *
 * @module token-usage/client/TokenUsageSection
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IconWarningOutlineRegular, Toast } from '@deepseek-ai/dsh-client-ui-primitives';
import { activePeakScheduleOf, MISSING_PROVIDER_KEY } from "../wire.js";
import { useAsyncResource } from "./async-resource.js";
import { fetchAnnualReport, fetchStats, statsQueryUrl } from "./stats-client.js";
import { normalizeExcludedCostProviders } from "../wire.js";
import { isAnnualReportSeen, markAnnualReportSeen, resolveAnnualWindow, } from "./annual-window.js";
import { AnnualReportButton } from "./AnnualReportButton.js";
import { AnnualReportModal } from "./AnnualReportModal.js";
import { UpdateBadge } from "./UpdateBadge.js";
import { BillShareModal } from "./BillShareModal.js";
import { toggleExcludedCostProvider, toggleExcludedCostProviders, } from "./card-form.js";
import { DateRangePicker } from "./DateRangePicker.js";
import { lastMonthRange, lastWeekRange, monthToDateRange, shiftedDayKey, weekToDateRange, yesterdayRange } from "./day.js";
import { ExportMenu } from "./ExportMenu.js";
import { auxCallCount, currencyViewOf, localizedProviderLabel } from "./format.js";
import { formatQuotaClock } from "./quota-format.js";
import { loadUiPrefs, updateUiPrefs, } from "./ui-prefs.js";
import { BudgetBar } from "./BudgetBar.js";
import { MenuSelect } from "./MenuSelect.js";
import { DashboardCards } from "./DashboardCards.js";
import { GlobalContextHealthPanel } from "./GlobalContextHealthPanel.js";
import { GlobalQuotaPanel } from "./GlobalQuotaPanel.js";
import { OverheadRows } from "./OverheadRows.js";
import { OverviewBoard } from "./OverviewBoard.js";
import { PricingDialog } from "./PricingDialog.js";
import { PricingOverviewDialog } from "./PricingOverviewDialog.js";
import { CacheSurvivalDialog } from "./CacheSurvivalDialog.js";
import { PricingAssociationProvider } from "./PricingAssociations.js";
import { usePricingAssociationRefresh } from "./pricing-associations.js";
import { UsageRows, RowSortControl, PerfToggle, PerfSpeedControl, PerfSpeedHint } from "./UsageRows.js";
import { projectRowsOf } from "./project-rows.js";
import { useColorSchemeMirror } from "./use-color-scheme.js";
import styles from './TokenUsageSection.module.css';
import surface from './surface.module.css';
/** The settings detail tabs' fixed sort options: pure billing views. */
const PROJECT_SORT = ['tokens', 'cost'];
const MODEL_SORT = ['tokens', 'cost'];
const PROVIDER_SORT = ['tokens', 'cost'];
const SESSION_SORT = ['tokens', 'cost', 'recent'];
/** The settings detail switch's tab labels (pure 5-tab billing view). */
const DETAIL_MODES = ['project', 'model', 'session', 'provider', 'aux'];
/** One detail mode's label key. */
function detailLabelOf(mode) {
    return mode === 'project' ? 'byProject.title'
        : mode === 'model' ? 'byModel.title'
            : mode === 'session' ? 'bySession.title'
                : mode === 'provider' ? 'byProvider.title' : 'aux.tab';
}
/** Re-export so existing section tests and consumers keep importing
 * `StatCard` from this module (the file moved to `./StatCard.tsx`). */
export { StatCard } from "./StatCard.js";
// Re-exported for tests and sibling consumers; the implementations live in
// the leaf modules (day / format) so the chart can share them without a cycle.
export { totalTokens } from "./day.js";
export { formatTokens, formatHitRate } from "./format.js";
/** Sentinel query value for sessions without a working directory. */
const UNTITLED_PROJECT_KEY = '__untitled__';
const CONTEXT_REASON_OPTIONS = [
    'axis-rot',
    'axis-pressure',
    'axis-locality',
    'multiplier-pressure-x-locality',
    'compaction-page-fault',
    'model-switch',
];
/**
 * The whole-log query intent of one filter selection, or null while the range
 * is mid-edit (`from > to`): editing the two date inputs one at a time passes
 * through inverted ranges, and fetching those would only flash an HTTP 400 —
 * the request waits until the range settles.
 */
function compareModeForPreset(preset) {
    if (preset === 'thisWeek')
        return 'prev-week';
    if (preset === 'thisMonth' || preset === 'lastMonth')
        return 'prev-month';
    return undefined;
}
function buildWholeRequest(filters, includeModel, compare) {
    if (filters.from !== '' && filters.to !== '' && filters.from > filters.to)
        return null;
    return {
        intent: 'whole',
        ...(filters.from !== '' ? { from: filters.from } : {}),
        ...(filters.to !== '' ? { to: filters.to } : {}),
        ...(compare !== undefined && compare !== 'contiguous' ? { compare } : {}),
        ...(filters.project !== '' ? { project: filters.project } : {}),
        ...(filters.provider !== '' ? { provider: filters.provider } : {}),
        ...(includeModel && filters.model !== '' ? { model: filters.model } : {}),
    };
}
/** The day keys of one quick range: today minus (days - 1) through today. */
function quickRange(days) {
    return { from: shiftedDayKey(-(days - 1)), to: shiftedDayKey(0) };
}
const PRESET_CHECK_ORDER = [
    '1d',
    'yesterday',
    'thisWeek',
    '7d',
    'lastWeek',
    '30d',
    'thisMonth',
    'lastMonth',
];
/** Resolve a {@link DatePreset} into concrete local `YYYY-MM-DD` bounds. */
function rangeForDatePreset(preset, customRange) {
    switch (preset) {
        case '1d':
            return quickRange(1);
        case 'yesterday':
            return yesterdayRange();
        case 'thisWeek':
            return weekToDateRange();
        case '7d':
            return quickRange(7);
        case 'lastWeek':
            return lastWeekRange();
        case '30d':
            return quickRange(30);
        case 'thisMonth':
            return monthToDateRange();
        case 'lastMonth':
            return lastMonthRange();
        case 'all':
            return { from: '', to: '' };
        case 'custom':
            return customRange ?? quickRange(1);
    }
}
/** Match concrete `[from, to]` bounds back to a preset, respecting `preferredPreset` on overlaps (e.g. 1st of month). */
function detectDatePreset(filters, preferredPreset) {
    if (filters.from === '' && filters.to === '')
        return 'all';
    if (preferredPreset !== undefined && preferredPreset !== 'all' && preferredPreset !== 'custom') {
        const preferredRange = rangeForDatePreset(preferredPreset);
        if (filters.from === preferredRange.from && filters.to === preferredRange.to) {
            return preferredPreset;
        }
    }
    for (const preset of PRESET_CHECK_ORDER) {
        const range = rangeForDatePreset(preset);
        if (filters.from === range.from && filters.to === range.to)
            return preset;
    }
    return 'custom';
}
function RefreshIcon({ spinning }) {
    return (_jsx("svg", { width: "13", height: "13", viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "1.5", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", className: spinning ? styles['spinning'] : undefined, children: _jsx("path", { d: "M13.5 8a5.5 5.5 0 1 1-1.35-3.6M13.5 2.5v2.4h-2.4" }) }));
}
/** The filter bar: quick range menu, day-range picker popover, model
 * menu — one row, one popover language. The row's tail link is an action,
 * not a selector: it opens the filter-free pricing overview. */
function FilterBar({ filters, activePreset, projects, providers, models, contextMode, canExport, activeTab, reasonFilter, onReasonFilterChange, onChange, onExportError, onExportNotice, onOpenShare, onCacheSurvival, onPricingTable, t, }) {
    const quickValue = detectDatePreset(filters, activePreset);
    return (_jsxs("div", { className: styles['filters'], children: [_jsx(MenuSelect, { ariaLabel: t('filter.quickRange'), value: quickValue, options: [
                    { value: '1d', label: '1d' },
                    { value: 'yesterday', label: t('filter.yesterday') },
                    { value: 'thisWeek', label: t('filter.thisWeek') },
                    { value: '7d', label: '7d' },
                    { value: 'lastWeek', label: t('filter.lastWeek') },
                    { value: '30d', label: '30d' },
                    { value: 'thisMonth', label: t('filter.thisMonth') },
                    { value: 'lastMonth', label: t('filter.lastMonth') },
                    { value: 'all', label: t('filter.allDates') },
                    { value: 'custom', label: t('filter.custom') },
                ], onChange: value => {
                    // 'custom' is informational: it mirrors the day range and never
                    // rewrites it.
                    if (value === 'custom')
                        return;
                    const preset = value;
                    onChange({ ...filters, ...rangeForDatePreset(preset) }, preset);
                } }), _jsx(DateRangePicker, { from: filters.from, to: filters.to, onChange: next => onChange({ ...filters, ...next }), t: t }), _jsx(MenuSelect, { ariaLabel: t('filter.project'), grow: true, value: filters.project, options: [{ value: '', label: t('filter.allProjects') }, ...projects], onChange: project => onChange({ ...filters, project }, activePreset) }), _jsx(MenuSelect, { ariaLabel: t('filter.provider'), grow: true, value: filters.provider, options: [{ value: '', label: t('filter.allProviders') }, ...providers], onChange: provider => onChange({ ...filters, provider }, activePreset) }), contextMode
                ? (_jsx(MenuSelect, { ariaLabel: t('filter.reason'), grow: true, value: reasonFilter, options: [
                        { value: '', label: t('filter.allReasons') },
                        ...CONTEXT_REASON_OPTIONS.map(reason => ({
                            value: reason,
                            label: t(`globalContext.reasonFilter.${reason}`),
                        })),
                    ], onChange: value => onReasonFilterChange(value) }))
                : (_jsx(MenuSelect, { ariaLabel: t('filter.model'), grow: true, value: filters.model, options: [{ value: '', label: t('filter.allModels') }, ...models.map(model => ({ value: model, label: model }))], onChange: model => onChange({ ...filters, model }, activePreset) })), _jsxs("div", { className: styles['tailActions'], children: [!contextMode && canExport
                        ? (_jsx(ExportMenu, { from: filters.from, to: filters.to, project: filters.project, provider: filters.provider, model: filters.model, ...(activeTab !== undefined ? { activeTab } : {}), onError: onExportError, onNotice: onExportNotice, onOpenShare: onOpenShare, t: t }))
                        : null, _jsx("button", { type: "button", "data-cache-survival-trigger": true, className: styles['pricingLink'], onClick: onCacheSurvival, children: t('cacheOverview.entry') }), _jsx("button", { type: "button", "data-pricing-overview-trigger": true, className: styles['pricingLink'], onClick: onPricingTable, children: t('pricing.table') })] })] }));
}
/**
 * Render the Token Usage section content column. The `t` seat arrives from
 * the registration's `locale:` declaration and follows the active locale.
 * The session jump seats (`sessionListed` / `openSession`) come from the
 * registration's `inject:` — the session table's Ctrl+click affordance
 * reads the controller's list and opens the target session.
 * @param props - the framework-injected translate seat, the optional
 * injected jump seats, and the optional `close` the hosting surface hands
 * in (the settings panel closes itself on a jump; the main page returns
 * to the conversation). Absent `close` just skips the dismiss step.
 * @returns the section, one of loading / error / ready.
 */
export function TokenUsageSection({ t, close, sessionListed, openSession, openPluginSettings, configTarget, variant, contextHealthEnabled, contextHealthFeature, pluginUpdater, }) {
    const [subscribedContextHealth, setSubscribedContextHealth] = useState(() => contextHealthFeature?.getSnapshot() ?? false);
    useEffect(() => {
        if (contextHealthFeature === undefined) {
            setSubscribedContextHealth(false);
            return;
        }
        setSubscribedContextHealth(contextHealthFeature.getSnapshot());
        return contextHealthFeature.subscribe(() => {
            setSubscribedContextHealth(contextHealthFeature.getSnapshot());
        });
    }, [contextHealthFeature]);
    const effectiveContextHealthEnabled = contextHealthEnabled === true || subscribedContextHealth;
    const [configWritable, setConfigWritable] = useState(() => {
        const snap = configTarget?.getSnapshot();
        return snap?.status === 'ready' && snap.writable === true;
    });
    const [excludedCostProviders, setExcludedCostProviders] = useState(() => (normalizeExcludedCostProviders(configTarget?.getSnapshot().value?.excludedCostProviders)));
    useEffect(() => {
        if (configTarget === undefined) {
            setConfigWritable(false);
            setExcludedCostProviders([]);
            return;
        }
        const sync = () => {
            const snap = configTarget.getSnapshot();
            setConfigWritable(snap.status === 'ready' && snap.writable === true);
            setExcludedCostProviders(normalizeExcludedCostProviders(snap.value?.excludedCostProviders));
        };
        sync();
        return configTarget.subscribe(sync);
    }, [configTarget]);
    const writableConfigTarget = configWritable ? configTarget : undefined;
    const rootClass = variant === 'page' ? `${styles['section']} ${styles['pageVariant']}` : styles['section'];
    const rootRef = useRef(null);
    useColorSchemeMirror(rootRef);
    const [toastText, setToastText] = useState(null);
    const [toastSeq, setToastSeq] = useState(0);
    const showToast = useCallback((text) => {
        setToastSeq(previous => previous + 1);
        setToastText(text);
    }, []);
    const onToggleProviderCost = writableConfigTarget === undefined ? undefined : async (providerKey, includeInCost) => {
        const saved = await toggleExcludedCostProvider(writableConfigTarget, providerKey, includeInCost);
        if (!saved)
            showToast(t('card.excludedProviders.saveFailed'));
        return saved;
    };
    const dismissToast = useCallback(() => {
        setToastText(null);
    }, []);
    const handleOpenSession = useCallback((id) => {
        if (!openSession)
            return;
        const result = openSession(id);
        if (result && typeof result === 'object' && 'ok' in result) {
            if (result.ok) {
                close?.();
            }
            else if (result.reason === 'workspaceDeleted') {
                showToast(t('session.workspaceDeleted'));
            }
            return;
        }
        if (result === true) {
            close?.();
        }
    }, [openSession, close, showToast, t]);
    const initialPrefsRef = useRef(null);
    if (initialPrefsRef.current === null) {
        initialPrefsRef.current = loadUiPrefs();
    }
    const initialPrefs = initialPrefsRef.current;
    // Entering the page restores the persisted date preset (default 1d).
    const [datePreset, setDatePreset] = useState(initialPrefs.datePreset);
    const [filters, setFilters] = useState(() => ({
        project: '',
        provider: '',
        model: '',
        ...rangeForDatePreset(initialPrefs.datePreset, initialPrefs.customRange),
    }));
    const [drillOrigin, setDrillOrigin] = useState(null);
    const [trendMode, setTrendModeState] = useState(initialPrefs.trendMode);
    const trendModeRef = useRef(trendMode);
    trendModeRef.current = trendMode;
    const setTrendMode = useCallback((next) => {
        setTrendModeState(next);
        updateUiPrefs({ trendMode: next });
        if (next === 'heatmap') {
            setDrillOrigin(origin => (origin !== null && origin.from === filters.from && origin.to === filters.to ? null : origin));
        }
    }, [filters.from, filters.to]);
    const filtersRef = useRef(filters);
    filtersRef.current = filters;
    const datePresetRef = useRef(datePreset);
    datePresetRef.current = datePreset;
    const handleFilterChange = useCallback((next, presetHint) => {
        setDrillOrigin(null);
        const prev = filtersRef.current;
        const effectiveHint = presetHint !== undefined
            ? presetHint
            : (next.from === prev.from && next.to === prev.to ? datePresetRef.current : undefined);
        setFilters(next);
        const nextPreset = detectDatePreset(next, effectiveHint);
        setDatePreset(nextPreset);
        updateUiPrefs(nextPreset === 'custom'
            ? { datePreset: 'custom', customRange: { from: next.from, to: next.to } }
            : { datePreset: nextPreset, customRange: undefined });
    }, []);
    const handleDrillDay = useCallback((day) => {
        const originMode = trendModeRef.current;
        if (originMode === 'heatmap') {
            setTrendModeState('interval');
        }
        setFilters(previous => {
            if (previous.from === day && previous.to === day) {
                if (originMode === 'heatmap') {
                    setDrillOrigin({ from: previous.from, to: previous.to, trendMode: 'heatmap' });
                }
                return previous;
            }
            setDrillOrigin({ from: previous.from, to: previous.to, trendMode: originMode });
            return { ...previous, from: day, to: day };
        });
    }, []);
    const handleExitDrill = useCallback(() => {
        setDrillOrigin(origin => {
            if (origin !== null) {
                setFilters(previous => ({ ...previous, from: origin.from, to: origin.to }));
                if (origin.trendMode === 'heatmap') {
                    setTrendModeState('heatmap');
                }
            }
            return null;
        });
    }, []);
    const [contextReason, setContextReason] = useState('');
    // The detail-table block's mode and sorts: pure presentation state
    // restored from UI preferences (never refetches on switch).
    const [detailMode, setDetailModeState] = useState(initialPrefs.detailMode);
    const setDetailMode = useCallback((next) => {
        setDetailModeState(next);
        updateUiPrefs({ detailMode: next });
    }, []);
    const [pageView, setPageViewState] = useState(initialPrefs.pageView);
    const setPageView = useCallback((next) => {
        setPageViewState(next);
        updateUiPrefs({ pageView: next });
    }, []);
    const [projectSort, setProjectSortState] = useState(initialPrefs.projectSort);
    const setProjectSort = useCallback((next) => {
        setProjectSortState(next);
        if (next === 'tokens' || next === 'cost')
            updateUiPrefs({ projectSort: next });
    }, []);
    const [modelSort, setModelSortState] = useState(initialPrefs.modelSort);
    const setModelSort = useCallback((next) => {
        setModelSortState(next);
        if (next === 'tokens' || next === 'cost')
            updateUiPrefs({ modelSort: next });
    }, []);
    // The models' performance view — a content switch next to the sort
    // control (shared by the page card and the panel tab, like the sorts).
    const [modelPerfView, setModelPerfViewState] = useState(initialPrefs.modelPerfView);
    const setModelPerfView = useCallback((next) => {
        setModelPerfViewState(next);
        updateUiPrefs({ modelPerfView: next });
    }, []);
    // The performance view's speed metric (total = first-token wait included,
    // decode = pure post-TTFT speed). Defaults to total; persisted with the prefs.
    const [modelPerfSpeedMode, setModelPerfSpeedModeState] = useState(initialPrefs.modelPerfSpeedMode);
    const setModelPerfSpeedMode = useCallback((next) => {
        setModelPerfSpeedModeState(next);
        updateUiPrefs({ modelPerfSpeedMode: next });
    }, []);
    const [providerSort, setProviderSortState] = useState(initialPrefs.providerSort);
    const setProviderSort = useCallback((next) => {
        setProviderSortState(next);
        if (next === 'tokens' || next === 'cost')
            updateUiPrefs({ providerSort: next });
    }, []);
    const [sessionSort, setSessionSortState] = useState(initialPrefs.sessionSort);
    const setSessionSort = useCallback((next) => {
        setSessionSortState(next);
        updateUiPrefs({ sessionSort: next });
    }, []);
    const [sessionOnlyAbnormal, setSessionOnlyAbnormal] = useState(false);
    // Ctrl+click on a model row toggles the model filter to just that model
    // (a single pick — clicking the filtered model again clears it).
    const handleToggleModel = useCallback((model) => {
        setFilters(previous => ({ ...previous, model: previous.model === model ? '' : model }));
    }, []);
    // Ctrl+click or row action button on a provider row toggles the provider filter.
    const handleToggleProvider = useCallback((provider) => {
        setFilters(previous => ({ ...previous, provider: previous.provider === provider ? '' : provider }));
    }, []);
    // The overhead pill's destination: the page scrolls to (and flashes) the
    // dashboard's overhead card; the panel switches to the overhead tab.
    const overheadCardRef = useRef(null);
    const [overheadFlash, setOverheadFlash] = useState(false);
    const flashTimer = useRef(undefined);
    useEffect(() => () => {
        window.clearTimeout(flashTimer.current);
    }, []);
    const activateOverhead = useCallback(() => {
        if (variant === 'page') {
            overheadCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            setOverheadFlash(true);
            window.clearTimeout(flashTimer.current);
            flashTimer.current = window.setTimeout(() => setOverheadFlash(false), 1200);
        }
        else {
            setDetailMode('aux');
        }
    }, [variant]);
    const handleOpenPluginSettings = useCallback(() => {
        if (openPluginSettings !== undefined) {
            openPluginSettings();
            if (variant !== 'page')
                close?.();
            return;
        }
        showToast(t('globalContext.goScanHint'));
    }, [openPluginSettings, variant, close, showToast, t]);
    const openPluginSettingsAction = openPluginSettings === undefined ? undefined : handleOpenPluginSettings;
    const [models, setModels] = useState([]);
    const [projects, setProjects] = useState([]);
    const [providers, setProviders] = useState([]);
    // The model whose pricing dialog is open (null = none). Refetched
    // summaries keep the dialog's rules in sync with the latest pricing.
    const [detailModel, setDetailModel] = useState(null);
    // The pricing-overview dialog (opened by the filter row's tail link).
    // `usedSnapshot` is taken at open time: the modal's backdrop covers the
    // filter row, so the filters cannot change while it is open and the
    // snapshot stays stable for the whole dialog session. The link renders
    // only in the ready branch, so the summary is always at hand here.
    const [pricingTableOpen, setPricingTableOpen] = useState(false);
    const [cacheSurvivalOpen, setCacheSurvivalOpen] = useState(false);
    const [usedSnapshot, setUsedSnapshot] = useState(() => new Set());
    const annualWindow = useMemo(() => (variant === 'page' ? resolveAnnualWindow() : { active: false, year: null, preview: false }), [variant]);
    const annualYear = annualWindow.active ? annualWindow.year : null;
    const [shareModalOpen, setShareModalOpen] = useState(false);
    const [annualModalOpen, setAnnualModalOpen] = useState(false);
    const [annualIncludeExcluded, setAnnualIncludeExcluded] = useState(false);
    const [annualPayload, setAnnualPayload] = useState(null);
    const [annualLoading, setAnnualLoading] = useState(false);
    const [annualError, setAnnualError] = useState(null);
    const [annualRetryToken, setAnnualRetryToken] = useState(0);
    const [annualUnseen, setAnnualUnseen] = useState(() => (annualYear !== null ? !isAnnualReportSeen(annualYear) : false));
    const [retryToken, setRetryToken] = useState(0);
    const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
    const [refreshing, setRefreshing] = useState(false);
    const activeFetchId = useRef(0);
    const lastSummary = useRef(null);
    const retry = useCallback(() => { setRetryToken(previous => previous + 1); }, []);
    const handleManualRefresh = useCallback(() => {
        if (drillOrigin === null && datePreset !== 'all' && datePreset !== 'custom') {
            const fresh = rangeForDatePreset(datePreset);
            setFilters(previous => (previous.from === fresh.from && previous.to === fresh.to
                ? previous
                : { ...previous, from: fresh.from, to: fresh.to }));
        }
        setRetryToken(previous => previous + 1);
    }, [drillOrigin, datePreset]);
    usePricingAssociationRefresh(retry);
    useEffect(() => {
        if (effectiveContextHealthEnabled)
            return;
        if (pageView === 'context')
            setPageViewState('usage');
        if (contextReason !== '')
            setContextReason('');
        if (sessionOnlyAbnormal)
            setSessionOnlyAbnormal(false);
        if (sessionSort === 'loss')
            setSessionSortState('cost');
    }, [effectiveContextHealthEnabled, pageView, contextReason, sessionOnlyAbnormal, sessionSort]);
    const showContextPage = effectiveContextHealthEnabled && variant === 'page' && pageView === 'context';
    const showQuotaPage = variant === 'page' && pageView === 'quota';
    // Context Analysis evaluates whole sessions (including mid-session model
    // switches), so it intentionally omits any model filter from the stats query.
    const activePreset = detectDatePreset(filters, datePreset);
    const isDateDrilled = drillOrigin !== null && (drillOrigin.from !== filters.from || drillOrigin.to !== filters.to);
    const compareMode = !isDateDrilled ? compareModeForPreset(activePreset) : undefined;
    const request = buildWholeRequest(filters, !showContextPage, compareMode);
    const lastValidRequestRef = useRef(request ?? { intent: 'whole' });
    if (request !== null)
        lastValidRequestRef.current = request;
    const activeRequest = request ?? lastValidRequestRef.current;
    const activeQueryKey = statsQueryUrl(activeRequest);
    // Cache settled responses across Usage <-> Context Health tab switches only
    // while the user's filter selection, refresh generation, and feature toggle
    // remain unchanged (Context Health omits `model` to evaluate whole sessions).
    const filterCacheKey = JSON.stringify([filters.from, filters.to, compareMode ?? '', filters.project, filters.provider, filters.model]);
    const queryCacheRef = useRef({ filterKey: filterCacheKey, retryToken, healthEnabled: effectiveContextHealthEnabled, entries: new Map() });
    if (queryCacheRef.current.filterKey !== filterCacheKey
        || queryCacheRef.current.retryToken !== retryToken
        || queryCacheRef.current.healthEnabled !== effectiveContextHealthEnabled) {
        queryCacheRef.current = {
            filterKey: filterCacheKey,
            retryToken,
            healthEnabled: effectiveContextHealthEnabled,
            entries: new Map(),
        };
    }
    const [state] = useAsyncResource(async (signal) => {
        const cached = queryCacheRef.current.entries.get(activeQueryKey);
        const cacheHasNeededOverview = !showContextPage
            || !effectiveContextHealthEnabled
            || cached?.summary.contextHealthOverview !== undefined
            || cached?.fetchedForContext === true;
        if (cached !== undefined && cacheHasNeededOverview) {
            setLastUpdatedAt(cached.updatedAt);
            setRefreshing(false);
            return cached.summary;
        }
        const fetchId = ++activeFetchId.current;
        setRefreshing(true);
        try {
            const summary = await fetchStats(activeRequest, { signal });
            if (!signal.aborted && activeFetchId.current === fetchId) {
                const updatedAt = Date.now();
                const cache = queryCacheRef.current.entries;
                if (cache.has(activeQueryKey))
                    cache.delete(activeQueryKey);
                cache.set(activeQueryKey, { summary, updatedAt, fetchedForContext: showContextPage });
                while (cache.size > 4) {
                    const oldestKey = cache.keys().next().value;
                    if (oldestKey === undefined)
                        break;
                    cache.delete(oldestKey);
                }
                setLastUpdatedAt(updatedAt);
            }
            return summary;
        }
        finally {
            if (!signal.aborted && activeFetchId.current === fetchId) {
                setRefreshing(false);
            }
        }
    }, [activeQueryKey, retryToken, effectiveContextHealthEnabled], { silentAfterFirst: true, retryToken, scopeKey: activeQueryKey });
    useEffect(() => {
        if (variant !== 'page' || annualYear === null) {
            setAnnualPayload(null);
            setAnnualLoading(false);
            setAnnualError(null);
            return;
        }
        const controller = new AbortController();
        setAnnualLoading(true);
        setAnnualError(null);
        void fetchAnnualReport({ year: annualYear, includeExcluded: annualIncludeExcluded }, { signal: controller.signal })
            .then(payload => {
            if (controller.signal.aborted)
                return;
            setAnnualPayload(payload);
            setAnnualError(null);
        })
            .catch(error => {
            if (controller.signal.aborted)
                return;
            setAnnualError(error instanceof Error ? error.message : String(error));
        })
            .finally(() => {
            if (!controller.signal.aborted)
                setAnnualLoading(false);
        });
        return () => { controller.abort(); };
    }, [variant, annualYear, annualIncludeExcluded, annualRetryToken, retryToken]);
    const handleOpenAnnualReport = useCallback(() => {
        if (annualYear === null)
            return;
        markAnnualReportSeen(annualYear);
        setAnnualUnseen(false);
        setAnnualModalOpen(true);
    }, [annualYear]);
    const handleCloseAnnualReport = useCallback(() => {
        setAnnualModalOpen(false);
        setAnnualIncludeExcluded(false);
    }, []);
    const handleRetryAnnualReport = useCallback(() => {
        setAnnualRetryToken(previous => previous + 1);
    }, []);
    // While every model is shown, keep the option list from collapsing to
    // the filtered selection. The side effect runs when the ready-state
    // summary lands, not on every render.
    useEffect(() => {
        if (state.status !== 'ready')
            return;
        if (filters.model !== '')
            return;
        const next = state.value.byModel.map(row => row.model);
        if (next.length === models.length && next.every((m, i) => m === models[i]))
            return;
        setModels(next);
    }, [state, filters.model, models]);
    // Keep provider selector options stable while one provider is selected.
    // Prefer the server's pre-provider-filter `availableProviders` list when
    // available; fall back to `byProvider` when unfiltered on older hosts.
    useEffect(() => {
        if (state.status !== 'ready')
            return;
        const { availableProviders, byProvider, providerNames } = state.value;
        let next;
        if (availableProviders !== undefined) {
            next = availableProviders.map(item => ({
                value: item.id,
                label: item.id === MISSING_PROVIDER_KEY
                    ? t('byProvider.unattributed')
                    : localizedProviderLabel(item.id, item.name ?? providerNames?.[item.id], t),
            }));
        }
        else if (filters.provider === '') {
            const sorted = [...(byProvider ?? [])].sort((left, right) => (left.provider === '' ? 1 : 0) - (right.provider === '' ? 1 : 0)
                || (right.totals.inputTokens + right.totals.outputTokens + right.totals.cacheReadTokens + right.totals.cacheWriteTokens)
                    - (left.totals.inputTokens + left.totals.outputTokens + left.totals.cacheReadTokens + left.totals.cacheWriteTokens)
                || right.totals.requests - left.totals.requests
                || left.provider.localeCompare(right.provider));
            next = sorted.map(row => ({
                value: row.provider === '' ? MISSING_PROVIDER_KEY : row.provider,
                label: row.provider === ''
                    ? t('byProvider.unattributed')
                    : localizedProviderLabel(row.provider, providerNames?.[row.provider], t),
            }));
        }
        else {
            return;
        }
        if (next.length === providers.length
            && next.every((item, i) => item.value === providers[i]?.value && item.label === providers[i]?.label))
            return;
        setProviders(next);
    }, [state, filters.provider, providers, t]);
    // Keep project selector options stable while one project is selected.
    useEffect(() => {
        if (state.status !== 'ready')
            return;
        if (filters.project !== '')
            return;
        const rows = state.value.projectRows ?? projectRowsOf(state.value.sessionRows ?? []);
        const next = rows.map(row => ({
            value: row.name === '' ? UNTITLED_PROJECT_KEY : row.name,
            label: row.name === '' ? t('session.untitledDir') : row.name,
        }));
        if (next.length === projects.length
            && next.every((item, i) => item.value === projects[i]?.value && item.label === projects[i]?.label))
            return;
        setProjects(next);
    }, [state, filters.project, projects, t]);
    if (state.status === 'ready')
        lastSummary.current = state.value;
    const retainedView = lastSummary.current !== null ? currencyViewOf(lastSummary.current) : { symbol: '￥', rate: 1 };
    const pricingOverview = pricingTableOpen ? _jsx(PricingOverviewDialog, { usedModels: usedSnapshot, view: retainedView, onClose: () => setPricingTableOpen(false), t: t }) : null;
    const cacheSurvivalDialog = cacheSurvivalOpen
        ? _jsx(CacheSurvivalDialog, { onClose: () => setCacheSurvivalOpen(false), t: t })
        : null;
    const pageHeader = variant === 'page'
        ? (_jsxs("div", { className: styles['pageHeaderRow'], children: [_jsxs("div", { className: styles['pageViewTabs'], role: "tablist", "aria-label": t('page.viewSwitch.label'), children: [_jsx("button", { type: "button", role: "tab", "aria-selected": pageView === 'usage', className: pageView === 'usage' ? `${styles['pageViewTab']} ${styles['pageViewTabActive']}` : styles['pageViewTab'], onClick: () => setPageView('usage'), children: t('nav.label') }), effectiveContextHealthEnabled && (_jsx("button", { type: "button", role: "tab", "aria-selected": pageView === 'context', className: pageView === 'context' ? `${styles['pageViewTab']} ${styles['pageViewTabActive']}` : styles['pageViewTab'], onClick: () => setPageView('context'), children: t('page.view.context') })), _jsx("button", { type: "button", role: "tab", "aria-selected": pageView === 'quota', className: pageView === 'quota' ? `${styles['pageViewTab']} ${styles['pageViewTabActive']}` : styles['pageViewTab'], onClick: () => setPageView('quota'), children: t('page.view.quota') })] }), (pluginUpdater !== undefined || (annualYear !== null && annualPayload !== null && annualPayload.hasData)) && (_jsxs("div", { className: styles['pageHeaderActions'], children: [pluginUpdater !== undefined && _jsx(UpdateBadge, { t: t, updater: pluginUpdater }), annualYear !== null && annualPayload !== null && annualPayload.hasData && (_jsx(AnnualReportButton, { year: annualYear, label: t('annual.entry.label', { year: String(annualYear) }), tooltip: t('annual.entry.tooltip', { year: String(annualYear) }), unseen: annualUnseen, loading: annualLoading, onClick: handleOpenAnnualReport }))] }))] }))
        : pluginUpdater !== undefined
            ? (_jsxs("div", { className: styles['head'], children: [_jsx("h2", { className: styles['title'], children: t('nav.label') }), _jsx(UpdateBadge, { t: t, updater: pluginUpdater })] }))
            : _jsx("h2", { className: styles['title'], children: t('nav.label') });
    const annualModal = variant === 'page' && annualModalOpen && annualYear !== null
        ? (_jsx(AnnualReportModal, { year: annualYear, payload: annualPayload, loading: annualLoading && annualPayload === null, refreshing: annualLoading && annualPayload !== null, includeExcluded: annualIncludeExcluded, onToggleIncludeExcluded: setAnnualIncludeExcluded, error: annualPayload === null ? annualError : null, onRetry: handleRetryAnnualReport, onClose: handleCloseAnnualReport, t: t }))
        : null;
    const toastNode = toastText !== null
        ? (_jsx(Toast, { text: toastText, icon: _jsx(IconWarningOutlineRegular, {}), onDone: dismissToast }, toastSeq))
        : null;
    if (showQuotaPage) {
        return (_jsx("div", { ref: rootRef, className: rootClass, children: _jsxs(PricingAssociationProvider, { resolutions: lastSummary.current?.modelResolutions, feedVersion: lastSummary.current?.feedVersion, view: retainedView, t: t, children: [pricingOverview, cacheSurvivalDialog, pageHeader, _jsx(GlobalQuotaPanel, { openPluginSettings: openPluginSettingsAction, excludedCostProviders: excludedCostProviders, onToggleProviderCosts: writableConfigTarget === undefined ? undefined : (providerKeys, includeInCost) => (toggleExcludedCostProviders(writableConfigTarget, providerKeys, includeInCost)), t: t }), annualModal, toastNode] }) }));
    }
    if (state.status === 'loading') {
        return (_jsx("div", { ref: rootRef, className: rootClass, children: _jsxs(PricingAssociationProvider, { resolutions: lastSummary.current?.modelResolutions, feedVersion: lastSummary.current?.feedVersion, view: retainedView, t: t, children: [pricingOverview, cacheSurvivalDialog, pageHeader, _jsx("p", { className: styles['muted'], children: t('loading') }), annualModal, toastNode] }) }));
    }
    if (state.status === 'error') {
        return (_jsx("div", { ref: rootRef, className: rootClass, children: _jsxs(PricingAssociationProvider, { resolutions: lastSummary.current?.modelResolutions, feedVersion: lastSummary.current?.feedVersion, view: retainedView, t: t, children: [pricingOverview, cacheSurvivalDialog, variant === 'page'
                        ? (_jsxs(_Fragment, { children: [pageHeader, _jsxs("div", { className: styles['head'], children: [_jsx("p", { className: styles['error'], children: t('loadFailed', { message: state.message }) }), _jsx("button", { type: "button", className: styles['button'], onClick: retry, children: t('retry') })] })] }))
                        : (_jsxs(_Fragment, { children: [_jsxs("div", { className: styles['head'], children: [_jsx("h2", { className: styles['title'], children: t('nav.label') }), _jsx("button", { type: "button", className: styles['button'], onClick: retry, children: t('retry') })] }), _jsx("p", { className: styles['error'], children: t('loadFailed', { message: state.message }) })] })), annualModal, toastNode] }) }));
    }
    const { total } = state.value;
    const view = currencyViewOf(state.value);
    // New hosts aggregate before the session top-N cut. Older payloads retain
    // the former client-side fold as a compatibility fallback only.
    const projectRows = state.value.projectRows ?? projectRowsOf(state.value.sessionRows ?? []);
    // Total auxiliary (bypass) calls — completed requests plus recorded
    // failures (e.g. CONTENT_REFUSED): the runtime-overhead tab is part of the
    // detail switch whenever any dimension has rows (or overhead calls exist),
    // and the tab content renders its own empty hint when this stays 0 (or an
    // older host payload carries no auxiliary layer at all).
    const auxRequests = state.value.aux !== undefined ? auxCallCount(state.value.aux.total) : 0;
    const webCalls = state.value.web?.calls ?? 0;
    // Merge daily peak slots across models actually used in the active window so
    // single-day 24h charts highlight peak hours only for peak-priced workloads.
    // Prefer server-resolved `activePeakSlots` (provider + model override aware);
    // fall back to client-side pricing table lookup only for older host payloads.
    const activePeakSlots = [];
    if (state.value.costState === 'ready') {
        if (state.value.activePeakSlots !== undefined) {
            activePeakSlots.push(...state.value.activePeakSlots);
        }
        else {
            const nowMs = Date.now();
            for (const row of state.value.byModel) {
                if (row.allCostExcluded === true)
                    continue;
                const rules = state.value.pricing[row.model];
                if (rules === undefined)
                    continue;
                const schedule = activePeakScheduleOf(row.model, rules, nowMs);
                if (schedule !== undefined)
                    activePeakSlots.push(...schedule.slots);
            }
        }
    }
    return (_jsx("div", { ref: rootRef, className: rootClass, children: _jsxs(PricingAssociationProvider, { resolutions: state.value.modelResolutions, feedVersion: state.value.feedVersion, view: view, t: t, children: [pricingOverview, cacheSurvivalDialog, pageHeader, _jsxs("div", { className: styles['metaRow'], children: [_jsx("p", { className: styles['muted'], children: t('dataDir', { path: state.value.dataDir }) }), _jsxs("div", { className: styles['metaActions'], children: [lastUpdatedAt !== null && (_jsx("span", { className: styles['updated'], children: t('stats.updatedAt', { time: formatQuotaClock(lastUpdatedAt) }) })), _jsxs("button", { type: "button", className: styles['refreshBtn'], disabled: refreshing, "aria-label": refreshing ? t('stats.refreshing') : t('stats.refresh'), onClick: handleManualRefresh, children: [_jsx(RefreshIcon, { spinning: refreshing }), _jsx("span", { children: refreshing ? t('stats.refreshing') : t('stats.refresh') })] })] })] }), _jsx(FilterBar, { filters: filters, activePreset: datePreset, projects: projects, providers: providers, models: models, contextMode: showContextPage, canExport: total.requests > 0 || (total.failures ?? 0) > 0, ...(variant !== 'page' && detailMode !== 'aux' ? { activeTab: detailMode } : {}), reasonFilter: contextReason, onReasonFilterChange: setContextReason, onChange: handleFilterChange, onExportError: showToast, onExportNotice: showToast, onOpenShare: () => setShareModalOpen(true), onCacheSurvival: () => setCacheSurvivalOpen(true), onPricingTable: () => {
                        setUsedSnapshot(new Set(state.value.byModel.map(row => row.model)));
                        setPricingTableOpen(true);
                    }, t: t }), showContextPage
                    ? (_jsx("section", { className: styles['contextPagePanel'], "data-page-view": "context", children: _jsx(GlobalContextHealthPanel, { fullPage: true, reasonFilter: contextReason, onReasonFilterChange: setContextReason, overview: state.value.contextHealthOverview, t: t, ...sessionListed !== undefined && openSession !== undefined
                                ? { sessionListed, onSessionOpen: handleOpenSession }
                                : {}, onOpenPluginSettings: handleOpenPluginSettings }) }))
                    : total.requests === 0 && (total.failures ?? 0) === 0
                        ? (
                        // One hint covers both an empty log and an empty filtered window:
                        // the page opens on today (1d), so the two are indistinguishable
                        // from the filtered response alone. The pricing block follows the
                        // filter selection, so an empty selection renders none of it.
                        _jsxs(_Fragment, { children: [state.value.budget !== undefined
                                    ? _jsx(BudgetBar, { budget: state.value.budget, onOpenSettings: openPluginSettingsAction, t: t })
                                    : null, _jsx("p", { className: styles['empty'], children: t('empty') })] }))
                        : (_jsxs(_Fragment, { children: [_jsx(OverviewBoard, { total: total, totalCost: state.value.totalCost, excludedCost: state.value.excludedCost, excludedProviderCount: state.value.excludedProviderCount, bucketCosts: state.value.bucketCosts, peakBreakdown: state.value.peakBreakdown, ...(activePeakSlots.length > 0 ? { peakSlots: activePeakSlots } : {}), costState: state.value.costState, pricingUnavailableReason: state.value.pricingUnavailableReason, associationStorageError: state.value.associationStorageError, customPricingStorageError: state.value.customPricingStorageError, cloudCoveredCustomPrices: state.value.cloudCoveredCustomPrices, aux: state.value.aux, byDay: state.value.byDay, byHour: state.value.byHour, heatmapDays: state.value.heatmapDays, heatmapEndDay: state.value.heatmapEndDay, periodComparison: state.value.periodComparison, trendMode: trendMode, onTrendModeChange: setTrendMode, from: filters.from, to: filters.to, onOverheadActivate: activateOverhead, onDrillDay: handleDrillDay, canExitDrill: drillOrigin !== null, onExitDrill: handleExitDrill, ...variant === 'page' ? {} : { compact: true }, view: view, budget: state.value.budget, onOpenSettings: openPluginSettingsAction, t: t }), variant === 'page'
                                    ? (
                                    // The main page's dashboard: the five cards, no dimension
                                    // switch — everything is on show at once.
                                    _jsx(DashboardCards, { projectRows: projectRows, modelRows: state.value.byModel, sessionRows: state.value.sessionRows ?? [], projectSort: projectSort, onProjectSortChange: setProjectSort, modelSort: modelSort, onModelSortChange: setModelSort, modelPerfView: modelPerfView, onModelPerfToggle: setModelPerfView, modelPerfSpeedMode: modelPerfSpeedMode, onModelPerfSpeedModeChange: setModelPerfSpeedMode, providerRows: state.value.byProvider ?? [], providerNames: state.value.providerNames, providerCostMultipliers: state.value.providerCostMultipliers, selectedProvider: filters.provider, onToggleProvider: handleToggleProvider, providerSort: providerSort, onProviderSortChange: setProviderSort, modelResolutions: state.value.modelResolutions, sessionSort: sessionSort, onSessionSortChange: setSessionSort, sessionOnlyAbnormal: sessionOnlyAbnormal, onSessionOnlyAbnormalChange: setSessionOnlyAbnormal, contextHealthEnabled: effectiveContextHealthEnabled, aux: state.value.aux, web: state.value.web, activity: state.value.activity, pricing: state.value.pricing, costState: state.value.costState, view: view, t: t, ...sessionListed !== undefined && openSession !== undefined
                                            ? { sessionListed, onSessionOpen: handleOpenSession }
                                            : {}, onToggleModel: handleToggleModel, onModelName: setDetailModel, unpricedModels: state.value.unpricedModels, onToggleProviderCost: onToggleProviderCost, onOpenSettings: openPluginSettingsAction, overheadCardRef: overheadCardRef, overheadFlash: overheadFlash }))
                                    : state.value.byModel.length > 0 || (state.value.sessionRows?.length ?? 0) > 0 || auxRequests > 0 || webCalls > 0
                                        ? (_jsxs("section", { className: `${surface['surface']} ${styles['detailPanel']}`, children: [_jsxs("div", { className: styles['detailToolbar'], children: [_jsx("div", { className: styles['segmented'], role: "group", "aria-label": t('detail.switch.label'), children: DETAIL_MODES.map(mode => (_jsx("button", { type: "button", className: detailMode === mode ? `${styles['segBtn']} ${styles['segActive']}` : styles['segBtn'], "aria-pressed": detailMode === mode, onClick: () => setDetailMode(mode), children: t(detailLabelOf(mode)) }, mode))) }), detailMode !== 'aux' && (_jsxs("div", { className: styles['sortRow'], children: [detailMode === 'model' && modelPerfView
                                                                    ? (_jsxs(_Fragment, { children: [_jsx(PerfSpeedControl, { compact: true, value: modelPerfSpeedMode, onChange: setModelPerfSpeedMode, t: t }), _jsx(PerfSpeedHint, { t: t })] }))
                                                                    : (_jsx(RowSortControl, { compact: true, value: detailMode === 'project' ? projectSort : detailMode === 'model' ? modelSort : detailMode === 'provider' ? providerSort : sessionSort, options: detailMode === 'project' ? PROJECT_SORT : detailMode === 'model' ? MODEL_SORT : detailMode === 'provider' ? PROVIDER_SORT : SESSION_SORT, onChange: detailMode === 'project' ? setProjectSort : detailMode === 'model' ? setModelSort : detailMode === 'provider' ? setProviderSort : setSessionSort, ariaLabel: t(detailLabelOf(detailMode)), t: t })), detailMode === 'model' && _jsx(PerfToggle, { compact: true, pressed: modelPerfView, onToggle: setModelPerfView, t: t }), detailMode === 'provider' && openPluginSettingsAction !== undefined && (_jsx("button", { type: "button", className: styles['allSettingsBtn'], onClick: openPluginSettingsAction, children: t('providerCost.allSettings') }))] }))] }), _jsx("div", { className: styles['detailBody'], children: detailMode === 'aux'
                                                        ? _jsx(OverheadRows, { aux: state.value.aux, web: state.value.web, costState: state.value.costState, view: view, t: t })
                                                        : _jsx(UsageRows, { kind: detailMode, projectRows: projectRows, modelRows: state.value.byModel, sessionRows: state.value.sessionRows ?? [], providerRows: state.value.byProvider ?? [], providerNames: state.value.providerNames, providerCostMultipliers: state.value.providerCostMultipliers, selectedProvider: filters.provider, onToggleProvider: handleToggleProvider, modelResolutions: state.value.modelResolutions, sort: detailMode === 'project' ? projectSort : detailMode === 'model' ? modelSort : detailMode === 'provider' ? providerSort : sessionSort, perfView: detailMode === 'model' && modelPerfView, perfSpeedMode: modelPerfSpeedMode, pricing: state.value.pricing, costState: state.value.costState, view: view, t: t, onToggleModel: handleToggleModel, onModelName: setDetailModel, unpricedModels: state.value.unpricedModels, onToggleProviderCost: onToggleProviderCost, ...sessionListed !== undefined && openSession !== undefined
                                                                ? { sessionListed, onSessionOpen: handleOpenSession }
                                                                : {} }, detailMode) })] }))
                                        : null, detailModel !== null && state.value.pricing[detailModel] !== undefined
                                    ? (_jsx(PricingDialog, { model: detailModel, rules: state.value.pricing[detailModel], view: view, onClose: () => setDetailModel(null), t: t }))
                                    : null] })), shareModalOpen && (_jsx(BillShareModal, { initialFrom: filters.from, initialTo: filters.to, project: filters.project, provider: filters.provider, model: filters.model, projectLabel: projects.find(item => item.value === filters.project)?.label, providerLabel: providers.find(item => item.value === filters.provider)?.label, view: view, onClose: () => setShareModalOpen(false), t: t })), annualModal, toastNode] }) }));
}
//# sourceMappingURL=TokenUsageSection.js.map