import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useCallback, useEffect, useRef, useState } from 'react';
import { IconChevronDownOutlineMedium } from '@deepseek-ai/dsh-client-ui-primitives';
import { BUDGET_WARN_RATIO_DEFAULT, FULL_SYNC_PATH, PRICING_SYNC_PATH, QUOTA_CUSTOM_CONFIG_PATH, REQUEST_POOL_LIMIT, REQUEST_POOL_LIMIT_MAX, REQUEST_POOL_LIMIT_MIN, } from "../wire.js";
import { CustomQuotaDialog, formatCustomQuotaSummary } from "./CustomQuotaDialog.js";
import { ExcludedProvidersDialog, formatProviderCostSummary } from "./ExcludedProvidersDialog.js";
import { HoverHint } from "./HoverHint.js";
import { MenuSelect } from "./MenuSelect.js";
import { PeakRulesDialog, summarizePeakRules } from "./PeakRulesDialog.js";
import { ProactiveAlertsDialog, summarizeAlerts } from "./ProactiveAlertsDialog.js";
import { ProviderBudgetDialog } from "./ProviderBudgetDialog.js";
import { pricingTableChanged } from "./pricing-associations.js";
import css from './TokenUsageCard.module.css';
/** Public issues list. Viewing does not require a GitHub login; opening a new issue still does. */
const CONTEXT_HEALTH_ISSUE_URL = 'https://github.com/LaoYueHanNi/dsh-token-usage/issues';
function SettingHint({ label, ariaLabel }) {
    return (_jsx(HoverHint, { label: label, side: "top", align: "start", maxWidth: 560, children: _jsx("span", { className: css.helpBadge, tabIndex: 0, role: "note", "aria-label": ariaLabel, onClick: event => {
                event.preventDefault();
                event.stopPropagation();
            }, children: "?" }) }));
}
/**
 * Render the token-usage settings card.
 * @param props - locale copy, the card snapshot, and its form actions.
 * @returns the card, or nothing when the namespace is unavailable.
 */
