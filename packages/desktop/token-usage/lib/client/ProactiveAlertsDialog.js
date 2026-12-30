import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Secondary management dialog for proactive light-reminder settings opened
 * from the `TokenUsageCard` settings form.
 *
 * Keeps the outer settings card to a single compact summary row as more alert
 * types are added over time. Uses a native `<dialog>` (Esc closes, focus
 * returns to opener, backdrop dims) mirroring `ExcludedProvidersDialog` and
 * `ProviderBudgetDialog`, and persists immediately on Save via the shared
 * `saveAlerts` write queue.
 *
 * @module token-usage/client/ProactiveAlertsDialog
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import { ALERTS_LEDGER_STORAGE_KEY, AlertsLedgerStore, alertsConfigEquals, } from "../alerts.js";
import { PEAK_ALERT_LEAD_OPTIONS, } from "../wire.js";
import { HoverHint } from "./HoverHint.js";
import { MenuSelect } from "./MenuSelect.js";
import { ALERTS_MUTE_CHANGED_EVENT, ALERTS_TEST_TRIGGER_EVENT, } from "./proactive-alerts-controller.js";
import shared from './PricingDialog.module.css';
import css from './ProactiveAlertsDialog.module.css';
function AlertHint({ label, ariaLabel }) {
    return (_jsx(HoverHint, { label: label, side: "top", align: "start", maxWidth: 360, children: _jsx("span", { className: css.helpBadge, tabIndex: 0, role: "note", "aria-label": ariaLabel, onClick: event => {
                event.preventDefault();
                event.stopPropagation();
            }, children: "?" }) }));
}
/** Count enabled reminder rules and total rules for compact summaries. */
export function countEnabledAlertItems(alerts) {
    const states = [
        alerts.peak.enabled,
        alerts.budget.enabled,
        alerts.contextAnomaly.enabled,
    ];
    return {
        enabled: states.filter(Boolean).length,
        total: states.length,
    };
}
/** Build a single-line human summary shared by the settings card and dialog footer. */
export function summarizeAlerts(alerts, t) {
    if (!alerts.enabled)
        return t('card.alerts.summaryDisabled');
    const { enabled, total } = countEnabledAlertItems(alerts);
    const parts = [];
    parts.push(enabled === 0
        ? t('card.alerts.summaryNoneEnabled')
        : t('card.alerts.summaryEnabledCount', { enabled: String(enabled), total: String(total) }));
    const channels = [];
    if (alerts.inAppToast)
        channels.push(t('card.alerts.summaryChannelToast'));
    if (alerts.osNotification)
        channels.push(t('card.alerts.summaryChannelOs'));
    if (channels.length === 0) {
        parts.push(t('card.alerts.summaryNoChannel'));
    }
    else {
        parts.push(...channels);
    }
    return parts.join(' · ');
}
function readNotificationPermission() {
    if (typeof window === 'undefined')
        return 'unsupported';
    const raw = window.Notification;
    return raw?.permission ?? 'unsupported';
}
function cloneAlerts(source) {
    return {
        enabled: source.enabled,
        inAppToast: source.inAppToast,
        osNotification: source.osNotification,
        peak: {
            enabled: source.peak.enabled,
            leadMinutes: source.peak.leadMinutes,
            notifyOffPeak: source.peak.notifyOffPeak,
        },
        budget: {
            enabled: source.budget.enabled,
        },
        contextAnomaly: {
            enabled: source.contextAnomaly.enabled,
        },
    };
}
const TEST_FEEDBACK_DURATION_MS = 3_500;
function categoryLabelKey(category) {
    switch (category) {
        case 'peak':
            return 'card.alerts.category.peak';
        case 'budget':
            return 'card.alerts.category.budget';
        case 'context':
            return 'card.alerts.category.context';
    }
}
/**
 * Secondary `<dialog>` grouping the master toggle, delivery channels, and
 * extensible per-reminder rule cards.
 */
