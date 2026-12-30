import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useId, useRef, useState } from 'react';
import { CUSTOM_PRICING_PATH } from "../wire.js";
import { modelKey } from "../model-resolution.js";
import { useAsyncResource } from "./async-resource.js";
import { formatRate } from "./format.js";
import { CustomPricingRequestError, customPricingChanged } from "./pricing-associations.js";
import shared from './PricingDialog.module.css';
import assocStyles from './PricingAssociations.module.css';
import styles from './CustomPricing.module.css';
async function readJson(url, signal) {
    const response = await fetch(url, { ...(signal !== undefined ? { signal } : {}), cache: 'no-store' });
    if (!response.ok)
        throw new Error(`HTTP ${response.status}`);
    return response.json();
}
function checkCustomPricing(value) {
    if (value === null || typeof value !== 'object' || typeof value.directoryToken !== 'string'
        || !['ready', 'unavailable'].includes(value.storageState) || !Array.isArray(value.prices)
        || typeof value.pricingAvailable !== 'boolean' || typeof value.writesPaused !== 'boolean'
        || (value.storageState === 'ready' && (!Number.isSafeInteger(value.revision) || value.revision < 0))) {
        throw new Error('unexpected custom pricing response');
    }
    return value;
}
function requestMessage(error, t) {
    if (!(error instanceof CustomPricingRequestError))
        return t('customPricing.writeFailed');
    switch (error.code) {
        case 'revision-conflict':
        case 'directory-conflict':
            return t('customPricing.conflict');
        case 'migration-in-progress':
            return t('customPricing.migrating');
        case 'source-automatically-priced':
            return t('customPricing.automaticOnly');
        case 'source-already-associated':
            return t('customPricing.alreadyAssociated');
        case 'pricing-unavailable':
            return t('pricing.unavailable');
        case 'custom-pricing-storage-unavailable':
            return t('customPricing.storageUnavailable');
        default:
            return t('customPricing.writeFailed');
    }
}
function parseOptionalRate(text) {
    const trimmed = text.trim();
    if (trimmed === '')
        return undefined;
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0)
        return null;
    return num;
}
function parseRequiredRate(text) {
    const trimmed = text.trim();
    if (trimmed === '')
        return null;
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0)
        return null;
    return num;
}
export function formatCustomPriceSummary(price) {
    const sym = price.currency === 'USD' ? '$' : '¥';
    const parts = [`${sym}${formatRate(price.inputPerMillion)}`, `${sym}${formatRate(price.outputPerMillion)}`];
    if (price.cacheReadPerMillion !== undefined)
        parts.push(`R:${sym}${formatRate(price.cacheReadPerMillion)}`);
    if (price.cacheWritePerMillion !== undefined)
        parts.push(`W:${sym}${formatRate(price.cacheWritePerMillion)}`);
    return `${parts.join(' / ')} / 1M`;
}
export function CustomPricingDialog({ initialModel, view, t, onClose, returnFocus, }) {
    const dialogRef = useRef(null);
    const idPrefix = useId();
    const backdropPress = useRef(false);
    const mounted = useRef(true);
    const writing = useRef(false);
    const opener = useRef(returnFocus ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null));
    const [editingModel, setEditingModel] = useState(initialModel);
    const defaultCurrency = view.symbol === '$' ? 'USD' : 'CNY';
    const [currency, setCurrency] = useState(defaultCurrency);
    const [inputRate, setInputRate] = useState('');
    const [outputRate, setOutputRate] = useState('');
    const [cacheReadRate, setCacheReadRate] = useState('');
    const [cacheWriteRate, setCacheWriteRate] = useState('');
    const [formInitializedFor, setFormInitializedFor] = useState(null);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState(null);
    const [notice, setNotice] = useState(null);
    const [override, setOverride] = useState(null);
    const [state, retry] = useAsyncResource(async (signal) => {
        const url = CUSTOM_PRICING_PATH + (editingModel !== null ? `?modelId=${encodeURIComponent(editingModel)}` : '');
        const payload = await readJson(url, signal).then(checkCustomPricing);
        return { payload, model: editingModel };
    }, [editingModel], { retryToken: 0 });
    useEffect(() => {
        const dialog = dialogRef.current;
        dialog?.showModal();
        const parent = dialog?.parentElement;
        mounted.current = true;
        return () => {
            mounted.current = false;
            if (opener.current?.isConnected)
                opener.current.focus();
            else
                (parent?.querySelector('[data-custom-pricing-manager]')
                    ?? parent?.querySelector('[data-pricing-overview-trigger]')
                    ?? parent?.querySelector('button'))?.focus();
        };
    }, []);
    const ready = state.status === 'ready' && state.value.model === editingModel;
    const snapshot = override ?? (ready ? state.value.payload : null);
    const currentEntry = editingModel !== null
        ? snapshot?.prices.find(row => modelKey(row.modelId) === modelKey(editingModel))
        : undefined;
    useEffect(() => {
        if (editingModel === null || snapshot === null)
            return;
        if (formInitializedFor === editingModel)
            return;
        setFormInitializedFor(editingModel);
        if (currentEntry !== undefined) {
            setCurrency(currentEntry.currency);
            setInputRate(String(currentEntry.inputPerMillion));
            setOutputRate(String(currentEntry.outputPerMillion));
            setCacheReadRate(currentEntry.cacheReadPerMillion !== undefined ? String(currentEntry.cacheReadPerMillion) : '');
            setCacheWriteRate(currentEntry.cacheWritePerMillion !== undefined ? String(currentEntry.cacheWritePerMillion) : '');
        }
        else {
            setCurrency(snapshot.currency);
            setInputRate('');
            setOutputRate('');
            setCacheReadRate('');
            setCacheWriteRate('');
        }
    }, [editingModel, snapshot, currentEntry, formInitializedFor]);
    const resolution = snapshot?.resolution;
    const cloudMatched = resolution?.automatic !== undefined
        ? resolution.automatic.status === 'matched'
        : (resolution?.status === 'matched' && resolution.method !== 'custom' && resolution.method !== 'manual');
    const writable = ready && snapshot?.storageState === 'ready' && !snapshot.writesPaused && !pending;
    const canSave = writable && snapshot?.pricingAvailable && editingModel !== null
        && !cloudMatched && resolution?.association?.state !== 'active';
    const reload = () => {
        setOverride(null);
        setError(null);
        retry();
    };
    const startEdit = (entry) => {
        setOverride(null);
        setError(null);
        setNotice(null);
        setFormInitializedFor(null);
        setEditingModel(entry.modelId);
    };
    const backToList = () => {
        setOverride(null);
        setError(null);
        setNotice(null);
        setFormInitializedFor(null);
        setEditingModel(null);
    };
    const save = async () => {
        if (writing.current || snapshot === null || snapshot.revision === null || editingModel === null)
            return;
        const parsedInput = parseRequiredRate(inputRate);
        const parsedOutput = parseRequiredRate(outputRate);
        const parsedCacheRead = parseOptionalRate(cacheReadRate);
        const parsedCacheWrite = parseOptionalRate(cacheWriteRate);
        if (parsedInput === null || parsedOutput === null || parsedCacheRead === null || parsedCacheWrite === null) {
            setError(t('customPricing.invalidRates'));
            return;
        }
        writing.current = true;
        setPending(true);
        setError(null);
        setNotice(null);
        try {
            const response = await fetch(CUSTOM_PRICING_PATH, {
                method: 'POST',
                cache: 'no-store',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    modelId: editingModel,
                    currency,
                    inputPerMillion: parsedInput,
                    outputPerMillion: parsedOutput,
                    ...(parsedCacheRead !== undefined ? { cacheReadPerMillion: parsedCacheRead } : {}),
                    ...(parsedCacheWrite !== undefined ? { cacheWritePerMillion: parsedCacheWrite } : {}),
                    revision: snapshot.revision,
                    directoryToken: snapshot.directoryToken,
                }),
            });
            const result = await response.json();
            if (!response.ok)
                throw new CustomPricingRequestError(result.error ?? 'write-failed', result.current);
            checkCustomPricing(result);
            customPricingChanged();
            if (!mounted.current)
                return;
            if (initialModel !== null) {
                dialogRef.current?.close();
                return;
            }
            setOverride(result);
            setFormInitializedFor(null);
            setEditingModel(null);
        }
        catch (failure) {
            if (!mounted.current)
                return;
            if (failure instanceof CustomPricingRequestError && failure.current !== undefined) {
                setOverride(failure.current);
                if (failure.code === 'directory-conflict') {
                    setOverride(null);
                    retry();
                    customPricingChanged();
                }
            }
            setError(requestMessage(failure, t));
        }
        finally {
            writing.current = false;
            if (mounted.current)
                setPending(false);
        }
    };
    const remove = async (modelId) => {
        if (writing.current || snapshot === null || snapshot.revision === null)
            return;
        writing.current = true;
        setPending(true);
        setError(null);
        setNotice(null);
        try {
            const response = await fetch(CUSTOM_PRICING_PATH, {
                method: 'DELETE',
                cache: 'no-store',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    modelId,
                    revision: snapshot.revision,
                    directoryToken: snapshot.directoryToken,
                }),
            });
            const result = await response.json();
            if (!response.ok)
                throw new CustomPricingRequestError(result.error ?? 'write-failed', result.current);
            checkCustomPricing(result);
            customPricingChanged();
            if (!mounted.current)
                return;
            if (initialModel !== null) {
                dialogRef.current?.close();
                return;
            }
            setOverride(result);
            setNotice(t('customPricing.removed'));
        }
        catch (failure) {
            if (!mounted.current)
                return;
            if (failure instanceof CustomPricingRequestError && failure.current !== undefined) {
                setOverride(failure.current);
                if (failure.code === 'directory-conflict') {
                    setOverride(null);
                    retry();
                    customPricingChanged();
                }
            }
            setError(requestMessage(failure, t));
        }
        finally {
            writing.current = false;
            if (mounted.current)
                setPending(false);
        }
    };
    return (_jsxs("dialog", { ref: dialogRef, className: `${shared.dialog} ${assocStyles.dialog}`, "aria-label": t('customPricing.title'), onClose: event => { if (event.target === dialogRef.current)
            onClose(); }, onCancel: event => { if (event.target === dialogRef.current && writing.current)
            event.preventDefault(); }, onMouseDown: event => { backdropPress.current = event.target === dialogRef.current; }, onClick: event => { if (event.target === dialogRef.current && backdropPress.current && !writing.current)
            dialogRef.current?.close(); }, onKeyDown: event => { if (event.key === 'Escape')
            event.stopPropagation(); }, children: [_jsxs("div", { className: shared.dialogHead, children: [_jsx("h2", { className: shared.dialogTitle, children: t('customPricing.title') }), _jsx("button", { type: "button", className: shared.dialogClose, "aria-label": t('customPricing.close'), disabled: pending, onClick: () => dialogRef.current?.close(), children: "\u2715" })] }), state.status === 'loading' && _jsx("p", { children: t('loading') }), state.status === 'error' && (_jsxs(_Fragment, { children: [_jsx("p", { role: "alert", children: t('customPricing.loadFailed') }), _jsx("button", { type: "button", className: assocStyles.button, onClick: reload, children: t('retry') })] })), error !== null && (_jsxs("p", { role: "alert", className: assocStyles.error, children: [error, ' ', _jsx("button", { type: "button", className: assocStyles.button, disabled: pending, onClick: reload, children: t('association.refresh') })] })), notice !== null && _jsx("p", { role: "status", children: notice }), snapshot !== null && (_jsxs(_Fragment, { children: [snapshot.storageState !== 'ready' && _jsx("p", { role: "alert", children: t('customPricing.storageUnavailable') }), snapshot.writesPaused && _jsx("p", { role: "status", children: t('customPricing.migrating') }), !snapshot.pricingAvailable && _jsx("p", { role: "status", children: t('pricing.unavailable') }), editingModel === null ? (_jsxs(_Fragment, { children: [_jsx("p", { className: assocStyles.note, children: t('customPricing.allHint') }), snapshot.prices.length === 0 && _jsx("p", { className: assocStyles.note, children: t('customPricing.empty') }), snapshot.prices.map(entry => (_jsxs("section", { className: styles.rowItem, children: [_jsxs("div", { className: styles.rowHead, children: [_jsxs("div", { className: styles.rowInfo, children: [_jsx("span", { className: assocStyles.name, children: entry.modelId }), _jsx("span", { className: styles.rowRates, children: formatCustomPriceSummary(entry) })] }), _jsxs("div", { className: styles.rowActions, children: [entry.state === 'active' && (_jsx("button", { type: "button", className: assocStyles.button, disabled: !writable, onClick: () => startEdit(entry), children: t('customPricing.edit') })), _jsx("button", { type: "button", className: assocStyles.button, disabled: !writable, onClick: () => { void remove(entry.modelId); }, children: t(entry.state === 'cloud-available' ? 'customPricing.removeOverride' : 'customPricing.remove') })] })] }), entry.state === 'cloud-available' ? (_jsx("div", { className: styles.cloudNotice, role: "status", children: t('customPricing.state.cloud-available', { model: entry.cloudModelId ?? entry.modelId }) })) : (_jsx("span", { className: assocStyles.note, children: t(`customPricing.state.${entry.state}`) }))] }, modelKey(entry.modelId))))] })) : (_jsxs(_Fragment, { children: [initialModel === null && (_jsx("div", { className: assocStyles.actions, children: _jsxs("button", { type: "button", className: assocStyles.button, disabled: pending, onClick: backToList, children: ["\u2190 ", t('customPricing.back')] }) })), _jsx("p", { className: `${assocStyles.name} ${assocStyles.source}`, children: editingModel }), currentEntry?.state === 'cloud-available' && (_jsx("div", { className: styles.cloudNotice, role: "status", children: t('customPricing.state.cloud-available', { model: currentEntry.cloudModelId ?? editingModel }) })), cloudMatched ? (_jsxs("div", { className: assocStyles.actions, children: [_jsx("p", { className: assocStyles.note, children: t('customPricing.automaticOnly') }), currentEntry !== undefined && (_jsx("button", { type: "button", className: assocStyles.button, disabled: !writable, onClick: () => { void remove(currentEntry.modelId); }, children: t('customPricing.removeOverride') }))] })) : snapshot.resolution?.association?.state === 'active' ? (_jsx("p", { className: assocStyles.note, children: t('customPricing.alreadyAssociated') })) : (_jsxs("form", { className: styles.form, onSubmit: event => {
                                    event.preventDefault();
                                    void save();
                                }, children: [_jsxs("div", { className: styles.currencyRow, children: [_jsx("span", { className: styles.fieldLabel, children: t('customPricing.currency') }), _jsxs("div", { className: styles.currencyToggle, role: "group", "aria-label": t('customPricing.currency'), children: [_jsx("button", { type: "button", className: styles.currencyBtn, "aria-pressed": currency === 'CNY', disabled: pending, onClick: () => setCurrency('CNY'), children: t('customPricing.currencyCny') }), _jsx("button", { type: "button", className: styles.currencyBtn, "aria-pressed": currency === 'USD', disabled: pending, onClick: () => setCurrency('USD'), children: t('customPricing.currencyUsd') })] })] }), _jsxs("div", { className: styles.fieldGrid, children: [_jsxs("label", { className: styles.field, htmlFor: `${idPrefix}-input`, children: [_jsx("span", { className: styles.fieldLabel, children: t('customPricing.inputRate') }), _jsx("input", { id: `${idPrefix}-input`, type: "number", min: 0, step: "any", className: styles.input, value: inputRate, disabled: pending, onChange: event => setInputRate(event.target.value) })] }), _jsxs("label", { className: styles.field, htmlFor: `${idPrefix}-output`, children: [_jsx("span", { className: styles.fieldLabel, children: t('customPricing.outputRate') }), _jsx("input", { id: `${idPrefix}-output`, type: "number", min: 0, step: "any", className: styles.input, value: outputRate, disabled: pending, onChange: event => setOutputRate(event.target.value) })] }), _jsxs("label", { className: styles.field, htmlFor: `${idPrefix}-cache-read`, children: [_jsx("span", { className: styles.fieldLabel, children: t('customPricing.cacheReadRate') }), _jsx("input", { id: `${idPrefix}-cache-read`, type: "number", min: 0, step: "any", className: styles.input, placeholder: t('customPricing.optionalPlaceholder'), value: cacheReadRate, disabled: pending, onChange: event => setCacheReadRate(event.target.value) })] }), _jsxs("label", { className: styles.field, htmlFor: `${idPrefix}-cache-write`, children: [_jsx("span", { className: styles.fieldLabel, children: t('customPricing.cacheWriteRate') }), _jsx("input", { id: `${idPrefix}-cache-write`, type: "number", min: 0, step: "any", className: styles.input, placeholder: t('customPricing.optionalPlaceholder'), value: cacheWriteRate, disabled: pending, onChange: event => setCacheWriteRate(event.target.value) })] })] }), _jsx("p", { className: assocStyles.note, children: t('customPricing.impact') }), _jsxs("div", { className: assocStyles.actions, children: [_jsx("button", { type: "submit", className: `${assocStyles.button} ${assocStyles.save}`, disabled: !canSave, children: t(pending ? 'customPricing.saving' : 'customPricing.save') }), currentEntry !== undefined && (_jsx("button", { type: "button", className: assocStyles.button, disabled: !writable, onClick: () => { void remove(currentEntry.modelId); }, children: t('customPricing.remove') }))] })] }))] }))] }))] }));
}
export function CloudCoveredCustomPricingNotice({ items, onManage, t, }) {
    const [removing, setRemoving] = useState(false);
    const [error, setError] = useState(null);
    if (items === undefined || items.length === 0)
        return null;
    const removeAll = async () => {
        if (removing)
            return;
        setRemoving(true);
        setError(null);
        try {
            let current = await readJson(CUSTOM_PRICING_PATH).then(checkCustomPricing);
            const covered = current.prices.filter(item => item.state === 'cloud-available');
            for (const item of covered) {
                if (current.revision === null)
                    break;
                const response = await fetch(CUSTOM_PRICING_PATH, {
                    method: 'DELETE',
                    cache: 'no-store',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({
                        modelId: item.modelId,
                        revision: current.revision,
                        directoryToken: current.directoryToken,
                    }),
                });
                const result = await response.json();
                if (!response.ok)
                    throw new CustomPricingRequestError(result.error ?? 'write-failed', result.current);
                current = checkCustomPricing(result);
            }
            customPricingChanged();
        }
        catch (failure) {
            setError(requestMessage(failure, t));
        }
        finally {
            setRemoving(false);
        }
    };
    return (_jsxs("div", { className: styles.banner, role: "status", children: [_jsxs("span", { className: styles.bannerText, children: [t('customPricing.cloudCoveredBanner', { models: items.map(item => item.modelId).join(', ') }), error !== null ? ` ${error}` : ''] }), _jsxs("span", { className: styles.bannerActions, children: [_jsx("button", { type: "button", className: styles.bannerBtn, disabled: removing, onClick: () => { void removeAll(); }, children: t(removing ? 'customPricing.removing' : 'customPricing.removeAllCovered') }), onManage !== undefined && (_jsx("button", { type: "button", className: styles.bannerBtn, disabled: removing, onClick: onManage, children: t('customPricing.manage') }))] })] }));
}
//# sourceMappingURL=CustomPricing.js.map