export function TokenUsageCard(props) {
    const [open, setOpen] = useState(props.view === 'page');
    const [picking, setPicking] = useState(false);
    const [providersDialogOpen, setProvidersDialogOpen] = useState(false);
    const [customQuotaDialogOpen, setCustomQuotaDialogOpen] = useState(false);
    const [customQuotaSummary, setCustomQuotaSummary] = useState(null);
    const [peakRulesDialogOpen, setPeakRulesDialogOpen] = useState(false);
    const [providerBudgetDialogOpen, setProviderBudgetDialogOpen] = useState(false);
    const [alertsDialogOpen, setAlertsDialogOpen] = useState(false);
    const { t } = props;
    const state = props.useTokenUsageCard(snapshot => snapshot);
    useEffect(() => {
        if (!open || !state.available)
            return;
        let cancelled = false;
        const loadSummary = async () => {
            try {
                const response = await fetch(QUOTA_CUSTOM_CONFIG_PATH, {
                    headers: { accept: 'application/json' },
                    cache: 'no-store',
                });
                if (!response.ok)
                    return;
                const data = (await response.json());
                if (!cancelled && (data.status === 'ok' || data.status === 'disabled')) {
                    setCustomQuotaSummary(data);
                }
            }
            catch {
                // Ignore when quota sub-component route is absent in minimal/test environments.
            }
        };
        void loadSummary();
        return () => { cancelled = true; };
    }, [open, state.available]);
    // Discard unstaged changes when navigating away from the page.
    const discardRef = useRef(props.discard);
    discardRef.current = props.discard;
    useEffect(() => () => { discardRef.current(); }, []);
    // Track the last committed pricingRegion so an unsaved region switch draft
    // can surface a gentle notice inside the budget management dialog.
    const committedRegionRef = useRef(state.fields.pricingRegion);
    if (state.available && !state.textDirty) {
        committedRegionRef.current = state.fields.pricingRegion;
    }
    const regionDraftPending = state.available && state.textDirty && state.fields.pricingRegion !== committedRegionRef.current;
    if (!state.available)
        return null;
    if (props.view === 'summary') {
        return _jsx("span", { className: css.description, children: t('card.description') });
    }
    const migrating = state.migration !== undefined;
    const lockInput = !state.writable || migrating;
    const lockHealthInput = !state.contextHealthWritable || migrating;
    const contextHealthChecked = state.contextHealthDraft ?? state.contextHealthEnabled;
    const activeCompactionChecked = state.activeCompactionDraft ?? state.activeCompactionEnabled;
    const lockActiveCompaction = lockHealthInput || !contextHealthChecked;
    const imageCompressionChecked = state.imageCompressionEnabledDraft ?? state.imageCompressionEnabled;
    const imageCompressionPreset = state.imageCompressionPresetDraft ?? state.imageCompressionPreset;
    const lockDiscard = !state.dirty || state.saving || migrating;
    const lockSave = lockDiscard || state.requestPoolLimitInvalid || state.budget.invalid;
    const budgetCurrency = state.budget.currency;
    const budgetSymbol = budgetCurrency === 'USD' ? '$' : '￥';
    const budgetCurrencyKey = budgetCurrency === 'USD' ? 'usd' : 'cny';
    const warnPctDefault = Math.round(BUDGET_WARN_RATIO_DEFAULT * 100);
    /**
     * Open the shell's native folder dialog and stage the chosen path — the
     * same picker the workspace flows use, driven through the injected
     * workspace service. A dismissal leaves the staged draft exactly as it
     * was; the text input stays the fallback either way.
     */
    const browse = async () => {
        if (picking || lockInput)
            return;
        setPicking(true);
        try {
            const picked = await props.pickDirectory();
            if (picked !== null && picked !== '')
                props.editField('path', picked);
        }
        catch (_pickFailure) {
            // Leave the draft untouched; typing the path remains available.
        }
        finally {
            setPicking(false);
        }
    };
    // Manual full-sync state, polled from the host route while a scan runs.
    // The default `idle` matches the host's default; a card opening with a
    // terminal `done` / `failed` keeps it on screen until the next click.
    const [fullSync, setFullSync] = useState({ status: 'idle' });
    const fullSyncRunning = fullSync.status === 'running';
    /**
     * Fetch the current full-sync status from the host. A transport failure
     * keeps the previous view (a transient miss never blanks the bar).
     */
    const fetchFullSync = useCallback(async () => {
        try {
            const response = await fetch(FULL_SYNC_PATH, { headers: { accept: 'application/json' } });
            if (!response.ok)
                return null;
            const body = (await response.json());
            // Trust nothing that does not match the typed shape — a host running an
            // older build may answer a different status set.
            if (body.status === 'idle')
                return { status: 'idle' };
            if (body.status === 'running' || body.status === 'done') {
                if (typeof body.processed === 'number' && typeof body.total === 'number'
                    && typeof body.added === 'number' && typeof body.skipped === 'number') {
                    return {
                        status: body.status,
                        processed: body.processed,
                        total: body.total,
                        added: body.added,
                        skipped: body.skipped,
                        removed: typeof body.removed === 'number' ? body.removed : 0,
                        failedSessions: typeof body.failedSessions === 'number' ? body.failedSessions : 0,
                        ...(typeof body.ignoredImported === 'number' && body.ignoredImported > 0
                            ? { ignoredImported: body.ignoredImported } : {}),
                        ...(typeof body.contextHealthScanned === 'number' && body.contextHealthScanned > 0
                            ? { contextHealthScanned: body.contextHealthScanned } : {}),
                    };
                }
                return null;
            }
            if (body.status === 'failed' && typeof body.error === 'string') {
                return { status: 'failed', error: body.error };
            }
            return null;
        }
        catch (_pollFailure) {
            return null;
        }
    }, []);
    // Poll while a scan is in flight; the route answers 200 + status, and the
    // poll tears itself down the moment the status leaves `running`.
    useEffect(() => {
        if (!fullSyncRunning)
            return;
        let cancelled = false;
        const tick = async () => {
            const next = await fetchFullSync();
            if (cancelled || next === null)
                return;
            setFullSync(next);
        };
        void tick();
        const timer = setInterval(() => { void tick(); }, 300);
        return () => { cancelled = true; clearInterval(timer); };
    }, [fullSyncRunning, fetchFullSync]);
    /**
     * Kick off one full scan. The button shows the request as soon as the
     * POST returns 202; the polling effect above then drives the bar until
     * the host settles into `done` or `failed`. A 409 (already running) is
     * a no-op — the polling will already see the running state.
     */
    const startFullSync = useCallback(async () => {
        try {
            const response = await fetch(FULL_SYNC_PATH, { method: 'POST' });
            if (response.status === 202) {
                setFullSync({ status: 'running', processed: 0, total: 0, added: 0, skipped: 0, removed: 0, failedSessions: 0 });
                return;
            }
            if (response.status === 409) {
                // A scan is already running on the host; the next poll will pick it
                // up. The button is disabled while running, so this branch only
                // fires on a race the host already accepted.
                const next = await fetchFullSync();
                if (next !== null)
                    setFullSync(next);
            }
        }
        catch (_triggerFailure) {
            // The next open of the section re-tries; a transient POST failure
            // does not need its own error line.
        }
    }, [fetchFullSync]);
    return (_jsxs("li", { className: open ? `${css.card} ${css.cardOpen}` : css.card, children: [_jsxs("button", { type: "button", className: css.header, "aria-expanded": open, "aria-label": `${t(open ? 'card.collapse' : 'card.expand')}: ${t('card.title')}`, onClick: () => { setOpen(!open); }, children: [_jsxs("span", { className: css.headText, children: [_jsx("span", { className: css.name, children: t('card.title') }), _jsx("span", { className: css.description, children: t('card.description') })] }), state.dirty ? _jsx("span", { className: css.pending, children: t('card.unsaved') }) : null, _jsx(IconChevronDownOutlineMedium, { className: open ? `${css.chevron} ${css.chevronOpen}` : css.chevron })] }), open
                ? (_jsxs("div", { className: css.body, children: [!state.writable ? _jsx("p", { className: css.note, role: "status", children: t('card.readOnly') }) : null, _jsxs("div", { className: css.field, children: [_jsxs("div", { className: css.labelRow, children: [_jsx("label", { className: css.fieldLabel, htmlFor: "token-usage-card-path", children: t('card.pathLabel') }), _jsx(SettingHint, { label: t('card.pathHint'), ariaLabel: t('card.hintBadgeAria') })] }), _jsxs("span", { className: css.inputRow, children: [_jsx("input", { id: "token-usage-card-path", className: css.input, type: "text", spellCheck: false, value: state.fields.path, disabled: lockInput, onChange: event => { props.editField('path', event.target.value); } }), _jsx("button", { type: "button", className: css.browse, disabled: lockInput || picking, onClick: () => { void browse(); }, children: t(picking ? 'card.picking' : 'card.browse') })] })] }), _jsxs("div", { className: css.field, children: [_jsxs("div", { className: css.labelRow, children: [_jsx("label", { className: css.fieldLabel, htmlFor: "token-usage-card-region", children: t('card.regionLabel') }), _jsx(SettingHint, { label: t('card.hint'), ariaLabel: t('card.hintBadgeAria') }), state.overridden.pricingRegion ? _jsx("span", { className: css.codeTag, children: t('card.overridden') }) : null] }), _jsxs("div", { className: css.regionRow, children: [_jsx(MenuSelect, { id: "token-usage-card-region", ariaLabel: t('card.regionLabel'), value: state.fields.pricingRegion, disabled: lockInput, fullWidth: true, options: [
                                                { value: '', label: t('card.regionDefault') },
                                                { value: 'domestic', label: t('card.region.domestic') },
                                                { value: 'overseas', label: t('card.region.overseas') },
                                            ], onChange: next => { props.editField('pricingRegion', next); } }), _jsx(PricingSyncButton, { disabled: lockInput || state.saving || state.textDirty, dirty: state.textDirty, t: t })] })] }), _jsxs("div", { className: css.field, children: [_jsxs("div", { className: css.labelRow, children: [_jsx("label", { className: css.fieldLabel, htmlFor: "token-usage-card-sidebar-entry", children: t('card.sidebarEntry.label') }), _jsx(SettingHint, { label: t('card.sidebarEntry.hint'), ariaLabel: t('card.hintBadgeAria') })] }), _jsx(MenuSelect, { id: "token-usage-card-sidebar-entry", ariaLabel: t('card.sidebarEntry.label'), value: state.sidebarEntryMode, disabled: lockInput, fullWidth: true, options: [
                                        { value: 'more', label: t('card.sidebarEntry.more') },
                                        { value: 'pinned', label: t('card.sidebarEntry.pinned') },
                                        { value: 'summary', label: t('card.sidebarEntry.summary') },
                                    ], onChange: next => { props.editSidebarEntryMode(next); } })] }), _jsx("div", { className: css.field, children: _jsxs("label", { className: css.pinRow, htmlFor: "token-usage-card-settings-section", children: [_jsx("input", { id: "token-usage-card-settings-section", type: "checkbox", className: css.pinCheck, checked: state.settingsSectionDraft ?? state.settingsSectionEnabled, disabled: lockInput, onChange: event => { props.editSettingsSection(event.target.checked); } }), _jsx("span", { className: css.fieldLabel, children: t('card.settingsSectionEnabled.label') })] }) }), _jsxs("div", { className: css.contextHealthSection, children: [_jsxs("div", { className: css.budgetHead, children: [_jsx("span", { className: css.budgetTitle, children: t('card.contextHealthSection.title') }), state.contextHealthSubcomponentAvailable
                                            ? (_jsxs("span", { className: css.betaNotice, children: [t('card.contextHealthSection.previewBefore'), _jsx("a", { className: css.betaNoticeLink, href: CONTEXT_HEALTH_ISSUE_URL, target: "_blank", rel: "noopener noreferrer", children: t('card.contextHealthSection.previewIssue') }), t('card.contextHealthSection.previewAfter')] }))
                                            : null, _jsx("span", { className: css.betaBadge, children: t('card.betaBadge') })] }), state.contextHealthSubcomponentAvailable
                                    ? (_jsxs(_Fragment, { children: [_jsx("div", { className: css.field, children: _jsxs("div", { className: css.checkFieldRow, children: [_jsxs("label", { className: css.pinRow, htmlFor: "token-usage-card-context-health", children: [_jsx("input", { id: "token-usage-card-context-health", type: "checkbox", className: css.pinCheck, checked: contextHealthChecked, disabled: lockHealthInput, onChange: event => { props.editContextHealth(event.target.checked); } }), _jsx("span", { className: css.fieldLabel, children: t('card.contextHealthEnabled.label') })] }), _jsx(SettingHint, { label: t('card.contextHealthEnabled.hint'), ariaLabel: t('card.hintBadgeAria') })] }) }), _jsxs("div", { className: contextHealthChecked ? css.nestedToggles : `${css.nestedToggles} ${css.nestedTogglesDisabled}`, children: [_jsx("p", { className: css.nestedSectionLead, children: t(contextHealthChecked ? 'card.activeCompaction.lead' : 'card.activeCompaction.requiresHealth') }), _jsx("div", { className: css.field, children: _jsxs("div", { className: css.checkFieldRow, children: [_jsxs("label", { className: css.pinRow, htmlFor: "token-usage-card-active-compaction", children: [_jsx("input", { id: "token-usage-card-active-compaction", type: "checkbox", className: css.pinCheck, checked: activeCompactionChecked, disabled: lockActiveCompaction, onChange: event => { props.editActiveCompaction(event.target.checked); } }), _jsx("span", { className: css.fieldLabel, children: t('card.activeCompaction.enabled.label') }), _jsx("span", { className: css.codeTag, children: "compact_context" }), _jsx("span", { className: css.codeTag, children: "defer_compaction" })] }), _jsx(SettingHint, { label: t('card.activeCompaction.enabled.hint'), ariaLabel: t('card.hintBadgeAria') })] }) })] }), _jsxs("div", { className: css.independentSubBlock, children: [_jsx("div", { className: css.field, children: _jsxs("div", { className: css.checkFieldRow, children: [_jsxs("label", { className: css.pinRow, htmlFor: "token-usage-card-image-compression", children: [_jsx("input", { id: "token-usage-card-image-compression", type: "checkbox", className: css.pinCheck, checked: imageCompressionChecked, disabled: lockHealthInput, onChange: event => { props.editImageCompressionEnabled(event.target.checked); } }), _jsx("span", { className: css.fieldLabel, children: t('card.imageCompression.enabled.label') })] }), _jsx(SettingHint, { label: t('card.imageCompression.enabled.hint'), ariaLabel: t('card.hintBadgeAria') })] }) }), imageCompressionChecked
                                                        ? (_jsx("div", { className: css.nestedToggles, children: _jsxs("div", { className: css.field, children: [_jsxs("div", { className: css.labelRow, children: [_jsx("label", { className: css.fieldLabel, htmlFor: "token-usage-card-image-compression-preset", children: t('card.imageCompression.preset.label') }), _jsx(SettingHint, { label: t('card.imageCompression.preset.hint'), ariaLabel: t('card.hintBadgeAria') })] }), _jsx(MenuSelect, { id: "token-usage-card-image-compression-preset", ariaLabel: t('card.imageCompression.preset.label'), value: imageCompressionPreset, disabled: lockHealthInput, fullWidth: true, options: [
                                                                            { value: 'compact', label: t('card.imageCompression.preset.compact') },
                                                                            { value: 'balanced', label: t('card.imageCompression.preset.balanced') },
                                                                            { value: 'quality', label: t('card.imageCompression.preset.quality') },
                                                                        ], onChange: next => {
                                                                            props.editImageCompressionPreset(next);
                                                                        } })] }) }))
                                                        : null] })] }))
                                    : (_jsx("p", { className: css.note, role: "status", children: t('card.contextHealthSection.subcomponentDisabled') }))] }), _jsx("div", { className: css.field, children: _jsxs("div", { className: css.checkFieldRow, children: [_jsxs("label", { className: css.pinRow, htmlFor: "token-usage-card-agent-tool", children: [_jsx("input", { id: "token-usage-card-agent-tool", type: "checkbox", className: css.pinCheck, checked: state.agentToolDraft ?? state.agentToolEnabled, disabled: lockInput, onChange: event => { props.editAgentTool(event.target.checked); } }), _jsx("span", { className: css.fieldLabel, children: t('card.agentToolEnabled.label') }), _jsx("span", { className: css.codeTag, children: "token_usage_stats" })] }), _jsx(SettingHint, { label: t('card.agentToolEnabled.hint'), ariaLabel: t('card.hintBadgeAria') })] }) }), _jsxs("div", { className: css.field, children: [_jsxs("div", { className: css.labelRow, children: [_jsx("label", { className: css.fieldLabel, htmlFor: "token-usage-card-pool-limit", children: t('card.requestPoolLimit.label') }), _jsx(SettingHint, { label: t('card.requestPoolLimit.hint', {
                                                default: String(REQUEST_POOL_LIMIT),
                                                min: String(REQUEST_POOL_LIMIT_MIN),
                                                max: String(REQUEST_POOL_LIMIT_MAX),
                                            }), ariaLabel: t('card.hintBadgeAria') }), state.requestPoolLimitOverridden ? _jsx("span", { className: css.codeTag, children: t('card.overridden') }) : null] }), _jsx("input", { id: "token-usage-card-pool-limit", className: css.input, type: "number", min: REQUEST_POOL_LIMIT_MIN, max: REQUEST_POOL_LIMIT_MAX, step: 1, placeholder: String(REQUEST_POOL_LIMIT), value: state.requestPoolLimitText, disabled: lockInput, "aria-invalid": state.requestPoolLimitInvalid || undefined, onChange: event => { props.editRequestPoolLimit(event.target.value); } })] }), state.requestPoolLimitInvalid
                            ? (_jsx("p", { className: css.failed, role: "alert", children: t('card.requestPoolLimit.invalid', {
                                    min: String(REQUEST_POOL_LIMIT_MIN),
                                    max: String(REQUEST_POOL_LIMIT_MAX),
                                }) }))
                            : null, _jsxs("div", { className: css.budgetSection, "data-budget-section": "true", children: [_jsx("div", { className: css.budgetHead, children: _jsxs("span", { className: css.titleWithHint, children: [_jsx("span", { className: css.budgetTitle, children: t('card.budget.title') }), _jsx(SettingHint, { label: t(budgetCurrency === 'USD' ? 'card.budget.currencyUsd' : 'card.budget.currencyCny'), ariaLabel: t('card.hintBadgeAria') })] }) }), _jsxs("div", { className: css.excludedSummaryRow, "data-provider-budgets-summary": "true", children: [_jsx("span", { className: css.excludedSummaryText, children: (() => {
                                                const g = state.budget.globalLimits;
                                                const dailyCap = g.daily?.[budgetCurrencyKey];
                                                const monthlyCap = g.monthly?.[budgetCurrencyKey];
                                                const hasDaily = typeof dailyCap === 'number' && Number.isFinite(dailyCap) && dailyCap > 0;
                                                const hasMonthly = typeof monthlyCap === 'number' && Number.isFinite(monthlyCap) && monthlyCap > 0;
                                                const warnPct = typeof g.warnRatio === 'number' && Number.isFinite(g.warnRatio)
                                                    ? Math.round(g.warnRatio * 100)
                                                    : undefined;
                                                const hasCustomWarn = warnPct !== undefined && warnPct !== warnPctDefault;
                                                const hasHardBlock = g.hardBlock === true;
                                                const providerCount = Object.keys(state.budget.providerBudgets).length;
                                                if (!hasDaily && !hasMonthly && !hasCustomWarn && !hasHardBlock && providerCount === 0) {
                                                    return t('card.budget.summaryNone');
                                                }
                                                const parts = [];
                                                if (hasDaily)
                                                    parts.push(t('card.budget.summaryDaily', { limit: `${budgetSymbol}${String(dailyCap)}` }));
                                                if (hasMonthly)
                                                    parts.push(t('card.budget.summaryMonthly', { limit: `${budgetSymbol}${String(monthlyCap)}` }));
                                                if (!hasDaily && !hasMonthly)
                                                    parts.push(t('card.budget.summaryGlobalUnlimited'));
                                                if (hasCustomWarn)
                                                    parts.push(t('card.budget.summaryWarn', { pct: String(warnPct) }));
                                                if (hasHardBlock)
                                                    parts.push(t('card.budget.summaryHardBlock'));
                                                if (providerCount > 0)
                                                    parts.push(t('card.budget.summaryProviders', { count: String(providerCount) }));
                                                return parts.join(' · ');
                                            })() }), _jsx("button", { type: "button", className: css.browse, "aria-haspopup": "dialog", "data-provider-budgets-manage": true, onClick: () => { setProviderBudgetDialogOpen(true); }, children: t('card.budget.manage') })] })] }), providerBudgetDialogOpen
                            ? (_jsx(ProviderBudgetDialog, { currency: budgetCurrency, globalLimits: state.budget.globalLimits, providerBudgets: state.budget.providerBudgets, excludedCostProviders: state.excludedCostProviders, locked: lockInput, readOnly: !state.writable, regionDraftPending: regionDraftPending, onSaveBudget: nextBudget => props.saveBudget?.(nextBudget) ?? Promise.resolve(false), onClose: () => { setProviderBudgetDialogOpen(false); }, t: t }))
                            : null, _jsxs("div", { className: css.budgetSection, "data-excluded-providers-section": "true", children: [_jsx("div", { className: css.budgetHead, children: _jsxs("span", { className: css.titleWithHint, children: [_jsx("span", { className: css.budgetTitle, children: t('card.excludedProviders.title') }), _jsx(SettingHint, { label: t('card.excludedProviders.hint'), ariaLabel: t('card.hintBadgeAria') })] }) }), _jsxs("div", { className: css.excludedSummaryRow, children: [_jsx("span", { className: css.excludedSummaryText, children: formatProviderCostSummary(state.excludedCostProviders, state.providerCostMultipliers, t) }), _jsx("button", { type: "button", className: css.browse, "aria-haspopup": "dialog", onClick: () => { setProvidersDialogOpen(true); }, children: t('card.excludedProviders.manage') })] })] }), providersDialogOpen
                            ? (_jsx(ExcludedProvidersDialog, { excludedCostProviders: state.excludedCostProviders, providerCostMultipliers: state.providerCostMultipliers, locked: lockInput, readOnly: !state.writable, onSave: nextList => props.saveExcludedCostProviders?.(nextList) ?? Promise.resolve(false), onSaveAll: (nextExcluded, nextMultipliers) => (props.saveProviderCostSettings?.(nextExcluded, nextMultipliers)
                                    ?? props.saveExcludedCostProviders?.(nextExcluded)
                                    ?? Promise.resolve(false)), onClose: () => { setProvidersDialogOpen(false); }, t: t }))
                            : null, _jsxs("div", { className: css.budgetSection, "data-custom-quota-section": "true", children: [_jsx("div", { className: css.budgetHead, children: _jsxs("span", { className: css.titleWithHint, children: [_jsx("span", { className: css.budgetTitle, children: t('card.customQuota.title') }), _jsx(SettingHint, { label: t('card.customQuota.hint'), ariaLabel: t('card.hintBadgeAria') })] }) }), _jsxs("div", { className: css.excludedSummaryRow, "data-custom-quota-summary": "true", children: [_jsx("span", { className: css.excludedSummaryText, children: formatCustomQuotaSummary(customQuotaSummary, t) }), _jsx("button", { type: "button", className: css.browse, "aria-haspopup": "dialog", "data-custom-quota-manage": true, onClick: () => { setCustomQuotaDialogOpen(true); }, children: t('card.customQuota.manage') })] })] }), customQuotaDialogOpen
                            ? (_jsx(CustomQuotaDialog, { onConfigChanged: next => { setCustomQuotaSummary(next); }, onClose: () => { setCustomQuotaDialogOpen(false); }, t: t }))
                            : null, _jsxs("div", { className: css.budgetSection, "data-peak-rules-section": "true", children: [_jsx("div", { className: css.budgetHead, children: _jsxs("span", { className: css.titleWithHint, children: [_jsx("span", { className: css.budgetTitle, children: t('card.peakRules.title') }), _jsx(SettingHint, { label: t('card.peakRules.hint'), ariaLabel: t('card.hintBadgeAria') }), state.peakRulesOverridden ? _jsx("span", { className: css.codeTag, children: t('card.overridden') }) : null] }) }), _jsxs("div", { className: css.excludedSummaryRow, "data-peak-rules-summary": "true", children: [_jsx("span", { className: css.excludedSummaryText, children: summarizePeakRules(state.peakRules ?? [], t) }), _jsx("button", { type: "button", className: css.browse, "aria-haspopup": "dialog", "data-peak-rules-manage": true, onClick: () => { setPeakRulesDialogOpen(true); }, children: t('card.peakRules.manage') })] })] }), peakRulesDialogOpen
                            ? (_jsx(PeakRulesDialog, { peakRules: state.peakRules ?? [], locked: lockInput, readOnly: !state.writable, onSave: nextRules => props.savePeakRules?.(nextRules) ?? Promise.resolve(false), onClose: () => { setPeakRulesDialogOpen(false); }, t: t }))
                            : null, _jsxs("div", { className: css.budgetSection, "data-alerts-section": "true", children: [_jsx("div", { className: css.budgetHead, children: _jsxs("span", { className: css.titleWithHint, children: [_jsx("span", { className: css.budgetTitle, children: t('card.alerts.title') }), _jsx(SettingHint, { label: t('card.alerts.hint'), ariaLabel: t('card.hintBadgeAria') }), state.alertsOverridden ? _jsx("span", { className: css.codeTag, children: t('card.overridden') }) : null] }) }), _jsxs("div", { className: css.excludedSummaryRow, "data-alerts-summary": "true", children: [_jsx("span", { className: css.excludedSummaryText, children: summarizeAlerts(state.alerts, t) }), _jsx("button", { type: "button", className: css.browse, "aria-haspopup": "dialog", "data-alerts-manage": true, onClick: () => { setAlertsDialogOpen(true); }, children: t('card.alerts.manage') })] })] }), alertsDialogOpen
                            ? (_jsx(ProactiveAlertsDialog, { alerts: state.alerts, locked: lockInput, readOnly: !state.writable, onSave: nextAlerts => props.saveAlerts?.(nextAlerts) ?? Promise.resolve(false), onClose: () => { setAlertsDialogOpen(false); }, t: t }))
                            : null, state.migration !== undefined
                            ? (_jsxs("div", { className: css.migration, role: "status", children: [_jsx("span", { className: css.migrationLabel, children: t(state.migration.phase === 'copying' ? 'card.migratingCopy' : 'card.migratingClean')
                                            .replace('{done}', String(state.migration.done))
                                            .replace('{total}', String(state.migration.total)) }), _jsx("span", { className: css.migrationBar, children: _jsx("span", { className: css.migrationFill, style: { width: `${String(Math.round((state.migration.done / Math.max(state.migration.total, 1)) * 100))}%` } }) })] }))
                            : null, _jsxs("div", { className: css.fullSync, children: [_jsxs("div", { className: css.fullSyncHeader, children: [_jsx("span", { className: css.fullSyncTitle, children: t('card.fullSync.title') }), _jsx(SettingHint, { label: t('card.fullSync.hint'), ariaLabel: t('card.hintBadgeAria') })] }), _jsx("button", { type: "button", className: css.fullSyncButton, disabled: fullSyncRunning, onClick: () => { void startFullSync(); }, children: t(fullSyncRunning ? 'card.fullSync.running' : 'card.fullSync.button') }), fullSync.status === 'running'
                                    ? (_jsxs("div", { className: css.fullSyncProgress, role: "status", children: [_jsxs("span", { className: css.fullSyncProgressLabel, children: [t('card.fullSync.progress', {
                                                        processed: String(fullSync.processed),
                                                        total: String(fullSync.total),
                                                        added: String(fullSync.added),
                                                        skipped: String(fullSync.skipped),
                                                        removed: String(fullSync.removed),
                                                    }), fullSync.contextHealthScanned !== undefined && fullSync.contextHealthScanned > 0
                                                        ? t('card.fullSync.contextHealthNote', { count: String(fullSync.contextHealthScanned) })
                                                        : '', fullSync.failedSessions > 0
                                                        ? t('card.fullSync.failuresNote', { count: String(fullSync.failedSessions) })
                                                        : '', fullSync.ignoredImported !== undefined
                                                        ? t('card.fullSync.importedNote', { count: String(fullSync.ignoredImported) })
                                                        : ''] }), _jsx("span", { className: css.fullSyncBar, children: _jsx("span", { className: css.fullSyncFill, style: { width: `${String(Math.round((fullSync.processed / Math.max(fullSync.total, 1)) * 100))}%` } }) })] }))
                                    : null, fullSync.status === 'done'
                                    ? (_jsxs("p", { className: css.fullSyncResult, role: "status", children: [t('card.fullSync.done', {
                                                added: String(fullSync.added),
                                                skipped: String(fullSync.skipped),
                                                removed: String(fullSync.removed),
                                            }), fullSync.contextHealthScanned !== undefined && fullSync.contextHealthScanned > 0
                                                ? t('card.fullSync.contextHealthNote', { count: String(fullSync.contextHealthScanned) })
                                                : '', fullSync.failedSessions > 0
                                                ? t('card.fullSync.failuresNote', { count: String(fullSync.failedSessions) })
                                                : '', fullSync.ignoredImported !== undefined
                                                ? t('card.fullSync.importedNote', { count: String(fullSync.ignoredImported) })
                                                : ''] }))
                                    : null, fullSync.status === 'failed'
                                    ? (_jsx("p", { className: css.fullSyncError, role: "status", children: t('card.fullSync.failed', { error: fullSync.error }) }))
                                    : null] }), _jsxs("div", { className: css.budgetSection, "data-update-channel-section": "true", children: [_jsxs("div", { className: css.labelRow, children: [_jsx("label", { className: css.fieldLabel, htmlFor: "token-usage-card-update-channel", children: t('card.updateChannel.label') }), _jsx(SettingHint, { label: t('card.updateChannel.hint'), ariaLabel: t('card.hintBadgeAria') }), state.overridden.updateChannel ? _jsx("span", { className: css.codeTag, children: t('card.overridden') }) : null] }), _jsx(MenuSelect, { id: "token-usage-card-update-channel", ariaLabel: t('card.updateChannel.label'), value: state.fields.updateChannel === 'auto' ? '' : state.fields.updateChannel, disabled: lockInput, fullWidth: true, options: [
                                        { value: '', label: t('card.updateChannel.auto') },
                                        { value: 'latest', label: t('card.updateChannel.latest') },
                                        { value: 'alpha', label: t('card.updateChannel.alpha') },
                                    ], onChange: next => { props.editField('updateChannel', next); } })] }), _jsxs("div", { className: css.footer, children: [state.failed
                                    ? (_jsx("p", { className: css.failed, role: "status", children: state.refusal !== undefined
                                            ? t('card.saveBlockedSessions').replace('{count}', String(state.refusal.interactingSessions))
                                            : t('card.saveFailed') }))
                                    : null, _jsx("button", { type: "button", className: css.discard, disabled: lockDiscard, onClick: props.discard, children: t('card.discard') }), _jsx("button", { type: "button", className: css.save, disabled: lockSave, onClick: props.save, children: t(state.saving ? 'card.saving' : 'card.save') })] })] }))
                : null] }));
}
function PricingSyncButton({ disabled, dirty, t }) {
    const [status, setStatus] = useState('idle');
    const [result, setResult] = useState(null);
    const running = useRef(false);
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    const sync = async () => {
        if (running.current || disabled || dirty)
            return;
        running.current = true;
        setStatus('running');
        setResult(null);
        try {
            const response = await fetch(PRICING_SYNC_PATH, { method: 'POST', cache: 'no-store' });
            if (!response.ok) {
                const body = await response.json();
                if (mounted.current)
                    setStatus(body.error === 'migration-in-progress' ? 'migrating'
                        : body.error === 'directory-conflict' || body.error === 'pricing-source-changed' ? 'changed' : 'failed');
                return;
            }
            const body = await response.json();
            if (body === null || typeof body !== 'object'
                || ![body.version, body.updatedAt, body.models, body.aliasPatterns, body.usdExchangeRate].every(value => typeof value === 'number' && Number.isFinite(value))) {
                throw new Error('unexpected pricing sync response');
            }
            pricingTableChanged();
            if (mounted.current) {
                setResult(body);
                setStatus('done');
            }
        }
        catch {
            if (mounted.current)
                setStatus('failed');
        }
        finally {
            running.current = false;
        }
    };
    return _jsxs(_Fragment, { children: [_jsx("button", { type: "button", className: css.browse, disabled: disabled || dirty || status === 'running', onClick: () => { void sync(); }, children: t(status === 'running' ? 'card.pricingSync.running' : 'card.pricingSync.button') }), dirty ? _jsx("p", { className: `${css.hint} ${css.syncFeedback}`, children: t('card.pricingSync.unsaved') })
                : status === 'done' && result !== null ? _jsx("p", { className: `${css.note} ${css.syncFeedback}`, role: "status", children: t('card.pricingSync.done', { version: String(result.version), models: String(result.models) }) })
                    : status === 'failed' || status === 'changed' || status === 'migrating' ? _jsx("p", { className: `${css.failed} ${css.syncFeedback}`, role: "alert", children: t(`card.pricingSync.${status}`) }) : null] });
}
//# sourceMappingURL=TokenUsageCard.js.map