export function ProactiveAlertsDialog({ alerts, locked, readOnly, onSave, onClose, t, }) {
    const dialogRef = useRef(null);
    const closeBtnRef = useRef(null);
    const backdropPress = useRef(false);
    const mounted = useRef(true);
    const savingRef = useRef(false);
    const testFeedbackTimerRef = useRef(undefined);
    const ledgerRef = useRef(null);
    if (ledgerRef.current === null) {
        ledgerRef.current = new AlertsLedgerStore();
    }
    const opener = useRef(typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null);
    const [draft, setDraft] = useState(() => cloneAlerts(alerts));
    const [notifPermission, setNotifPermission] = useState(() => readNotificationPermission());
    const [mutedCategories, setMutedCategories] = useState(() => ledgerRef.current?.listMutedToday() ?? []);
    const [testFeedback, setTestFeedback] = useState(null);
    const [saving, setSaving] = useState(false);
    const [saveFailed, setSaveFailed] = useState(false);
    useEffect(() => {
        mounted.current = true;
        const dialog = dialogRef.current;
        if (dialog !== null && !dialog.open)
            dialog.showModal();
        // Land initial focus on the Close button instead of the title's AlertHint,
        // preventing the tooltip from popping open immediately on dialog entry.
        closeBtnRef.current?.focus({ preventScroll: true });
        setMutedCategories(ledgerRef.current?.listMutedToday() ?? []);
        const onStorage = (event) => {
            if (event.key !== ALERTS_LEDGER_STORAGE_KEY && event.key !== null)
                return;
            ledgerRef.current?.reloadFromStorage(event.key === null || event.newValue === null);
            setMutedCategories(ledgerRef.current?.listMutedToday() ?? []);
        };
        if (typeof window !== 'undefined') {
            window.addEventListener('storage', onStorage);
        }
        return () => {
            mounted.current = false;
            if (testFeedbackTimerRef.current !== undefined) {
                clearTimeout(testFeedbackTimerRef.current);
                testFeedbackTimerRef.current = undefined;
            }
            if (typeof window !== 'undefined') {
                window.removeEventListener('storage', onStorage);
            }
            if (opener.current?.isConnected)
                opener.current.focus();
        };
    }, []);
    useEffect(() => {
        setNotifPermission(readNotificationPermission());
    }, [draft.osNotification]);
    const dirty = useMemo(() => !alertsConfigEquals(draft, alerts), [draft, alerts]);
    const { enabled: enabledCount, total: totalCount } = useMemo(() => countEnabledAlertItems(draft), [draft]);
    const controlsDisabled = locked || saving || !draft.enabled;
    const noChannel = draft.enabled && !draft.inAppToast && !draft.osNotification;
    const updateDraft = (updater) => {
        if (locked || savingRef.current)
            return;
        setDraft(updater);
        setSaveFailed(false);
    };
    const toggleOsNotification = (checked) => {
        updateDraft(prev => ({ ...prev, osNotification: checked }));
        if (checked && typeof window !== 'undefined') {
            const notif = window.Notification;
            if (notif?.permission === 'default' && typeof notif.requestPermission === 'function') {
                void notif.requestPermission()
                    .then(perm => { if (mounted.current)
                    setNotifPermission(perm); })
                    .catch(() => { });
            }
            else if (notif?.permission !== undefined) {
                setNotifPermission(notif.permission);
            }
        }
    };
    const handleSave = async () => {
        if (locked || !dirty || savingRef.current)
            return;
        savingRef.current = true;
        setSaving(true);
        setSaveFailed(false);
        try {
            const ok = await onSave(draft);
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
    const handleUnmuteAll = () => {
        ledgerRef.current?.clearMutedToday();
        setMutedCategories([]);
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent(ALERTS_MUTE_CHANGED_EVENT));
        }
    };
    const handleSendTest = () => {
        if (savingRef.current || typeof window === 'undefined')
            return;
        const detail = {
            osNotification: draft.osNotification,
            result: { inAppSent: false, osSent: false },
        };
        window.dispatchEvent(new CustomEvent(ALERTS_TEST_TRIGGER_EVENT, { detail }));
        const inAppSent = detail.result?.inAppSent === true;
        let osSent = detail.result?.osSent === true;
        // If no host controller answered (e.g. isolated dialog preview), fall back to
        // firing an OS test notification directly when permitted.
        if (!inAppSent && !osSent && draft.osNotification) {
            const NotifCtor = window.Notification;
            if (typeof NotifCtor === 'function' && NotifCtor.permission === 'granted') {
                try {
                    new NotifCtor(t('alerts.test.title'), {
                        body: t('alerts.test.meta'),
                        tag: 'dsh-token-usage:test-alert',
                    });
                    osSent = true;
                }
                catch {
                    osSent = false;
                }
            }
        }
        const nextMessage = inAppSent && osSent
            ? t('card.alerts.test.sentBoth')
            : inAppSent
                ? t('card.alerts.test.sentInApp')
                : osSent
                    ? t('card.alerts.test.sentOs')
                    : t('card.alerts.test.unavailable');
        setTestFeedback(nextMessage);
        if (testFeedbackTimerRef.current !== undefined) {
            clearTimeout(testFeedbackTimerRef.current);
        }
        testFeedbackTimerRef.current = setTimeout(() => {
            testFeedbackTimerRef.current = undefined;
            if (mounted.current)
                setTestFeedback(null);
        }, TEST_FEEDBACK_DURATION_MS);
    };
    const closeDialog = () => {
        if (savingRef.current)
            return;
        dialogRef.current?.close();
    };
    return (_jsxs("dialog", { ref: dialogRef, className: `${shared.dialog} ${css.dialog}`, "aria-label": t('card.alerts.dialogTitle'), "data-alerts-dialog": "true", onClose: event => { if (event.target === dialogRef.current)
            onClose(); }, onCancel: event => { if (event.target === dialogRef.current && savingRef.current)
            event.preventDefault(); }, onMouseDown: event => { backdropPress.current = event.target === dialogRef.current; }, onClick: event => {
            if (event.target === dialogRef.current && backdropPress.current && !savingRef.current) {
                dialogRef.current?.close();
            }
        }, onKeyDown: event => { if (event.key === 'Escape')
            event.stopPropagation(); }, children: [_jsxs("div", { className: shared.dialogHead, children: [_jsxs("span", { className: css.titleWithHint, children: [_jsx("h2", { className: shared.dialogTitle, children: t('card.alerts.dialogTitle') }), _jsx(AlertHint, { label: t('card.alerts.hint'), ariaLabel: t('card.hintBadgeAria') })] }), _jsx("button", { ref: closeBtnRef, type: "button", className: shared.dialogClose, "aria-label": t('card.alerts.close'), disabled: saving, onClick: closeDialog, children: "\u2715" })] }), readOnly ? _jsx("p", { className: css.note, role: "status", children: t('card.readOnly') }) : null, _jsxs("div", { className: css.sections, children: [mutedCategories.length > 0
                        ? (_jsxs("div", { className: css.mutedBanner, role: "status", "data-alerts-muted-banner": "true", children: [_jsx("span", { className: css.mutedText, children: t('card.alerts.mutedBanner', {
                                        categories: mutedCategories.map(cat => t(categoryLabelKey(cat))).join(t('card.alerts.mutedSeparator')),
                                    }) }), _jsx("button", { type: "button", className: css.unmuteBtn, "data-alerts-unmute-all": "true", disabled: saving, onClick: handleUnmuteAll, children: t('card.alerts.unmuteAll') })] }))
                        : null, _jsxs("div", { className: css.masterRow, children: [_jsx("span", { className: css.itemTitle, children: t('card.alerts.enabled.label') }), _jsx("label", { className: css.switchWrap, children: _jsx(Switch, { className: css.compactSwitch, checked: draft.enabled, label: t('card.alerts.enabled.label'), disabled: locked || saving, onChange: next => { updateDraft(prev => ({ ...prev, enabled: next })); } }) })] }), _jsxs("section", { className: draft.enabled ? css.group : `${css.group} ${css.groupDisabled}`, children: [_jsx("div", { className: css.groupHead, children: _jsx("h3", { className: css.groupTitle, children: t('card.alerts.group.channels') }) }), _jsxs("div", { className: css.channelGrid, children: [_jsxs("div", { className: css.channelCard, children: [_jsx("span", { className: css.itemTitle, children: t('card.alerts.inAppToast.label') }), _jsx("label", { className: css.switchWrap, children: _jsx(Switch, { className: css.compactSwitch, checked: draft.inAppToast, label: t('card.alerts.inAppToast.label'), disabled: controlsDisabled, onChange: next => { updateDraft(prev => ({ ...prev, inAppToast: next })); } }) })] }), _jsxs("div", { className: css.channelCard, children: [_jsxs("span", { className: css.titleWithHint, children: [_jsx("span", { className: css.itemTitle, children: t('card.alerts.osNotification.label') }), _jsx(AlertHint, { label: t('card.alerts.osNotification.hint'), ariaLabel: t('card.hintBadgeAria') })] }), _jsx("label", { className: css.switchWrap, children: _jsx(Switch, { className: css.compactSwitch, checked: draft.osNotification, label: t('card.alerts.osNotification.label'), disabled: controlsDisabled, onChange: toggleOsNotification }) })] })] }), draft.enabled && draft.osNotification && notifPermission === 'denied'
                                ? _jsx("p", { className: css.statusHint, role: "status", children: t('card.alerts.osNotification.denied') })
                                : draft.enabled && draft.osNotification && notifPermission === 'unsupported'
                                    ? _jsx("p", { className: css.statusHint, role: "status", children: t('card.alerts.osNotification.unsupported') })
                                    : null, noChannel
                                ? _jsx("p", { className: css.statusHint, role: "status", children: t('card.alerts.noChannelWarning') })
                                : null, _jsxs("div", { className: css.testRow, children: [_jsx("button", { type: "button", className: css.testBtn, "data-alerts-test-btn": "true", disabled: saving, onClick: handleSendTest, children: t('card.alerts.test.button') }), testFeedback !== null
                                        ? _jsx("span", { className: css.testFeedback, role: "status", "data-alerts-test-feedback": "true", children: testFeedback })
                                        : null] })] }), _jsxs("section", { className: draft.enabled ? css.group : `${css.group} ${css.groupDisabled}`, children: [_jsxs("div", { className: css.groupHead, children: [_jsx("h3", { className: css.groupTitle, children: t('card.alerts.group.items') }), _jsx("span", { className: css.groupMeta, children: `${enabledCount}/${totalCount}` })] }), _jsxs("div", { className: css.itemList, role: "list", "aria-label": t('card.alerts.group.items'), children: [_jsxs("div", { className: css.itemCard, role: "listitem", "data-alert-item": "peak", children: [_jsxs("div", { className: css.itemMain, children: [_jsxs("span", { className: css.titleWithHint, children: [_jsx("span", { className: css.itemTitle, children: t('card.alerts.peak.enabled.label') }), _jsx(AlertHint, { label: t('card.alerts.peak.enabled.hint'), ariaLabel: t('card.hintBadgeAria') })] }), _jsx("label", { className: css.switchWrap, children: _jsx(Switch, { className: css.compactSwitch, checked: draft.peak.enabled, label: t('card.alerts.peak.enabled.label'), disabled: controlsDisabled, onChange: next => { updateDraft(prev => ({ ...prev, peak: { ...prev.peak, enabled: next } })); } }) })] }), draft.peak.enabled
                                                ? (_jsxs("div", { className: css.itemSubRow, children: [_jsxs("span", { className: css.leadSelectWrap, children: [_jsx("label", { className: css.subLabel, htmlFor: "alerts-dialog-peak-lead", children: t('card.alerts.peak.lead.label') }), _jsx(MenuSelect, { id: "alerts-dialog-peak-lead", ariaLabel: t('card.alerts.peak.lead.label'), value: String(draft.peak.leadMinutes), disabled: controlsDisabled, options: PEAK_ALERT_LEAD_OPTIONS.map(minutes => ({
                                                                        value: String(minutes),
                                                                        label: t('card.alerts.peak.leadOption', { minutes: String(minutes) }),
                                                                    })), onChange: next => {
                                                                        const parsed = Number(next);
                                                                        if (parsed === 5 || parsed === 10 || parsed === 15) {
                                                                            updateDraft(prev => ({
                                                                                ...prev,
                                                                                peak: { ...prev.peak, leadMinutes: parsed },
                                                                            }));
                                                                        }
                                                                    } })] }), _jsxs("label", { className: css.checkLabel, htmlFor: "alerts-dialog-peak-offpeak", children: [_jsx("input", { id: "alerts-dialog-peak-offpeak", type: "checkbox", className: css.checkInput, checked: draft.peak.notifyOffPeak, disabled: controlsDisabled, onChange: event => {
                                                                        updateDraft(prev => ({
                                                                            ...prev,
                                                                            peak: { ...prev.peak, notifyOffPeak: event.target.checked },
                                                                        }));
                                                                    } }), _jsx("span", { children: t('card.alerts.peak.notifyOffPeak.label') })] })] }))
                                                : null] }), _jsx("div", { className: css.itemCard, role: "listitem", "data-alert-item": "budget", children: _jsxs("div", { className: css.itemMain, children: [_jsxs("span", { className: css.titleWithHint, children: [_jsx("span", { className: css.itemTitle, children: t('card.alerts.budget.enabled.label') }), _jsx(AlertHint, { label: t('card.alerts.budget.enabled.hint'), ariaLabel: t('card.hintBadgeAria') })] }), _jsx("label", { className: css.switchWrap, children: _jsx(Switch, { className: css.compactSwitch, checked: draft.budget.enabled, label: t('card.alerts.budget.enabled.label'), disabled: controlsDisabled, onChange: next => { updateDraft(prev => ({ ...prev, budget: { enabled: next } })); } }) })] }) }), _jsx("div", { className: css.itemCard, role: "listitem", "data-alert-item": "contextAnomaly", children: _jsxs("div", { className: css.itemMain, children: [_jsxs("span", { className: css.titleWithHint, children: [_jsx("span", { className: css.itemTitle, children: t('card.alerts.contextAnomaly.enabled.label') }), _jsx(AlertHint, { label: t('card.alerts.contextAnomaly.enabled.hint'), ariaLabel: t('card.hintBadgeAria') })] }), _jsx("label", { className: css.switchWrap, children: _jsx(Switch, { className: css.compactSwitch, checked: draft.contextAnomaly.enabled, label: t('card.alerts.contextAnomaly.enabled.label'), disabled: controlsDisabled, onChange: next => { updateDraft(prev => ({ ...prev, contextAnomaly: { enabled: next } })); } }) })] }) })] })] })] }), _jsxs("div", { className: css.footer, children: [saveFailed
                        ? _jsx("p", { className: css.error, role: "alert", children: t('card.alerts.saveFailed') })
                        : _jsx("span", { className: css.footerSummary, children: summarizeAlerts(draft, t) }), locked
                        ? (_jsx("button", { type: "button", className: css.cancelBtn, onClick: closeDialog, children: t('card.alerts.close') }))
                        : (_jsxs("div", { className: css.footerActions, children: [_jsx("button", { type: "button", className: css.cancelBtn, disabled: saving, onClick: closeDialog, children: t('card.alerts.cancel') }), _jsx("button", { type: "button", className: css.saveBtn, disabled: !dirty || saving, onClick: () => { void handleSave(); }, children: t(saving ? 'card.alerts.saving' : 'card.alerts.save') })] }))] })] }));
}
//# sourceMappingURL=ProactiveAlertsDialog.js.map