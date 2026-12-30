import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Secondary management dialog for custom per-provider quota lookup rules
 * ("自定义配额查询" / "Custom quota lookup"), opened from `TokenUsageCard`.
 *
 * Follows the plugin's compact dialog design: explanatory copy stays tucked
 * inside shared `HoverHint` `?` badges rather than inline helper paragraphs,
 * and the dialog uses a single unified split layout matching the rule editor
 * whether or not a provider has been selected yet.
 *
 * @module token-usage/client/CustomQuotaDialog
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import { QUOTA_CUSTOM_CONFIG_PATH, QUOTA_CUSTOM_TEST_PATH, } from "../wire.js";
import { localizedProviderLabel } from "./format.js";
import { HoverHint } from "./HoverHint.js";
import { clearGlobalQuotaCache } from "./quota-overview.js";
import { errorText, formatQuotaClock, formatQuotaPercent } from "./quota-format.js";
import { MenuSelect } from "./MenuSelect.js";
import shared from './PricingDialog.module.css';
import css from './CustomQuotaDialog.module.css';
function HelpBadge({ label, ariaLabel }) {
    return (_jsx(HoverHint, { label: label, side: "top", align: "start", maxWidth: 360, children: _jsx("span", { className: css.helpBadge, tabIndex: 0, role: "note", "aria-label": ariaLabel, onClick: event => {
                event.preventDefault();
                event.stopPropagation();
            }, children: "?" }) }));
}
/** Shared summary copy for the settings card row. */
export function formatCustomQuotaSummary(payload, t) {
    if (payload === null)
        return t('card.customQuota.summaryNone');
    if (payload.status === 'disabled')
        return t('card.customQuota.summaryDisabled');
    const total = payload.entries.length;
    if (total === 0)
        return t('card.customQuota.summaryNone');
    const enabledCount = payload.entries.filter(entry => entry.enabled).length;
    if (enabledCount === total) {
        return t('card.customQuota.summaryActive', { count: String(enabledCount) });
    }
    return t('card.customQuota.summaryMixed', {
        enabled: String(enabledCount),
        total: String(total),
    });
}
function templateDisplayName(templateId, t) {
    if (templateId === 'volcengine-coding-plan')
        return t('customQuota.template.volcengineCodingPlan');
    if (templateId === 'volcengine-agent-plan')
        return t('customQuota.template.volcengineAgentPlan');
    if (templateId === 'aliyun-bailian-token-plan')
        return t('customQuota.template.aliyunBailianTokenPlan');
    return templateId;
}
function templateSecurityTip(templateId, t) {
    if (templateId.startsWith('volcengine-'))
        return t('customQuota.volcengineSecurityTip');
    if (templateId === 'aliyun-bailian-token-plan')
        return t('customQuota.aliyunBailianSecurityTip');
    return undefined;
}
function fieldLabel(key, t) {
    if (key === 'accessKeyId')
        return t('customQuota.field.accessKeyId');
    if (key === 'secretAccessKey')
        return t('customQuota.field.secretAccessKey');
    if (key === 'region')
        return t('customQuota.field.region');
    return key;
}
function windowTierLabel(tier, fallbackName, t) {
    if (tier === 'five_hour')
        return t('quota.tier.fiveHour');
    if (tier === 'weekly')
        return t('quota.tier.weekly');
    if (tier === 'monthly')
        return t('quota.tier.monthly');
    return fallbackName ?? t('quota.tier.other');
}
function defaultParamsOf(template, suggested) {
    const out = {};
    for (const field of template?.paramFields ?? []) {
        out[field.key] = suggested?.[field.key] ?? field.defaultValue ?? '';
    }
    return out;
}
function buildDraftFromEntry(entry, template) {
    return {
        provider: entry.provider,
        isNew: false,
        template: entry.template,
        enabled: entry.enabled,
        params: {
            ...defaultParamsOf(template),
            ...entry.params,
        },
        secrets: {},
    };
}
function buildNewDraft(provider, templates, option) {
    const suggestedId = option?.suggestedTemplate;
    const suggestedTemplate = suggestedId !== undefined
        ? templates.find(item => item.id === suggestedId)
        : undefined;
    return {
        provider,
        isNew: true,
        template: suggestedTemplate?.id ?? '',
        enabled: true,
        params: suggestedTemplate !== undefined ? defaultParamsOf(suggestedTemplate, option?.suggestedParams) : {},
        secrets: {},
    };
}
export function CustomQuotaDialog({ onConfigChanged, onClose, t, }) {
    const dialogRef = useRef(null);
    const closeBtnRef = useRef(null);
    const backdropPress = useRef(false);
    const mounted = useRef(true);
    const onConfigChangedRef = useRef(onConfigChanged);
    onConfigChangedRef.current = onConfigChanged;
    const opener = useRef(typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(null);
    const [payload, setPayload] = useState(null);
    const [draft, setDraft] = useState(null);
    const [saving, setSaving] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [testing, setTesting] = useState(false);
    const [testResult, setTestResult] = useState(null);
    const [feedback, setFeedback] = useState(null);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    useEffect(() => {
        const dialog = dialogRef.current;
        if (dialog === null)
            return;
        if (typeof dialog.showModal === 'function' && !dialog.open) {
            dialog.showModal();
        }
        // Land initial focus on the Close button instead of the title's HelpBadge,
        // preventing the tooltip from popping open immediately on dialog entry.
        closeBtnRef.current?.focus({ preventScroll: true });
        return () => {
            if (dialog.open)
                dialog.close();
            if (opener.current?.isConnected)
                opener.current.focus();
        };
    }, []);
    const applyLoadedPayload = useCallback((next, preferredProvider) => {
        setPayload(next);
        onConfigChangedRef.current?.(next);
        if (next.status !== 'ok') {
            setDraft(null);
            return;
        }
        const targetKey = preferredProvider ?? next.entries[0]?.provider;
        if (targetKey !== undefined) {
            const existing = next.entries.find(item => item.provider === targetKey);
            if (existing !== undefined) {
                const tmpl = next.templates.find(item => item.id === existing.template);
                setDraft(buildDraftFromEntry(existing, tmpl));
                return;
            }
        }
        setDraft(null);
    }, []);
    const loadConfig = useCallback(async (preferredProvider) => {
        setLoading(true);
        setLoadError(null);
        try {
            const response = await fetch(QUOTA_CUSTOM_CONFIG_PATH, {
                headers: { accept: 'application/json' },
                cache: 'no-store',
            });
            if (!response.ok) {
                throw new Error(`HTTP ${String(response.status)}`);
            }
            const data = (await response.json());
            if (!mounted.current)
                return;
            applyLoadedPayload(data, preferredProvider);
        }
        catch (error) {
            if (!mounted.current)
                return;
            setLoadError(error instanceof Error ? error.message : String(error));
        }
        finally {
            if (mounted.current)
                setLoading(false);
        }
    }, [applyLoadedPayload]);
    useEffect(() => {
        void loadConfig();
    }, [loadConfig]);
    const okPayload = payload?.status === 'ok' ? payload : null;
    const providerMap = useMemo(() => {
        const map = new Map();
        for (const item of okPayload?.providers ?? []) {
            map.set(item.provider, item);
        }
        return map;
    }, [okPayload]);
    const entryMap = useMemo(() => {
        const map = new Map();
        for (const entry of okPayload?.entries ?? []) {
            map.set(entry.provider, entry);
        }
        return map;
    }, [okPayload]);
    const unconfiguredActiveProviders = useMemo(() => {
        return (okPayload?.providers ?? []).filter(item => !entryMap.has(item.provider));
    }, [okPayload, entryMap]);
    const activeTemplate = useMemo(() => {
        if (okPayload === null || draft === null || draft.template === '')
            return undefined;
        return okPayload.templates.find(item => item.id === draft.template);
    }, [okPayload, draft]);
    const activeSavedEntry = draft !== null ? entryMap.get(draft.provider) : undefined;
    const activeProviderOption = draft !== null ? providerMap.get(draft.provider) : undefined;
    const selectExistingEntry = (entry) => {
        if (okPayload === null)
            return;
        const tmpl = okPayload.templates.find(item => item.id === entry.template);
        setDraft(buildDraftFromEntry(entry, tmpl));
        setTestResult(null);
        setFeedback(null);
    };
    const startAddingProvider = (providerKey) => {
        const trimmed = providerKey.trim();
        if (trimmed === '' || okPayload === null)
            return;
        const existing = entryMap.get(trimmed);
        if (existing !== undefined) {
            selectExistingEntry(existing);
            return;
        }
        const option = providerMap.get(trimmed);
        setDraft(buildNewDraft(trimmed, okPayload.templates, option));
        setTestResult(null);
        setFeedback(null);
    };
    const changeTemplate = (nextTemplateId) => {
        if (draft === null || okPayload === null)
            return;
        if (nextTemplateId === '') {
            setDraft({
                ...draft,
                template: '',
                params: {},
                secrets: {},
            });
            setTestResult(null);
            setFeedback(null);
            return;
        }
        const nextTemplate = okPayload.templates.find(item => item.id === nextTemplateId);
        const option = providerMap.get(draft.provider);
        setDraft({
            ...draft,
            template: nextTemplateId,
            params: {
                ...defaultParamsOf(nextTemplate, option?.suggestedParams),
                ...draft.params,
            },
            secrets: {},
        });
        setTestResult(null);
        setFeedback(null);
    };
    const hasTypedSecrets = useMemo(() => {
        if (draft === null)
            return false;
        return Object.values(draft.secrets).some(val => val.trim() !== '');
    }, [draft]);
    const hasEnoughSecretsToTest = useMemo(() => {
        if (draft === null || activeTemplate === undefined)
            return false;
        return activeTemplate.secretFields.every((field) => {
            if (field.required === false)
                return true;
            const typed = (draft.secrets[field.key] ?? '').trim();
            if (typed !== '')
                return true;
            const storedSameTemplate = activeSavedEntry !== undefined && activeSavedEntry.template === draft.template;
            return storedSameTemplate && activeSavedEntry.secretsConfigured[field.key] === true;
        });
    }, [draft, activeTemplate, activeSavedEntry]);
    const handleTest = async () => {
        if (draft === null || draft.template === '' || testing || saving || deleting)
            return;
        setTesting(true);
        setTestResult(null);
        setFeedback(null);
        try {
            const secretsPayload = {};
            for (const [key, value] of Object.entries(draft.secrets)) {
                const trimmed = value.trim();
                if (trimmed !== '')
                    secretsPayload[key] = trimmed;
            }
            const response = await fetch(QUOTA_CUSTOM_TEST_PATH, {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                    accept: 'application/json',
                },
                cache: 'no-store',
                body: JSON.stringify({
                    provider: draft.provider,
                    template: draft.template,
                    params: draft.params,
                    ...(Object.keys(secretsPayload).length > 0 ? { secrets: secretsPayload } : {}),
                }),
            });
            const body = (await response.json());
            if (!mounted.current)
                return;
            if (!response.ok || !('status' in body)) {
                const message = 'error' in body && typeof body.error === 'string'
                    ? body.error
                    : `HTTP ${String(response.status)}`;
                setFeedback({ kind: 'error', message });
                return;
            }
            setTestResult(body);
        }
        catch (error) {
            if (!mounted.current)
                return;
            setFeedback({
                kind: 'error',
                message: error instanceof Error ? error.message : String(error),
            });
        }
        finally {
            if (mounted.current)
                setTesting(false);
        }
    };
    const handleSave = async () => {
        if (draft === null || draft.template === '' || okPayload === null || saving || deleting || testing)
            return;
        if (!okPayload.settingsWritable)
            return;
        if (hasTypedSecrets && !okPayload.credentialsWritable) {
            setFeedback({ kind: 'error', message: t('customQuota.credentialsUnwritable') });
            return;
        }
        setSaving(true);
        setFeedback(null);
        try {
            const secretsPayload = {};
            for (const [key, value] of Object.entries(draft.secrets)) {
                const trimmed = value.trim();
                if (trimmed !== '')
                    secretsPayload[key] = trimmed;
            }
            const requestBody = {
                provider: draft.provider,
                template: draft.template,
                enabled: draft.enabled,
                params: draft.params,
                ...(Object.keys(secretsPayload).length > 0 ? { secrets: secretsPayload } : {}),
            };
            const response = await fetch(QUOTA_CUSTOM_CONFIG_PATH, {
                method: 'PUT',
                headers: {
                    'content-type': 'application/json',
                    accept: 'application/json',
                },
                cache: 'no-store',
                body: JSON.stringify(requestBody),
            });
            const body = (await response.json());
            if (!mounted.current)
                return;
            if (!response.ok || !('status' in body)) {
                const message = 'code' in body && body.code === 'credentials-unwritable'
                    ? t('customQuota.credentialsUnwritable')
                    : 'error' in body && typeof body.error === 'string'
                        ? body.error
                        : t('customQuota.saveFailed');
                setFeedback({ kind: 'error', message });
                return;
            }
            clearGlobalQuotaCache();
            applyLoadedPayload(body, draft.provider);
            setFeedback({ kind: 'ok', message: t('customQuota.saved') });
        }
        catch (error) {
            if (!mounted.current)
                return;
            setFeedback({
                kind: 'error',
                message: error instanceof Error ? error.message : t('customQuota.saveFailed'),
            });
        }
        finally {
            if (mounted.current)
                setSaving(false);
        }
    };
    const handleDelete = async () => {
        if (draft === null || okPayload === null || deleting || saving || testing)
            return;
        if (draft.isNew) {
            const firstEntry = okPayload.entries[0];
            if (firstEntry !== undefined) {
                selectExistingEntry(firstEntry);
            }
            else {
                setDraft(null);
                setTestResult(null);
                setFeedback(null);
            }
            return;
        }
        setDeleting(true);
        setFeedback(null);
        setTestResult(null);
        try {
            const response = await fetch(`${QUOTA_CUSTOM_CONFIG_PATH}?provider=${encodeURIComponent(draft.provider)}`, {
                method: 'DELETE',
                headers: { accept: 'application/json' },
                cache: 'no-store',
            });
            const body = (await response.json());
            if (!mounted.current)
                return;
            if (!response.ok || !('status' in body)) {
                setFeedback({
                    kind: 'error',
                    message: 'error' in body && typeof body.error === 'string' ? body.error : t('customQuota.deleteFailed'),
                });
                return;
            }
            clearGlobalQuotaCache();
            applyLoadedPayload(body);
            setFeedback({ kind: 'ok', message: t('customQuota.deleted') });
        }
        catch (error) {
            if (!mounted.current)
                return;
            setFeedback({
                kind: 'error',
                message: error instanceof Error ? error.message : t('customQuota.deleteFailed'),
            });
        }
        finally {
            if (mounted.current)
                setDeleting(false);
        }
    };
    const labelForProvider = (providerKey) => {
        const option = providerMap.get(providerKey);
        return localizedProviderLabel(providerKey, option?.displayName, t);
    };
    const settingsReadOnly = okPayload !== null && !okPayload.settingsWritable;
    const credentialsReadOnly = okPayload !== null && !okPayload.credentialsWritable;
    const selectedNewProvider = draft?.isNew === true ? draft.provider : '';
    const activeSecurityTip = draft !== null ? templateSecurityTip(draft.template, t) : undefined;
    const hasTemplateSelected = draft !== null && draft.template !== '';
    const providerSelectOptions = [
        { value: '', label: t('customQuota.selectProviderPlaceholder') },
        ...unconfiguredActiveProviders.map(item => ({
            value: item.provider,
            label: item.suggestedTemplate !== undefined
                ? `${labelForProvider(item.provider)} · ${templateDisplayName(item.suggestedTemplate, t)}`
                : labelForProvider(item.provider),
        })),
    ];
    const templateSelectOptions = [
        { value: '', label: t('customQuota.selectTemplatePlaceholder') },
        ...(okPayload?.templates ?? []).map(item => ({
            value: item.id,
            label: templateDisplayName(item.id, t),
        })),
    ];
    return (_jsxs("dialog", { ref: dialogRef, className: `${shared.dialog} ${css.dialog}`, "aria-labelledby": "custom-quota-dialog-title", onCancel: event => {
            event.preventDefault();
            onClose();
        }, onPointerDown: event => {
            backdropPress.current = event.target === dialogRef.current;
        }, onClick: event => {
            if (backdropPress.current && event.target === dialogRef.current)
                onClose();
            backdropPress.current = false;
        }, children: [_jsxs("div", { className: shared.dialogHead, children: [_jsxs("span", { className: css.titleWithHint, children: [_jsx("span", { id: "custom-quota-dialog-title", className: shared.dialogTitle, children: t('customQuota.dialogTitle') }), _jsx(HelpBadge, { label: t('customQuota.dialogHint'), ariaLabel: t('card.hintBadgeAria') })] }), _jsx("button", { ref: closeBtnRef, type: "button", className: shared.dialogClose, "aria-label": t('customQuota.close'), onClick: onClose, children: t('customQuota.close') })] }), loading
                ? _jsx("p", { className: css.note, role: "status", children: t('customQuota.loading') })
                : loadError !== null
                    ? (_jsxs("div", { className: css.note, role: "alert", children: [_jsx("p", { className: `${css.feedback} ${css.feedbackError}`, children: t('customQuota.loadFailed', { message: loadError }) }), _jsx("button", { type: "button", className: css.btn, onClick: () => { void loadConfig(); }, children: t('customQuota.retry') })] }))
                    : payload?.status === 'disabled'
                        ? _jsx("p", { className: css.note, role: "status", children: t('customQuota.subcomponentDisabled') })
                        : okPayload !== null
                            ? (_jsxs(_Fragment, { children: [settingsReadOnly
                                        ? _jsx("p", { className: css.note, role: "status", children: t('customQuota.settingsReadOnly') })
                                        : null, credentialsReadOnly
                                        ? _jsx("p", { className: css.note, role: "status", children: t('customQuota.credentialsUnwritable') })
                                        : null, _jsxs("div", { className: css.layoutSplit, children: [_jsxs("div", { className: css.sidebar, children: [_jsx("span", { className: css.sidebarGroupTitle, children: t('customQuota.configuredList') }), _jsx("div", { className: css.entryList, children: okPayload.entries.length === 0
                                                            ? _jsx("p", { className: css.emptyLine, children: t('customQuota.emptyList') })
                                                            : okPayload.entries.map(entry => {
                                                                const selected = draft?.provider === entry.provider;
                                                                return (_jsxs("button", { type: "button", className: selected ? `${css.entryBtn} ${css.entryBtnActive}` : css.entryBtn, onClick: () => { selectExistingEntry(entry); }, children: [_jsxs("span", { className: css.entryHead, children: [_jsx("span", { className: entry.enabled ? `${css.statusDot} ${css.statusDotOn}` : css.statusDot }), _jsx("span", { className: css.entryName, children: labelForProvider(entry.provider) })] }), _jsx("span", { className: css.entrySub, children: templateDisplayName(entry.template, t) })] }, entry.provider));
                                                            }) }), _jsxs("div", { className: css.addBlock, children: [_jsx("span", { className: css.sidebarGroupTitle, children: t('customQuota.addProvider') }), unconfiguredActiveProviders.length > 0
                                                                ? (_jsx(MenuSelect, { id: "custom-quota-provider-select", ariaLabel: t('customQuota.selectProviderAria'), value: selectedNewProvider, disabled: settingsReadOnly, fullWidth: true, portal: true, options: providerSelectOptions, onChange: next => {
                                                                        if (next !== '')
                                                                            startAddingProvider(next);
                                                                    } }))
                                                                : (_jsx("p", { className: css.emptyLine, children: t(okPayload.entries.length === 0 ? 'customQuota.noActiveProviders' : 'customQuota.noMoreProviders') }))] })] }), _jsxs("div", { className: css.editor, children: [_jsxs("div", { className: css.editorHeader, children: [_jsx("div", { className: css.editorIdentity, children: draft !== null
                                                                    ? (_jsxs(_Fragment, { children: [_jsx("span", { className: css.editorProviderName, children: labelForProvider(draft.provider) }), _jsxs("span", { className: css.editorProviderKeyRow, children: [_jsx("span", { className: css.editorProviderKey, children: draft.provider }), activeProviderOption?.baseUrl !== undefined
                                                                                        ? (_jsx(HelpBadge, { label: t('customQuota.detectedBaseUrl', { baseUrl: activeProviderOption.baseUrl }), ariaLabel: t('card.hintBadgeAria') }))
                                                                                        : null] })] }))
                                                                    : (_jsx("span", { className: css.editorProviderNamePlaceholder, children: t('customQuota.selectProviderHeading') })) }), _jsxs("div", { className: css.toggleWrap, children: [_jsx("span", { "aria-hidden": "true", children: t('customQuota.enabledToggle') }), _jsx(Switch, { checked: draft?.enabled ?? false, label: t('customQuota.enabledToggle'), disabled: draft === null || settingsReadOnly || saving || deleting, onChange: checked => {
                                                                            setDraft(prev => prev === null ? null : { ...prev, enabled: checked });
                                                                            setFeedback(null);
                                                                        } })] })] }), _jsxs("div", { className: css.field, children: [_jsxs("span", { className: css.titleWithHint, children: [_jsx("label", { className: css.fieldLabel, htmlFor: "custom-quota-template-select", children: t('customQuota.templateLabel') }), activeSecurityTip !== undefined
                                                                        ? _jsx(HelpBadge, { label: activeSecurityTip, ariaLabel: t('card.hintBadgeAria') })
                                                                        : null] }), _jsx(MenuSelect, { id: "custom-quota-template-select", ariaLabel: t('customQuota.templateLabel'), value: draft?.template ?? '', disabled: draft === null || settingsReadOnly || saving || deleting, fullWidth: true, portal: true, options: templateSelectOptions, onChange: changeTemplate })] }), draft !== null && activeTemplate?.secretFields.map(field => {
                                                        const savedSameTemplate = activeSavedEntry !== undefined && activeSavedEntry.template === draft.template;
                                                        const configured = savedSameTemplate && activeSavedEntry.secretsConfigured[field.key] === true;
                                                        return (_jsxs("div", { className: css.field, children: [_jsxs("div", { className: css.fieldLabelRow, children: [_jsx("label", { className: css.fieldLabel, htmlFor: `custom-quota-secret-${field.key}`, children: fieldLabel(field.key, t) }), configured ? _jsx("span", { className: css.savedBadge, children: t('customQuota.secretSavedBadge') }) : null] }), _jsx("input", { id: `custom-quota-secret-${field.key}`, type: "password", autoComplete: "off", spellCheck: false, className: css.input, value: draft.secrets[field.key] ?? '', placeholder: t(configured ? 'customQuota.secretPlaceholderSaved' : 'customQuota.secretPlaceholderNew'), disabled: settingsReadOnly || credentialsReadOnly || saving || deleting, onChange: event => {
                                                                        const nextVal = event.target.value;
                                                                        setDraft(prev => prev === null ? null : {
                                                                            ...prev,
                                                                            secrets: { ...prev.secrets, [field.key]: nextVal },
                                                                        });
                                                                        setTestResult(null);
                                                                        setFeedback(null);
                                                                    } })] }, field.key));
                                                    }), draft !== null && activeTemplate?.paramFields.map(field => (_jsxs("div", { className: css.field, children: [_jsx("label", { className: css.fieldLabel, htmlFor: `custom-quota-param-${field.key}`, children: fieldLabel(field.key, t) }), _jsx("input", { id: `custom-quota-param-${field.key}`, type: "text", spellCheck: false, className: css.input, value: draft.params[field.key] ?? '', placeholder: field.defaultValue ?? '', disabled: settingsReadOnly || saving || deleting, onChange: event => {
                                                                    const nextVal = event.target.value;
                                                                    setDraft(prev => prev === null ? null : {
                                                                        ...prev,
                                                                        params: { ...prev.params, [field.key]: nextVal },
                                                                    });
                                                                    setTestResult(null);
                                                                    setFeedback(null);
                                                                } })] }, field.key))), testResult !== null
                                                        ? (_jsx("div", { className: `${css.testBox} ${testResult.status === 'ok' ? css.testBoxOk : css.testBoxErr}`, role: "status", children: testResult.status === 'ok'
                                                                ? (_jsxs(_Fragment, { children: [_jsx("span", { className: css.testTitle, children: testResult.planTier !== undefined
                                                                                ? t('customQuota.testOkWithTier', { tier: testResult.planTier })
                                                                                : t('customQuota.testOk') }), _jsx("div", { className: css.testWindows, children: testResult.windows.map((win, idx) => (_jsxs("span", { className: css.testWindowPill, children: [windowTierLabel(win.tier, win.name, t), win.usedPercent !== undefined ? ` ${formatQuotaPercent(win.usedPercent)}` : '', win.used !== undefined && win.total !== undefined
                                                                                        ? ` (${String(win.used)}/${String(win.total)})`
                                                                                        : '', win.resetAt !== undefined ? ` · ${formatQuotaClock(win.resetAt)}` : ''] }, `${win.tier}-${String(idx)}`))) })] }))
                                                                : (_jsx("span", { className: css.testErrorText, children: errorText(testResult.error, t) })) }))
                                                        : null, feedback !== null
                                                        ? (_jsx("p", { className: `${css.feedback} ${feedback.kind === 'error' ? css.feedbackError : css.feedbackOk}`, role: feedback.kind === 'error' ? 'alert' : 'status', children: feedback.message }))
                                                        : null, _jsxs("div", { className: css.actions, children: [_jsx("div", { className: css.actionsLeft, children: draft !== null
                                                                    ? (_jsx("button", { type: "button", className: `${css.btn} ${css.btnDanger}`, disabled: settingsReadOnly || deleting || saving || testing, onClick: () => { void handleDelete(); }, children: t(draft.isNew
                                                                            ? 'customQuota.cancelDraft'
                                                                            : deleting ? 'customQuota.deleting' : 'customQuota.deleteRule') }))
                                                                    : null }), _jsxs("div", { className: css.actionsRight, children: [_jsx("button", { type: "button", className: css.btn, disabled: !hasTemplateSelected || !hasEnoughSecretsToTest || testing || saving || deleting, onClick: () => { void handleTest(); }, children: t(testing ? 'customQuota.testing' : 'customQuota.testConnection') }), _jsx("button", { type: "button", className: `${css.btn} ${css.btnPrimary}`, disabled: !hasTemplateSelected || settingsReadOnly || saving || deleting || testing || (hasTypedSecrets && credentialsReadOnly), onClick: () => { void handleSave(); }, children: t(saving ? 'customQuota.saving' : 'customQuota.saveRule') })] })] })] })] })] }))
                            : null] }));
}
//# sourceMappingURL=CustomQuotaDialog.js.map