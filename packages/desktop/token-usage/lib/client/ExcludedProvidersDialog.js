import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Secondary management dialog for per-provider cost billing exclusions opened
 * from the `TokenUsageCard` settings form.
 *
 * Uses a native `<dialog>` (Esc closes, focus returns to opener, backdrop dims)
 * and loads the lightweight `fields=providers` route lazily on open so the
 * settings card stays compact and incurs zero extra network traffic until the
 * user chooses to manage providers.
 *
 * @module token-usage/client/ExcludedProvidersDialog
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import { PROVIDER_COST_MULTIPLIER_MAX, PROVIDER_COST_MULTIPLIER_MIN, PROVIDER_COST_MULTIPLIER_PRESETS, excludedCostProvidersEqual, formatCostMultiplier, normalizeExcludedCostProviders, normalizeProviderCostMultipliers, providerCostMultipliersEqual, } from "../wire.js";
import { localizedProviderLabel } from "./format.js";
import { fetchStats } from "./stats-client.js";
import shared from './PricingDialog.module.css';
import css from './ExcludedProvidersDialog.module.css';
/** Threshold above which a filter input appears inside the provider dialog. */
const SEARCH_THRESHOLD = 6;
const MULTIPLIER_EPS = 1e-9;
function parseMultiplierInput(raw) {
    const trimmed = raw.trim();
    if (trimmed === '')
        return { kind: 'value', value: 1 };
    if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(trimmed))
        return { kind: 'invalid' };
    const value = Number(trimmed);
    if (!Number.isFinite(value) || value < PROVIDER_COST_MULTIPLIER_MIN || value > PROVIDER_COST_MULTIPLIER_MAX) {
        return { kind: 'invalid' };
    }
    return { kind: 'value', value };
}
/** Shared summary copy for the settings card and dialog footer. */
export function formatProviderCostSummary(excludedCostProviders, providerCostMultipliers, t) {
    const excludedSet = new Set(excludedCostProviders);
    const excludedCount = excludedCostProviders.length;
    const normalizedMultipliers = normalizeProviderCostMultipliers(providerCostMultipliers);
    const multiplierCount = Object.keys(normalizedMultipliers).filter(key => !excludedSet.has(key)).length;
    if (multiplierCount === 0) {
        return excludedCount > 0
            ? t('card.excludedProviders.summaryExcluded', { count: String(excludedCount) })
            : t('card.excludedProviders.summaryAll');
    }
    return excludedCount > 0
        ? t('card.excludedProviders.summaryExcludedAndMultipliers', {
            excluded: String(excludedCount),
            multipliers: String(multiplierCount),
        })
        : t('card.excludedProviders.summaryMultipliers', { count: String(multiplierCount) });
}
/**
 * Secondary `<dialog>` listing the union of ledger providers and configured
 * excluded route keys, with per-provider switches and explicit Cancel/Save.
 */
