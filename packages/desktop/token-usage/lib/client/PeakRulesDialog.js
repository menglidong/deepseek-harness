import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Secondary management dialog for scoped peak-pricing window, UTC offset,
 * and extra full-day off-peak date overrides opened from `TokenUsageCard`.
 *
 * Uses a native `<dialog>` (Esc closes, focus returns to opener, backdrop dims)
 * with single-layer navigation between the rules list (+ read-only cloud defaults
 * loaded lazily from `/token-usage/pricing`) and the rule editor form.
 *
 * @module token-usage/client/PeakRulesDialog
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import { PEAK_RULE_COMMON_TZ_OFFSETS, PEAK_RULE_MULTIPLIER_MAX, PEAK_RULE_MULTIPLIER_MIN, PEAK_RULE_MULTIPLIER_PRESETS, expandPeakWindows, isValidPeakRuleMultiplier, normalizePeakRulesConfig, peakRuleScopeKey, peakRuleScopeLevel, peakRulesEqual, } from "../peak-rules.js";
import { PRICING_PATH, SLOT_TZ_OFFSET_HOURS, activePeakScheduleOf, formatCostMultiplier, formatUtcOffset, hasDailySlots, peakMultiplierOf, } from "../wire.js";
import { localizedProviderLabel } from "./format.js";
import { HoverHint } from "./HoverHint.js";
import { MenuSelect } from "./MenuSelect.js";
import { OffDayPicker } from "./OffDayPicker.js";
import { TimePicker } from "./TimePicker.js";
import { fetchStats } from "./stats-client.js";
import shared from './PricingDialog.module.css';
import css from './PeakRulesDialog.module.css';
const CUSTOM_OPTION = '__custom__';
const PINNED_CUSTOM = [CUSTOM_OPTION];
const WEEKDAY_KEYS = [
    'pricing.weekday.1',
    'pricing.weekday.2',
    'pricing.weekday.3',
    'pricing.weekday.4',
    'pricing.weekday.5',
    'pricing.weekday.6',
    'pricing.weekday.7',
];
function HelpBadge({ label, ariaLabel }) {
    return (_jsx(HoverHint, { label: label, side: "top", align: "start", maxWidth: 360, children: _jsx("span", { className: css.helpBadge, tabIndex: 0, role: "note", "aria-label": ariaLabel, onClick: event => {
                event.preventDefault();
                event.stopPropagation();
            }, children: "?" }) }));
}
function fmtMinute(minute) {
    if (minute >= 1440)
        return '24:00';
    const clamped = ((Math.floor(minute) % 1440) + 1440) % 1440;
    const h = Math.floor(clamped / 60);
    const m = clamped % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
function formatDaysLabel(days, t) {
    if (days === undefined)
        return t('card.peakRules.days.everyday');
    if (days.length === 0)
        return t('card.peakRules.days.none');
    const sorted = [...days].sort((a, b) => a - b);
    if (sorted.length === 7)
        return t('card.peakRules.days.everyday');
    if (sorted.join(',') === '1,2,3,4,5') {
        return t('pricing.weekdayRange', { start: t('pricing.weekday.1'), end: t('pricing.weekday.5') });
    }
    if (sorted.join(',') === '6,7')
        return t('card.peakRules.days.weekend');
    return sorted.map(d => t(WEEKDAY_KEYS[d - 1])).join(t('pricing.windowSep'));
}
function formatScopeTitle(rule, providerNames, t) {
    const hasP = typeof rule.provider === 'string' && rule.provider !== '';
    const hasM = typeof rule.model === 'string' && rule.model !== '';
    const pLabel = hasP ? localizedProviderLabel(rule.provider, providerNames[rule.provider], t) : '';
    if (hasP && hasM)
        return `${pLabel} · ${rule.model}`;
    if (hasP)
        return `${pLabel} · ${t('card.peakRules.scope.allModels')}`;
    if (hasM)
        return `${t('card.peakRules.scope.allProviders')} · ${rule.model}`;
    return t('card.peakRules.scope.globalLabel');
}
function scopeLevelLabel(level, t) {
    switch (level) {
        case 1: return t('card.peakRules.scope.level1');
        case 2: return t('card.peakRules.scope.level2');
        case 3: return t('card.peakRules.scope.level3');
        case 4: return t('card.peakRules.scope.level4');
    }
}
/** Single-line summary shared by `TokenUsageCard` and tests. */
export function summarizePeakRules(rules, t) {
    const normalized = normalizePeakRulesConfig(rules);
    if (normalized.length === 0)
        return t('card.peakRules.summaryDefault');
    const enabled = normalized.filter(r => r.disabled !== true).length;
    return t('card.peakRules.summaryCount', {
        total: String(normalized.length),
        enabled: String(enabled),
    });
}
function groupCloudPeakDefaults(models, nowMs) {
    const groups = new Map();
    for (const model of models) {
        if (!hasDailySlots(model.rules))
            continue;
        const schedule = activePeakScheduleOf(model.modelId, model.rules, nowMs);
        if (schedule === undefined || schedule.slots.length === 0)
            continue;
        const slot = schedule.slots[0];
        const mult = peakMultiplierOf(slot.rates, schedule.base);
        const hasCal = (slot.offDays?.length ?? 0) > 0 || (slot.workDays?.length ?? 0) > 0;
        const sig = JSON.stringify({
            w: slot.windows,
            d: slot.daysOfWeek ?? null,
            tz: slot.tzOffsetHours ?? SLOT_TZ_OFFSET_HOURS,
            m: mult ?? null,
            c: hasCal,
        });
        const existing = groups.get(sig);
        if (existing !== undefined) {
            existing.models.push(model.modelId);
        }
        else {
            groups.set(sig, {
                key: sig,
                models: [model.modelId],
                slot,
                ...(mult !== undefined ? { multiplier: mult } : {}),
                hasHolidayCalendar: hasCal,
            });
        }
    }
    return [...groups.values()];
}
/**
 * Secondary `<dialog>` managing scoped peak-pricing rules (`provider` + `model`)
 * and displaying read-only cloud default schedules below the custom list.
 */
export function PeakRulesDialog({ peakRules, locked, readOnly, onSave, onClose, t, }) {
    const dialogRef = useRef(null);
    const backdropPress = useRef(false);
    const mounted = useRef(true);
    const savingRef = useRef(false);
    const opener = useRef(typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null);
    const [draftRules, setDraftRules] = useState(() => normalizePeakRulesConfig(peakRules));
    const [mode, setMode] = useState('list');
    const [editingId, setEditingId] = useState(null);
    const [saving, setSaving] = useState(false);
    const [saveFailed, setSaveFailed] = useState(false);
    // Editor state
    const [providerSelect, setProviderSelect] = useState('');
    const [providerCustom, setProviderCustom] = useState('');
    const [modelSelect, setModelSelect] = useState('');
    const [modelCustom, setModelCustom] = useState('');
    const [tzSelect, setTzSelect] = useState('inherit');
    const [windows, setWindows] = useState([]);
    const [daysOfWeek, setDaysOfWeek] = useState([1, 2, 3, 4, 5]);
    const [inheritCalendar, setInheritCalendar] = useState(true);
    const [offDays, setOffDays] = useState([]);
    const [multiplierText, setMultiplierText] = useState('');
    const [advancedOpen, setAdvancedOpen] = useState(false);
    const [editorError, setEditorError] = useState(null);
    const [providersCatalog, setProvidersCatalog] = useState({ keys: [], names: {} });
    const [cloudCatalog, setCloudCatalog] = useState({ status: 'loading', models: [] });
    useEffect(() => {
        mounted.current = true;
        const dialog = dialogRef.current;
        if (dialog !== null && !dialog.open) {
            dialog.showModal();
            // Move initial focus onto the dialog container itself instead of the
            // header `?` HelpBadge (first tabbable node), preventing HoverHint from
            // auto-opening on modal mount while keeping Esc and Tab traversal intact.
            dialog.focus({ preventScroll: true });
        }
        const controller = new AbortController();
        void fetchStats({ intent: 'providers' }, { signal: controller.signal })
            .then(payload => {
            if (!mounted.current)
                return;
            const keys = new Set();
            for (const row of payload.byProvider) {
                if (row.provider !== '')
                    keys.add(row.provider);
            }
            for (const key of payload.activeProviders ?? []) {
                if (key !== '')
                    keys.add(key);
            }
            setProvidersCatalog({
                keys: [...keys].sort(),
                names: payload.providerNames ?? {},
            });
        })
            .catch(() => { });
        void fetch(PRICING_PATH, { headers: { accept: 'application/json' }, signal: controller.signal })
            .then(async (response) => {
            if (!response.ok)
                return null;
            return (await response.json());
        })
            .then(payload => {
            if (!mounted.current)
                return;
            if (payload === null || payload.costState !== 'ready' || !Array.isArray(payload.models)) {
                setCloudCatalog({ status: 'unavailable', models: [] });
                return;
            }
            setCloudCatalog({
                status: 'ready',
                ...(payload.feedVersion !== undefined ? { feedVersion: payload.feedVersion } : {}),
                models: payload.models,
            });
        })
            .catch(() => {
            if (mounted.current)
                setCloudCatalog({ status: 'unavailable', models: [] });
        });
        return () => {
            mounted.current = false;
            controller.abort();
            if (opener.current?.isConnected)
                opener.current.focus();
        };
    }, []);
    const dirty = useMemo(() => !peakRulesEqual(draftRules, peakRules), [draftRules, peakRules]);
    const sortedDraftRules = useMemo(() => [...draftRules].sort((a, b) => peakRuleScopeLevel(a) - peakRuleScopeLevel(b)), [draftRules]);
    const cloudDefaults = useMemo(() => groupCloudPeakDefaults(cloudCatalog.models, Date.now()), [cloudCatalog.models]);
    const modelIdSet = useMemo(() => {
        const map = new Map();
        for (const m of cloudCatalog.models)
            map.set(m.modelId.toLowerCase(), m);
        return map;
    }, [cloudCatalog.models]);
    const effectiveProvider = providerSelect === CUSTOM_OPTION ? providerCustom.trim() : providerSelect;
    const effectiveModel = modelSelect === CUSTOM_OPTION ? modelCustom.trim() : modelSelect;
    const editorScopeLevel = peakRuleScopeLevel({
        ...(effectiveProvider !== '' ? { provider: effectiveProvider } : {}),
        ...(effectiveModel !== '' ? { model: effectiveModel } : {}),
    });
    const editorScopeKey = peakRuleScopeKey(effectiveProvider || undefined, effectiveModel || undefined);
    const conflictingRule = useMemo(() => draftRules.find(r => r.id !== editingId && peakRuleScopeKey(r.provider, r.model) === editorScopeKey), [draftRules, editingId, editorScopeKey]);
    const selectedCloudModel = effectiveModel !== '' ? modelIdSet.get(effectiveModel.toLowerCase()) : undefined;
    const isFlatSelectedModel = selectedCloudModel !== undefined && !hasDailySlots(selectedCloudModel.rules);
    const normalizedPreviewWindows = useMemo(() => expandPeakWindows(windows), [windows]);
    const tzOptions = useMemo(() => {
        const set = new Set(PEAK_RULE_COMMON_TZ_OFFSETS);
        if (tzSelect !== 'inherit') {
            const parsed = Number(tzSelect);
            if (Number.isFinite(parsed))
                set.add(parsed);
        }
        return [...set].sort((a, b) => a - b);
    }, [tzSelect]);
    const providerMenuOptions = useMemo(() => [
        { value: '', label: t('card.peakRules.scope.allProviders') },
        ...providersCatalog.keys.map(key => ({
            value: key,
            label: `${localizedProviderLabel(key, providersCatalog.names[key], t)} (${key})`,
        })),
        { value: CUSTOM_OPTION, label: t('card.peakRules.scope.customOption') },
    ], [providersCatalog, t]);
    const modelMenuOptions = useMemo(() => [
        { value: '', label: t('card.peakRules.scope.allModels') },
        ...cloudCatalog.models.map(m => ({ value: m.modelId, label: m.modelId })),
        { value: CUSTOM_OPTION, label: t('card.peakRules.scope.customOption') },
    ], [cloudCatalog.models, t]);
    const tzMenuOptions = useMemo(() => [
        { value: 'inherit', label: t('card.peakRules.tz.inherit') },
        ...tzOptions.map(offset => ({ value: String(offset), label: formatUtcOffset(offset) })),
    ], [tzOptions, t]);
    const openEditor = (existing) => {
        setEditingId(existing?.id ?? null);
        const pVal = existing?.provider ?? '';
        if (pVal === '' || providersCatalog.keys.includes(pVal)) {
            setProviderSelect(pVal);
            setProviderCustom('');
        }
        else {
            setProviderSelect(CUSTOM_OPTION);
            setProviderCustom(pVal);
        }
        const mVal = existing?.model ?? '';
        if (mVal === '' || cloudCatalog.models.some(m => m.modelId === mVal)) {
            setModelSelect(mVal);
            setModelCustom('');
        }
        else {
            setModelSelect(CUSTOM_OPTION);
            setModelCustom(mVal);
        }
        setTzSelect(existing?.tzOffsetHours !== undefined ? String(existing.tzOffsetHours) : 'inherit');
        setWindows(existing?.windows !== undefined ? existing.windows.map(w => ({ ...w })) : [{ startMinute: 540, endMinute: 1080 }]);
        setDaysOfWeek(existing?.daysOfWeek !== undefined ? [...existing.daysOfWeek] : [1, 2, 3, 4, 5]);
        setInheritCalendar(existing?.inheritOfficialCalendar !== false);
        setOffDays(existing?.offDays !== undefined ? [...existing.offDays] : []);
        setMultiplierText(existing?.peakMultiplier !== undefined ? formatCostMultiplier(existing.peakMultiplier) : '');
        setAdvancedOpen(existing?.peakMultiplier !== undefined);
        setEditorError(null);
        setMode('edit');
    };
    const applyEditorSubmit = (event) => {
        event?.preventDefault();
        if (locked || saving)
            return;
        if (conflictingRule !== undefined) {
            setEditorError(t('card.peakRules.scope.conflict', {
                scope: formatScopeTitle(conflictingRule, providersCatalog.names, t),
            }));
            return;
        }
        if (windows.some(w => w.startMinute === w.endMinute || w.startMinute < 0 || w.startMinute > 1439 || w.endMinute < 1 || w.endMinute > 1440)) {
            setEditorError(t('card.peakRules.error.windowInvalid'));
            return;
        }
        let peakMultiplier;
        const trimmedMult = multiplierText.trim();
        if (trimmedMult !== '') {
            const parsed = Number(trimmedMult);
            if (!isValidPeakRuleMultiplier(parsed)) {
                setEditorError(t('card.peakRules.advanced.invalid', {
                    min: String(PEAK_RULE_MULTIPLIER_MIN),
                    max: String(PEAK_RULE_MULTIPLIER_MAX),
                }));
                return;
            }
            peakMultiplier = parsed;
        }
        const tzOffsetHours = tzSelect === 'inherit' ? undefined : Number(tzSelect);
        const id = editingId ?? `peak-${String(Date.now()).slice(-6)}-${String(Math.floor(Math.random() * 1000))}`;
        const existing = editingId !== null ? draftRules.find(r => r.id === editingId) : undefined;
        const nextRule = {
            id,
            ...(effectiveProvider !== '' ? { provider: effectiveProvider } : {}),
            ...(effectiveModel !== '' ? { model: effectiveModel } : {}),
            ...(tzOffsetHours !== undefined && Number.isFinite(tzOffsetHours) ? { tzOffsetHours } : {}),
            ...(windows.length > 0 ? { windows: windows.map(w => ({ ...w })) } : {}),
            daysOfWeek: [...daysOfWeek].sort((a, b) => a - b),
            ...(inheritCalendar ? {} : { inheritOfficialCalendar: false }),
            ...(offDays.length > 0 ? { offDays: [...offDays].sort() } : {}),
            ...(existing?.workDays !== undefined && existing.workDays.length > 0 ? { workDays: [...existing.workDays] } : {}),
            ...(peakMultiplier !== undefined ? { peakMultiplier } : {}),
            ...(existing?.disabled === true ? { disabled: true } : {}),
        };
        setDraftRules(prev => editingId !== null
            ? prev.map(item => (item.id === editingId ? nextRule : item))
            : [...prev, nextRule]);
        setSaveFailed(false);
        setMode('list');
    };
    const handleSaveDialog = async () => {
        if (locked || !dirty || savingRef.current)
            return;
        savingRef.current = true;
        setSaving(true);
        setSaveFailed(false);
        try {
            const ok = await onSave(draftRules);
            if (!mounted.current)
                return;
            if (ok) {
                savingRef.current = false;
                setSaving(false);
                dialogRef.current?.close();
                return;
            }
            setSaveFailed(true);
        }
        finally {
            savingRef.current = false;
            if (mounted.current)
                setSaving(false);
        }
    };
    const activeDraftRules = useMemo(() => draftRules.filter(r => r.disabled !== true), [draftRules]);
    return (_jsxs("dialog", { ref: dialogRef, tabIndex: -1, autoFocus: true, className: `${shared['dialog']} ${css.dialog}`, "aria-labelledby": "token-usage-peak-rules-title", "data-peak-rules-dialog": "true", onClose: event => { if (event.target === dialogRef.current)
            onClose(); }, onCancel: event => { if (event.target === dialogRef.current && savingRef.current)
            event.preventDefault(); }, onMouseDown: event => { backdropPress.current = event.target === dialogRef.current; }, onClick: event => {
            if (backdropPress.current && event.target === dialogRef.current && !savingRef.current) {
                dialogRef.current?.close();
            }
            backdropPress.current = false;
        }, onKeyDown: event => { if (event.key === 'Escape')
            event.stopPropagation(); }, children: [_jsxs("div", { className: shared['dialogHead'], children: [_jsxs("div", { className: css.headerLeft, children: [mode === 'edit' ? (_jsx("button", { type: "button", className: css.smallBtn, onClick: () => { setMode('list'); }, children: t('card.peakRules.backList') })) : null, _jsxs("span", { className: css.titleWithHint, children: [_jsx("h2", { id: "token-usage-peak-rules-title", className: `${shared['dialogTitle']} ${css.dialogHeading}`, children: mode === 'edit'
                                            ? t(editingId !== null ? 'card.peakRules.editorEditTitle' : 'card.peakRules.editorAddTitle')
                                            : t('card.peakRules.dialogTitle') }), mode === 'list' ? (_jsx(HelpBadge, { label: t('card.peakRules.dialogHint'), ariaLabel: t('card.hintBadgeAria') })) : null] })] }), _jsxs("div", { className: css.headerActions, children: [mode === 'list' ? (_jsx("button", { type: "button", className: css.addRuleBtn, disabled: locked || saving, "data-peak-rules-add": true, onClick: () => { openEditor(null); }, children: t('card.peakRules.addRule') })) : null, _jsx("button", { type: "button", className: shared['dialogClose'], "aria-label": t('card.peakRules.action.close'), disabled: saving, onClick: () => { dialogRef.current?.close(); }, children: "\u2715" })] })] }), readOnly ? _jsx("p", { className: css.note, children: t('card.readOnly') }) : null, _jsx("div", { className: css.body, children: mode === 'list' ? (_jsxs(_Fragment, { children: [sortedDraftRules.length === 0 ? (_jsxs("div", { className: css.emptyBox, "data-peak-rules-empty": "true", children: [_jsx("span", { className: css.emptyTitle, children: t('card.peakRules.emptyTitle') }), _jsx("button", { type: "button", className: css.smallBtn, disabled: locked || saving, onClick: () => { openEditor(null); }, children: t('card.peakRules.emptyAdd') })] })) : (_jsx("div", { className: css.ruleList, "data-peak-rules-list": "true", children: sortedDraftRules.map(rule => {
                                const level = peakRuleScopeLevel(rule);
                                const scopeTitle = formatScopeTitle(rule, providersCatalog.names, t);
                                const winText = rule.windows !== undefined && rule.windows.length > 0
                                    ? t('card.peakRules.windows.peakPrefix', {
                                        windows: rule.windows.map(w => `${fmtMinute(w.startMinute)}–${fmtMinute(w.endMinute)}`).join(', '),
                                    })
                                    : t('card.peakRules.windows.inheritShort');
                                const offText = rule.offDays !== undefined && rule.offDays.length > 0
                                    ? t('card.peakRules.days.offDaysCount', { count: String(rule.offDays.length) })
                                    : rule.inheritOfficialCalendar !== false
                                        ? t('card.peakRules.days.calendarInherited')
                                        : t('card.peakRules.days.noOffDays');
                                return (_jsxs("div", { className: rule.disabled === true ? `${css.ruleCard} ${css.ruleCardDisabled}` : css.ruleCard, "data-peak-rule-row": rule.id, children: [_jsxs("div", { className: css.ruleTop, children: [_jsxs("div", { className: css.ruleIdentity, children: [_jsx("span", { className: css.scopeBadge, children: scopeLevelLabel(level, t) }), _jsx("span", { className: css.ruleTitle, children: scopeTitle }), rule.peakMultiplier !== undefined ? (_jsx("span", { className: css.peakBadge, children: t('card.peakRules.advanced.customTag', { mult: formatCostMultiplier(rule.peakMultiplier) }) })) : null] }), _jsxs("div", { className: css.ruleControls, children: [_jsx(Switch, { checked: rule.disabled !== true, disabled: locked || saving, className: css.compactSwitch, label: t('card.peakRules.action.toggleAria', { scope: scopeTitle }), onChange: checked => {
                                                                setDraftRules(prev => prev.map(item => (item.id === rule.id
                                                                    ? (checked
                                                                        ? (() => { const { disabled: _d, ...rest } = item; return rest; })()
                                                                        : { ...item, disabled: true })
                                                                    : item)));
                                                                setSaveFailed(false);
                                                            } }), _jsx("button", { type: "button", className: css.smallBtn, disabled: locked || saving, onClick: () => { openEditor(rule); }, children: t('card.peakRules.action.edit') }), _jsx("button", { type: "button", className: `${css.smallBtn} ${css.smallBtnDanger}`, disabled: locked || saving, onClick: () => {
                                                                setDraftRules(prev => prev.filter(item => item.id !== rule.id));
                                                                setSaveFailed(false);
                                                            }, children: t('card.peakRules.action.delete') })] })] }), _jsxs("div", { className: css.ruleMeta, children: [_jsx("span", { children: formatUtcOffset(rule.tzOffsetHours ?? SLOT_TZ_OFFSET_HOURS) }), _jsx("span", { children: "\u00B7" }), _jsx("span", { className: css.ruleMetaStrong, children: winText }), _jsx("span", { children: "\u00B7" }), _jsx("span", { children: formatDaysLabel(rule.daysOfWeek, t) }), _jsx("span", { children: "\u00B7" }), _jsx("span", { children: offText })] })] }, rule.id));
                            }) })), _jsxs("div", { className: css.cloudSection, "data-peak-rules-cloud": "true", children: [_jsxs("div", { className: css.cloudHead, children: [_jsxs("span", { className: css.titleWithHint, children: [_jsx("span", { className: css.cloudTitle, children: t('card.peakRules.cloudTitle') }), _jsx("span", { className: css.mutedBadge, children: t('card.peakRules.cloudReadOnly') }), _jsx(HelpBadge, { label: t('card.peakRules.cloudHint'), ariaLabel: t('card.hintBadgeAria') })] }), cloudCatalog.feedVersion !== undefined ? (_jsx("span", { className: css.cloudVersion, children: t('card.peakRules.cloudVersion', { version: String(cloudCatalog.feedVersion) }) })) : null] }), cloudCatalog.status === 'loading' ? (_jsx("p", { className: css.cloudEmpty, children: t('card.peakRules.cloudLoading') })) : cloudCatalog.status === 'unavailable' ? (_jsx("p", { className: css.cloudEmpty, children: t('card.peakRules.cloudUnavailable') })) : cloudDefaults.length === 0 ? (_jsx("p", { className: css.cloudEmpty, children: t('card.peakRules.cloudNone') })) : (cloudDefaults.map(group => {
                                    const affecting = activeDraftRules.filter(rule => rule.model === undefined || group.models.some(m => m.toLowerCase() === rule.model.toLowerCase()));
                                    const overriddenAll = affecting.some(r => r.provider === undefined && r.model === undefined);
                                    const overrideBadgeText = overriddenAll
                                        ? t('card.peakRules.cloudOverriddenAll')
                                        : affecting.length > 0
                                            ? t('card.peakRules.cloudOverriddenPartial')
                                            : null;
                                    const overrideTip = overriddenAll
                                        ? t('card.peakRules.cloudOverriddenAllTip')
                                        : t('card.peakRules.cloudOverriddenPartialTip', {
                                            scopes: affecting.map(r => formatScopeTitle(r, providersCatalog.names, t)).join(t('pricing.windowSep')),
                                        });
                                    const windowsText = group.slot.windows
                                        .map(w => `${fmtMinute(w.startMinute)}–${fmtMinute(w.endMinute)}`)
                                        .join(', ');
                                    return (_jsxs("div", { className: css.cloudCard, "aria-readonly": "true", "data-cloud-default-group": "true", children: [_jsxs("div", { className: css.ruleTop, children: [_jsxs("div", { className: css.ruleIdentity, children: [group.models.map(modelId => (_jsx("code", { className: css.modelCodeBadge, children: modelId }, modelId))), overrideBadgeText !== null ? (_jsx(HoverHint, { label: overrideTip, side: "top", align: "start", maxWidth: 340, children: _jsx("span", { className: css.mutedBadge, tabIndex: 0, role: "note", children: overrideBadgeText }) })) : null] }), group.multiplier !== undefined ? (_jsx("span", { className: css.peakBadge, children: t('card.peakRules.advanced.customTag', { mult: formatCostMultiplier(group.multiplier) }) })) : null] }), _jsxs("div", { className: css.ruleMeta, children: [_jsx("span", { children: formatUtcOffset(group.slot.tzOffsetHours ?? SLOT_TZ_OFFSET_HOURS) }), _jsx("span", { children: "\u00B7" }), _jsx("span", { className: css.ruleMetaStrong, children: t('card.peakRules.windows.peakPrefix', { windows: windowsText }) }), _jsx("span", { children: "\u00B7" }), _jsx("span", { children: formatDaysLabel(group.slot.daysOfWeek, t) }), group.hasHolidayCalendar ? (_jsxs(_Fragment, { children: [_jsx("span", { children: "\u00B7" }), _jsx("span", { children: t('card.peakRules.cloudHolidays') })] })) : null] }), _jsx("div", { className: css.miniBarTrack, "aria-hidden": "true", children: group.slot.windows.map((win, idx) => (_jsx("div", { className: css.miniBarPeak, style: {
                                                        left: `${String((win.startMinute / 1440) * 100)}%`,
                                                        width: `${String(((win.endMinute - win.startMinute) / 1440) * 100)}%`,
                                                    } }, idx))) })] }, group.key));
                                }))] })] })) : (_jsxs("form", { id: "token-usage-peak-rule-form", className: css.form, onSubmit: applyEditorSubmit, children: [_jsxs("div", { className: `${css.section} ${css.sectionFirst}`, children: [_jsxs("div", { className: css.sectionHead, children: [_jsx("span", { className: css.sectionTitle, children: t('card.peakRules.scope.section') }), _jsx("span", { className: css.scopeBadge, children: t('card.peakRules.scope.levelBadge', {
                                                level: String(editorScopeLevel),
                                                label: scopeLevelLabel(editorScopeLevel, t),
                                            }) })] }), _jsxs("div", { className: css.twoCol, children: [_jsxs("div", { className: css.fieldCol, children: [_jsx("label", { className: css.fieldLabel, htmlFor: "peak-rule-provider", children: t('card.peakRules.scope.providerLabel') }), _jsx("div", { className: css.selectWrap, children: _jsx(MenuSelect, { id: "peak-rule-provider", ariaLabel: t('card.peakRules.scope.providerLabel'), value: providerSelect, options: providerMenuOptions, fullWidth: true, floating: true, searchable: true, searchPlaceholder: t('card.peakRules.scope.providerSearch'), emptyText: t('card.peakRules.searchEmpty'), pinnedBottomValues: PINNED_CUSTOM, onChange: next => { setProviderSelect(next); setEditorError(null); } }) }), providerSelect === CUSTOM_OPTION ? (_jsx("input", { type: "text", className: css.input, value: providerCustom, placeholder: t('card.peakRules.scope.providerPlaceholder'), onChange: e => { setProviderCustom(e.target.value); setEditorError(null); } })) : null] }), _jsxs("div", { className: css.fieldCol, children: [_jsx("label", { className: css.fieldLabel, htmlFor: "peak-rule-model", children: t('card.peakRules.scope.modelLabel') }), _jsx("div", { className: css.selectWrap, children: _jsx(MenuSelect, { id: "peak-rule-model", ariaLabel: t('card.peakRules.scope.modelLabel'), value: modelSelect, options: modelMenuOptions, fullWidth: true, floating: true, searchable: true, searchPlaceholder: t('card.peakRules.scope.modelSearch'), emptyText: t('card.peakRules.searchEmpty'), pinnedBottomValues: PINNED_CUSTOM, onChange: next => { setModelSelect(next); setEditorError(null); } }) }), modelSelect === CUSTOM_OPTION ? (_jsx("input", { type: "text", className: css.input, value: modelCustom, placeholder: t('card.peakRules.scope.modelPlaceholder'), onChange: e => { setModelCustom(e.target.value); setEditorError(null); } })) : null] })] }), conflictingRule !== undefined ? (_jsx("p", { className: css.errorText, role: "alert", children: t('card.peakRules.scope.conflict', {
                                        scope: formatScopeTitle(conflictingRule, providersCatalog.names, t),
                                    }) })) : null] }), _jsxs("div", { className: css.section, children: [_jsxs("div", { className: css.sectionHead, children: [_jsx("label", { className: css.sectionTitle, htmlFor: "peak-rule-tz", children: t('card.peakRules.tz.section') }), _jsx("button", { type: "button", className: css.linkBtn, onClick: () => {
                                                const localOffset = Math.round((-new Date().getTimezoneOffset() / 60) * 4) / 4;
                                                setTzSelect(String(localOffset));
                                            }, children: t('card.peakRules.tz.useLocal') })] }), _jsx("div", { className: css.selectWrap, children: _jsx(MenuSelect, { id: "peak-rule-tz", ariaLabel: t('card.peakRules.tz.section'), value: tzSelect, options: tzMenuOptions, fullWidth: true, floating: true, searchable: true, searchPlaceholder: t('card.peakRules.tz.search'), emptyText: t('card.peakRules.searchEmpty'), onChange: next => { setTzSelect(next); } }) })] }), _jsxs("div", { className: css.section, children: [_jsxs("div", { className: css.sectionHead, children: [_jsxs("span", { className: css.titleWithHint, children: [_jsx("span", { className: css.sectionTitle, children: t('card.peakRules.windows.section') }), _jsx(HelpBadge, { label: t('card.peakRules.windows.hint'), ariaLabel: t('card.hintBadgeAria') })] }), _jsx("button", { type: "button", className: css.smallBtn, onClick: () => {
                                                setWindows(prev => [...prev, { startMinute: 1140, endMinute: 1320 }]);
                                                setEditorError(null);
                                            }, children: t('card.peakRules.windows.add') })] }), windows.length === 0 ? (_jsx("div", { className: css.windowEmpty, children: t('card.peakRules.windows.empty') })) : (windows.map((win, idx) => (_jsxs("div", { className: css.windowRow, children: [_jsx(TimePicker, { valueMinute: win.startMinute, ariaLabel: `${t('card.peakRules.windows.startAria')} #${String(idx + 1)}`, hourLabel: t('card.peakRules.time.hour'), minuteLabel: t('card.peakRules.time.minute'), doneLabel: t('card.peakRules.time.done'), onChange: next => {
                                                setWindows(prev => prev.map((item, i) => (i === idx ? { ...item, startMinute: next } : item)));
                                                setEditorError(null);
                                            } }), _jsx("span", { className: css.windowSep, children: t('card.peakRules.windows.to') }), _jsx(TimePicker, { valueMinute: win.endMinute, allowEndOfDay: true, ariaLabel: `${t('card.peakRules.windows.endAria')} #${String(idx + 1)}`, hourLabel: t('card.peakRules.time.hour'), minuteLabel: t('card.peakRules.time.minute'), doneLabel: t('card.peakRules.time.done'), onChange: next => {
                                                const normalizedEnd = next === 0 ? 1440 : next;
                                                setWindows(prev => prev.map((item, i) => (i === idx ? { ...item, endMinute: normalizedEnd } : item)));
                                                setEditorError(null);
                                            } }), win.startMinute > win.endMinute ? (_jsx("span", { className: css.peakBadge, children: t('card.peakRules.windows.crossMidnight') })) : null, _jsx("button", { type: "button", className: `${css.smallBtn} ${css.smallBtnDanger}`, onClick: () => {
                                                setWindows(prev => prev.filter((_, i) => i !== idx));
                                                setEditorError(null);
                                            }, children: t('card.peakRules.windows.remove') })] }, idx)))), _jsxs("div", { className: css.previewMeta, children: [_jsx("span", { children: t('card.peakRules.windows.previewTitle') }), _jsxs("span", { className: css.legendGroup, children: [_jsxs("span", { className: css.legendItem, children: [_jsx("span", { className: css.legendSwatchPeak }), t('card.peakRules.windows.legendPeak')] }), _jsxs("span", { className: css.legendItem, children: [_jsx("span", { className: css.legendSwatchOffPeak }), t('card.peakRules.windows.legendOffPeak')] })] })] }), _jsx("div", { className: css.miniBarTrackEditor, "aria-hidden": "true", children: normalizedPreviewWindows.map((win, idx) => (_jsx("div", { className: css.miniBarPeak, style: {
                                            left: `${String((win.startMinute / 1440) * 100)}%`,
                                            width: `${String(((win.endMinute - win.startMinute) / 1440) * 100)}%`,
                                        } }, idx))) }), _jsxs("div", { className: css.miniBarAxis, "aria-hidden": "true", children: [_jsx("span", { children: "00:00" }), _jsx("span", { children: "06:00" }), _jsx("span", { children: "12:00" }), _jsx("span", { children: "18:00" }), _jsx("span", { children: "24:00" })] })] }), _jsxs("div", { className: css.section, children: [_jsxs("div", { className: css.sectionHead, children: [_jsxs("span", { className: css.titleWithHint, children: [_jsx("span", { className: css.sectionTitle, children: t('card.peakRules.days.section') }), _jsx(HelpBadge, { label: t('card.peakRules.days.hint'), ariaLabel: t('card.hintBadgeAria') })] }), _jsxs("div", { className: css.chipRow, children: [_jsx("button", { type: "button", className: css.smallBtn, onClick: () => { setDaysOfWeek([1, 2, 3, 4, 5]); }, children: t('card.peakRules.days.workdays') }), _jsx("button", { type: "button", className: css.smallBtn, onClick: () => { setDaysOfWeek([1, 2, 3, 4, 5, 6, 7]); }, children: t('card.peakRules.days.everyday') })] })] }), _jsx("div", { className: css.chipRow, children: [1, 2, 3, 4, 5, 6, 7].map(day => {
                                        const active = daysOfWeek.includes(day);
                                        return (_jsx("button", { type: "button", className: active ? `${css.dayBtn} ${css.dayBtnActive}` : css.dayBtn, "aria-pressed": active, onClick: () => {
                                                setDaysOfWeek(prev => prev.includes(day)
                                                    ? prev.filter(d => d !== day)
                                                    : [...prev, day].sort((a, b) => a - b));
                                            }, children: t(WEEKDAY_KEYS[day - 1]) }, day));
                                    }) }), _jsxs("label", { className: css.checkRow, children: [_jsx("input", { type: "checkbox", checked: inheritCalendar, onChange: e => { setInheritCalendar(e.target.checked); } }), _jsx("span", { children: t('card.peakRules.days.inheritCalendar') })] }), _jsxs("div", { className: css.chipRow, children: [_jsx(OffDayPicker, { selectedDays: offDays, triggerLabel: t('card.peakRules.days.addOffDay'), ariaLabel: t('card.peakRules.days.pickDateAria'), todayLabel: t('card.peakRules.days.today'), doneLabel: t('card.peakRules.time.done'), t: t, onToggleDay: day => {
                                                setOffDays(prev => (prev.includes(day)
                                                    ? prev.filter(item => item !== day)
                                                    : [...prev, day].sort()));
                                            } }), offDays.map(date => (_jsxs("span", { className: css.dateChip, children: [date, _jsx("button", { type: "button", className: css.dateChipRemove, "aria-label": t('card.peakRules.days.removeDateAria', { date }), onClick: () => { setOffDays(prev => prev.filter(item => item !== date)); }, children: "\u00D7" })] }, date)))] })] }), _jsxs("div", { className: css.section, children: [isFlatSelectedModel && multiplierText.trim() === '' && !advancedOpen ? (_jsxs("div", { className: css.flatHintBar, "data-flat-model-hint": "true", children: [_jsx("span", { children: t('card.peakRules.advanced.flatModelHint') }), _jsx("button", { type: "button", className: css.linkBtn, onClick: () => { setAdvancedOpen(true); }, children: t('card.peakRules.advanced.flatModelAction') })] })) : null, _jsxs("div", { className: css.advancedToggleRow, children: [_jsxs("button", { type: "button", className: css.advancedToggle, "aria-expanded": advancedOpen, "data-peak-rules-advanced-toggle": true, onClick: () => { setAdvancedOpen(prev => !prev); }, children: [_jsx("span", { children: advancedOpen ? '▾' : '▸' }), _jsx("span", { children: t('card.peakRules.advanced.title') }), _jsx("span", { className: multiplierText.trim() !== '' ? css.peakBadge : css.mutedBadge, children: multiplierText.trim() !== ''
                                                        ? t('card.peakRules.advanced.customTag', { mult: multiplierText.trim() })
                                                        : t('card.peakRules.advanced.defaultTag') })] }), _jsx(HelpBadge, { label: t('card.peakRules.advanced.hint'), ariaLabel: t('card.hintBadgeAria') })] }), advancedOpen ? (_jsxs("div", { className: css.advancedBox, "data-peak-rules-advanced-box": "true", children: [_jsx("button", { type: "button", className: multiplierText.trim() === '' ? `${css.smallBtn} ${css.smallBtnActive}` : css.smallBtn, onClick: () => { setMultiplierText(''); setEditorError(null); }, children: t('card.peakRules.advanced.inheritOfficial') }), PEAK_RULE_MULTIPLIER_PRESETS.map(preset => {
                                            const text = formatCostMultiplier(preset);
                                            const active = multiplierText.trim() === text;
                                            return (_jsx("button", { type: "button", className: active ? `${css.smallBtn} ${css.smallBtnActive}` : css.smallBtn, onClick: () => { setMultiplierText(text); setEditorError(null); }, children: `${text}×` }, preset));
                                        }), _jsx("input", { type: "text", inputMode: "decimal", className: css.multInput, placeholder: t('card.peakRules.advanced.placeholder'), value: multiplierText, onChange: e => { setMultiplierText(e.target.value); setEditorError(null); } })] })) : null] }), editorError !== null ? (_jsx("p", { className: css.errorText, role: "alert", children: editorError })) : null] })) }), saveFailed && mode === 'list' ? (_jsx("p", { className: css.errorText, role: "alert", children: t('card.peakRules.saveFailed') })) : null, _jsx("div", { className: css.footer, children: mode === 'list' ? (_jsxs(_Fragment, { children: [draftRules.length > 0 ? (_jsx("button", { type: "button", className: css.smallBtn, disabled: locked || saving, onClick: () => { setDraftRules([]); setSaveFailed(false); }, children: t('card.peakRules.action.clearAll') })) : _jsx("span", {}), _jsxs("div", { className: css.footerActions, children: [_jsx("button", { type: "button", className: css.cancelBtn, disabled: saving, onClick: () => { dialogRef.current?.close(); }, children: t('card.peakRules.action.cancel') }), _jsx("button", { type: "button", className: css.saveBtn, disabled: locked || saving || !dirty, "data-peak-rules-save": true, onClick: () => { void handleSaveDialog(); }, children: saving ? t('card.peakRules.action.saving') : t('card.peakRules.action.save') })] })] })) : (_jsxs("div", { className: css.footerActions, children: [_jsx("button", { type: "button", className: css.cancelBtn, onClick: () => { setMode('list'); }, children: t('card.peakRules.action.cancel') }), _jsx("button", { type: "button", className: css.saveBtn, disabled: locked || saving || conflictingRule !== undefined, "data-peak-rules-apply": true, onClick: () => { applyEditorSubmit(); }, children: t('card.peakRules.action.apply') })] })) })] }));
}
//# sourceMappingURL=PeakRulesDialog.js.map