export function ExcludedProvidersDialog({ excludedCostProviders, providerCostMultipliers, locked, readOnly, onSave, onSaveAll, onClose, t, }) {
    const dialogRef = useRef(null);
    const backdropPress = useRef(false);
    const mounted = useRef(true);
    const savingRef = useRef(false);
    const opener = useRef(typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null);
    const effective = useMemo(() => normalizeExcludedCostProviders(excludedCostProviders), [excludedCostProviders]);
    const effectiveMultipliers = useMemo(() => normalizeProviderCostMultipliers(providerCostMultipliers), [providerCostMultipliers]);
    const [draft, setDraft] = useState(undefined);
    const [multiplierDrafts, setMultiplierDrafts] = useState({});
    const [retainedOrphans, setRetainedOrphans] = useState([]);
    const [query, setQuery] = useState('');
    const [saving, setSaving] = useState(false);
    const [saveFailed, setSaveFailed] = useState(false);
    const [ledger, setLedger] = useState({
        status: 'loading',
        keys: [],
        names: {},
    });
    // Open as a top-layer modal dialog on mount and restore focus on unmount.
    useEffect(() => {
        mounted.current = true;
        const dialog = dialogRef.current;
        if (dialog !== null && !dialog.open)
            dialog.showModal();
        return () => {
            mounted.current = false;
            if (opener.current?.isConnected)
                opener.current.focus();
        };
    }, []);
    // Lazily fetch the full-ledger named providers list on dialog open.
    useEffect(() => {
        const controller = new AbortController();
        void (async () => {
            try {
                const payload = await fetchStats({ intent: 'providers' }, { signal: controller.signal });
                if (controller.signal.aborted)
                    return;
                const keys = [];
                for (const row of payload.byProvider) {
                    if (row.provider !== '' && !keys.includes(row.provider)) {
                        keys.push(row.provider);
                    }
                }
                const names = payload.providerNames !== undefined
                    ? { ...payload.providerNames }
                    : {};
                setLedger({ status: 'loaded', keys, names });
            }
            catch {
                if (!controller.signal.aborted) {
                    setLedger({ status: 'failed', keys: [], names: {} });
                }
            }
        })();
        return () => { controller.abort(); };
    }, []);
    const currentExcluded = draft ?? effective;
    const excludedSet = useMemo(() => new Set(currentExcluded), [currentExcluded]);
    const excludedDirty = draft !== undefined && !excludedCostProvidersEqual(draft, effective);
    const multiplierEvaluation = useMemo(() => {
        const nextMap = { ...effectiveMultipliers };
        const invalidKeys = new Set();
        for (const [key, rawText] of Object.entries(multiplierDrafts)) {
            if (excludedSet.has(key))
                continue;
            const parsed = parseMultiplierInput(rawText);
            if (parsed.kind === 'invalid') {
                invalidKeys.add(key);
                continue;
            }
            if (Math.abs(parsed.value - 1) < MULTIPLIER_EPS) {
                delete nextMap[key];
            }
            else {
                nextMap[key] = parsed.value;
            }
        }
        const normalizedNext = normalizeProviderCostMultipliers(nextMap);
        return {
            nextMultipliers: normalizedNext,
            invalidKeys,
            hasInvalid: invalidKeys.size > 0,
            dirty: !providerCostMultipliersEqual(normalizedNext, effectiveMultipliers),
        };
    }, [effectiveMultipliers, multiplierDrafts, excludedSet]);
    const dirty = excludedDirty || multiplierEvaluation.dirty;
    const ledgerSet = useMemo(() => new Set(ledger.keys), [ledger.keys]);
    const unionKeys = useMemo(() => {
        const keys = [];
        for (const key of ledger.keys) {
            if (key !== '' && !keys.includes(key))
                keys.push(key);
        }
        for (const key of effective) {
            if (key !== '' && !keys.includes(key))
                keys.push(key);
        }
        for (const key of Object.keys(effectiveMultipliers)) {
            if (key !== '' && !keys.includes(key))
                keys.push(key);
        }
        for (const key of currentExcluded) {
            if (key !== '' && !keys.includes(key))
                keys.push(key);
        }
        for (const key of retainedOrphans) {
            if (key !== '' && !keys.includes(key))
                keys.push(key);
        }
        return keys;
    }, [ledger.keys, effective, effectiveMultipliers, currentExcluded, retainedOrphans]);
    const showSearch = unionKeys.length >= SEARCH_THRESHOLD;
    const normalizedQuery = query.trim().toLowerCase();
    const visibleKeys = useMemo(() => {
        if (!showSearch || normalizedQuery === '')
            return unionKeys;
        return unionKeys.filter(key => {
            const displayName = localizedProviderLabel(key, ledger.names[key], t).toLowerCase();
            return displayName.includes(normalizedQuery) || key.toLowerCase().includes(normalizedQuery);
        });
    }, [showSearch, normalizedQuery, unionKeys, ledger.names, t]);
    const hasNoHistory = ledger.status === 'loaded' && unionKeys.some(key => !ledgerSet.has(key));
    const toggleProvider = (providerKey, includeInCost, noHistory) => {
        if (locked || savingRef.current)
            return;
        if (includeInCost && noHistory) {
            setRetainedOrphans(prev => (prev.includes(providerKey) ? prev : [...prev, providerKey]));
        }
        const base = draft ?? effective;
        const next = includeInCost
            ? base.filter(key => key !== providerKey)
            : normalizeExcludedCostProviders([...base, providerKey]);
        setDraft(excludedCostProvidersEqual(next, effective) ? undefined : next);
        setSaveFailed(false);
    };
    const setProviderMultiplierText = (providerKey, text, noHistory) => {
        if (locked || savingRef.current)
            return;
        if (noHistory && text.trim() === '1') {
            setRetainedOrphans(prev => (prev.includes(providerKey) ? prev : [...prev, providerKey]));
        }
        setMultiplierDrafts(prev => ({ ...prev, [providerKey]: text }));
        setSaveFailed(false);
    };
    const handleSave = async () => {
        if (locked || !dirty || multiplierEvaluation.hasInvalid || savingRef.current)
            return;
        savingRef.current = true;
        setSaving(true);
        setSaveFailed(false);
        try {
            const ok = onSaveAll !== undefined
                ? await onSaveAll(currentExcluded, multiplierEvaluation.nextMultipliers)
                : await onSave(currentExcluded);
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
        catch {
            if (mounted.current)
                setSaveFailed(true);
        }
        finally {
            savingRef.current = false;
            if (mounted.current)
                setSaving(false);
        }
    };
    const closeDialog = () => {
        if (savingRef.current)
            return;
        dialogRef.current?.close();
    };
    return (_jsxs("dialog", { ref: dialogRef, className: `${shared.dialog} ${css.dialog}`, "aria-label": t('card.excludedProviders.dialogTitle'), "data-excluded-providers-dialog": "true", onClose: event => { if (event.target === dialogRef.current)
            onClose(); }, onCancel: event => { if (event.target === dialogRef.current && savingRef.current)
            event.preventDefault(); }, onMouseDown: event => { backdropPress.current = event.target === dialogRef.current; }, onClick: event => {
            if (event.target === dialogRef.current && backdropPress.current && !savingRef.current) {
                dialogRef.current?.close();
            }
        }, onKeyDown: event => { if (event.key === 'Escape')
            event.stopPropagation(); }, children: [_jsxs("div", { className: shared.dialogHead, children: [_jsx("h2", { className: shared.dialogTitle, children: t('card.excludedProviders.dialogTitle') }), _jsx("button", { type: "button", className: shared.dialogClose, "aria-label": t('card.excludedProviders.close'), disabled: saving, onClick: closeDialog, children: "\u2715" })] }), _jsx("p", { className: css.hint, children: t('card.excludedProviders.hint') }), readOnly ? _jsx("p", { className: css.note, role: "status", children: t('card.readOnly') }) : null, showSearch
                ? (_jsx("input", { type: "search", className: css.searchInput, placeholder: t('card.excludedProviders.searchPlaceholder'), "aria-label": t('card.excludedProviders.searchPlaceholder'), value: query, onChange: event => { setQuery(event.target.value); } }))
                : null, _jsx("div", { className: css.body, children: ledger.status === 'failed' && unionKeys.length === 0
                    ? _jsx("p", { className: css.error, role: "alert", children: t('card.excludedProviders.loadFailed') })
                    : ledger.status === 'loading' && unionKeys.length === 0
                        ? _jsx("p", { className: css.empty, role: "status", children: t('card.excludedProviders.loading') })
                        : unionKeys.length === 0
                            ? _jsx("p", { className: css.empty, children: t('card.excludedProviders.empty') })
                            : visibleKeys.length === 0
                                ? _jsx("p", { className: css.empty, children: t('card.excludedProviders.noMatch') })
                                : (_jsxs(_Fragment, { children: [ledger.status === 'failed'
                                            ? _jsx("p", { className: css.error, role: "alert", children: t('card.excludedProviders.loadFailed') })
                                            : null, _jsx("div", { className: css.providerList, role: "list", "aria-label": t('card.excludedProviders.title'), children: visibleKeys.map(providerKey => {
                                                const displayName = localizedProviderLabel(providerKey, ledger.names[providerKey], t);
                                                const included = !excludedSet.has(providerKey);
                                                const noHistory = ledger.status === 'loaded' && !ledgerSet.has(providerKey);
                                                const rawMultiplierText = Object.hasOwn(multiplierDrafts, providerKey)
                                                    ? multiplierDrafts[providerKey]
                                                    : effectiveMultipliers[providerKey] !== undefined
                                                        ? formatCostMultiplier(effectiveMultipliers[providerKey])
                                                        : '';
                                                const parsedMultiplier = parseMultiplierInput(rawMultiplierText);
                                                const isMultiplierInvalid = included && parsedMultiplier.kind === 'invalid';
                                                const effectiveInputMultiplier = parsedMultiplier.kind === 'value' ? parsedMultiplier.value : undefined;
                                                const multiplierDisabled = locked || saving || !included;
                                                return (_jsxs("div", { className: css.providerRow, role: "listitem", "data-provider-key": providerKey, children: [_jsxs("div", { className: css.providerTop, children: [_jsxs("span", { className: css.providerIdentity, children: [_jsx("span", { className: css.providerName, title: providerKey, children: displayName }), displayName !== providerKey
                                                                            ? _jsx("span", { className: css.providerKeyTag, children: providerKey })
                                                                            : null, !included
                                                                            ? (_jsx("span", { className: css.excludedBadge, "data-excluded-badge": "true", children: t('providerCost.excludedBadge') }))
                                                                            : null, noHistory
                                                                            ? (_jsx("span", { className: css.noHistoryBadge, title: t('card.excludedProviders.noHistoryHint'), children: t('card.excludedProviders.noHistory') }))
                                                                            : null] }), _jsxs("label", { className: included ? `${css.providerSwitch} ${css.providerSwitchOn}` : css.providerSwitch, children: [_jsx(Switch, { className: css.compactSwitch, checked: included, label: t('providerCost.toggleAria', { provider: displayName }), disabled: locked || saving, onChange: nextInclude => { toggleProvider(providerKey, nextInclude, noHistory); } }), _jsx("span", { className: css.providerSwitchLabel, "aria-hidden": "true", children: t('providerCost.toggleLabel') })] })] }), _jsxs("div", { className: multiplierDisabled ? `${css.multiplierRow} ${css.multiplierRowDisabled}` : css.multiplierRow, children: [_jsx("span", { className: css.multiplierLabel, children: t('card.excludedProviders.multiplierLabel') }), _jsx("div", { className: css.presetGroup, role: "group", "aria-label": t('card.excludedProviders.multiplierAria', { provider: displayName }), children: PROVIDER_COST_MULTIPLIER_PRESETS.map(preset => {
                                                                        const active = included && effectiveInputMultiplier !== undefined && Math.abs(effectiveInputMultiplier - preset) < MULTIPLIER_EPS;
                                                                        const label = `${formatCostMultiplier(preset)}×`;
                                                                        return (_jsx("button", { type: "button", className: active ? `${css.presetBtn} ${css.presetBtnActive}` : css.presetBtn, "aria-pressed": active, "aria-label": t('card.excludedProviders.multiplierPresetAria', {
                                                                                provider: displayName,
                                                                                multiplier: formatCostMultiplier(preset),
                                                                            }), disabled: multiplierDisabled, onClick: () => {
                                                                                setProviderMultiplierText(providerKey, preset === 1 ? '' : String(preset), noHistory);
                                                                            }, children: label }, preset));
                                                                    }) }), _jsx("input", { type: "number", inputMode: "decimal", step: "any", min: PROVIDER_COST_MULTIPLIER_MIN, max: PROVIDER_COST_MULTIPLIER_MAX, placeholder: "1", className: isMultiplierInvalid ? `${css.multiplierInput} ${css.multiplierInputInvalid}` : css.multiplierInput, "aria-label": t('card.excludedProviders.multiplierAria', { provider: displayName }), "aria-invalid": isMultiplierInvalid || undefined, "data-multiplier-input": providerKey, value: rawMultiplierText, disabled: multiplierDisabled, onChange: event => {
                                                                        setProviderMultiplierText(providerKey, event.target.value, noHistory);
                                                                    } }), !included
                                                                    ? _jsx("span", { className: css.multiplierExcludedHint, children: t('card.excludedProviders.multiplierExcludedHint') })
                                                                    : null] }), isMultiplierInvalid
                                                            ? (_jsx("p", { className: css.multiplierError, role: "alert", children: t('card.excludedProviders.multiplierInvalid', {
                                                                    min: String(PROVIDER_COST_MULTIPLIER_MIN),
                                                                    max: String(PROVIDER_COST_MULTIPLIER_MAX),
                                                                }) }))
                                                            : null] }, providerKey));
                                            }) })] })) }), hasNoHistory
                ? _jsx("p", { className: css.noHistoryNote, children: t('card.excludedProviders.noHistoryHint') })
                : null, _jsxs("div", { className: css.footer, children: [saveFailed
                        ? _jsx("p", { className: css.error, role: "alert", children: t('card.excludedProviders.saveFailed') })
                        : (_jsx("span", { className: css.footerSummary, children: formatProviderCostSummary(currentExcluded, multiplierEvaluation.nextMultipliers, t) })), locked
                        ? (_jsx("button", { type: "button", className: css.cancelBtn, onClick: closeDialog, children: t('card.excludedProviders.close') }))
                        : (_jsxs("div", { className: css.footerActions, children: [_jsx("button", { type: "button", className: css.cancelBtn, disabled: saving, onClick: closeDialog, children: t('card.excludedProviders.cancel') }), _jsx("button", { type: "button", className: css.saveBtn, disabled: !dirty || multiplierEvaluation.hasInvalid || saving, onClick: () => { void handleSave(); }, children: t(saving ? 'card.excludedProviders.saving' : 'card.excludedProviders.save') })] }))] })] }));
}
//# sourceMappingURL=ExcludedProvidersDialog.js.map