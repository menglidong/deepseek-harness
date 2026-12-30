import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * The pricing dialog of one model: a native `<dialog>` (Esc closes, focus
 * is trapped, the backdrop dims, and the top layer renders it above the
 * table's scroll shell) holding that model's full price table — billing
 * conditions (default / context tiers / peak slots / time rules) × the four
 * per-million rates, converted for a USD view. Shared by the settings
 * page's per-model “定价” affordance and the pricing-overview dialog's
 * drill-in rows; a native showModal naturally stacks a second instance
 * above the overview.
 *
 * @module token-usage/client/PricingDialog
 */
import { useEffect, useRef, useState } from 'react';
import { formatUtcOffset, hasDailySlots, SLOT_TZ_OFFSET_HOURS } from "../wire.js";
import { dayKeyOf } from "./day.js";
import { formatRate, formatRateWithSymbol, formatTokens } from "./format.js";
import { HoverHint } from "./HoverHint.js";
import styles from './PricingDialog.module.css';
/** The four base rates of one model as display text (symbol included,
 * converted for a USD view); a missing cache rate bills at the input rate. */
export function billedRates(rates, view) {
    return {
        input: formatRateWithSymbol(rates.inputPerMillion, view),
        output: formatRateWithSymbol(rates.outputPerMillion, view),
        cacheRead: formatRateWithSymbol(rates.cacheReadPerMillion ?? rates.inputPerMillion, view),
        cacheWrite: formatRateWithSymbol(rates.cacheWritePerMillion ?? rates.inputPerMillion, view),
    };
}
/** `HH:MM-HH:MM` of one peak window (half-open, local minutes). */
export function windowText(window) {
    const clock = (minute) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
    return `${clock(window.startMinute)}-${clock(window.endMinute)}`;
}
const WEEKDAY_KEYS = [
    'pricing.weekday.1',
    'pricing.weekday.2',
    'pricing.weekday.3',
    'pricing.weekday.4',
    'pricing.weekday.5',
    'pricing.weekday.6',
    'pricing.weekday.7',
];
/** Format ISO weekday restriction (`1..7`) for display; returns null when the
 * slot applies every day (absent, empty, or all seven days). Runs of 3+
 * consecutive days collapse into a range (`周一至周五` / `Mon–Fri`); pairs
 * keep explicit labels (`周六、周日` / `Sat, Sun`). */
export function formatDaysOfWeek(days, t) {
    if (days === undefined || days.length === 0)
        return null;
    const unique = [...new Set(days.filter(day => Number.isInteger(day) && day >= 1 && day <= 7))].sort((a, b) => a - b);
    if (unique.length === 0 || unique.length === 7)
        return null;
    const parts = [];
    let i = 0;
    while (i < unique.length) {
        let j = i;
        while (j + 1 < unique.length && unique[j + 1] === unique[j] + 1)
            j++;
        const runLen = j - i + 1;
        if (runLen >= 3) {
            parts.push(t('pricing.weekdayRange', {
                start: t(WEEKDAY_KEYS[unique[i] - 1]),
                end: t(WEEKDAY_KEYS[unique[j] - 1]),
            }));
        }
        else {
            for (let k = i; k <= j; k++) {
                parts.push(t(WEEKDAY_KEYS[unique[k] - 1]));
            }
        }
        i = j + 1;
    }
    return parts.join(t('pricing.windowSep'));
}
/** Format a positive multiplier concisely (`2` → `2`, `1.50` → `1.5`). */
function formatMult(value) {
    const rounded = Math.round(value * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}
/** Ratio badge (`×2`, `×1.5–2`) comparing a peak slot's positive rates against
 * its owning node's off-peak rates; returns null when not strictly higher. */
export function peakMultiplierBadge(slotRates, baseRates) {
    const pairs = [
        [slotRates.inputPerMillion, baseRates.inputPerMillion],
        [slotRates.outputPerMillion, baseRates.outputPerMillion],
        [slotRates.cacheReadPerMillion ?? slotRates.inputPerMillion, baseRates.cacheReadPerMillion ?? baseRates.inputPerMillion],
        [slotRates.cacheWritePerMillion ?? slotRates.inputPerMillion, baseRates.cacheWritePerMillion ?? baseRates.inputPerMillion],
    ];
    const ratios = [];
    for (const [peak, base] of pairs) {
        if (peak > 0 && base > 0)
            ratios.push(peak / base);
    }
    if (ratios.length === 0)
        return null;
    const min = Math.min(...ratios);
    const max = Math.max(...ratios);
    if (min <= 1.01)
        return null;
    if (max - min <= 0.05)
        return `×${formatMult((min + max) / 2)}`;
    return `×${formatMult(min)}–${formatMult(max)}`;
}
/** True when any daily peak slot on `rules` carries holiday/exception calendar dates. */
export function hasHolidayCalendarSlots(rules) {
    const slotHasCal = (slot) => (slot.offDays?.length ?? 0) > 0 || (slot.workDays?.length ?? 0) > 0;
    if (rules.dailySlots.some(slotHasCal))
        return true;
    if (rules.contextTiers.some(tier => tier.dailySlots?.some(slotHasCal) ?? false))
        return true;
    return rules.timeRules.some(rule => (rule.dailySlots?.some(slotHasCal) ?? false)
        || (rule.contextTiers?.some(tier => tier.dailySlots?.some(slotHasCal) ?? false) ?? false));
}
/** Short holiday/exception calendar qualifier for one peak slot, if any. */
function slotCalendarNote(slot, t) {
    const hasOff = slot.offDays !== undefined && slot.offDays.length > 0;
    const hasWork = slot.workDays !== undefined && slot.workDays.length > 0;
    if (hasOff && hasWork)
        return t('pricing.exclHolidaysInclWorkdays');
    if (hasOff)
        return t('pricing.exclHolidays');
    if (hasWork)
        return t('pricing.inclWorkdays');
    return null;
}
/** The when-it-applies text of one peak slot: its label, optional weekday and
 * holiday-calendar restriction, and its windows. */
export function slotCondition(slot, t) {
    const baseLabel = slot.label ?? t('pricing.peak');
    const daysText = formatDaysOfWeek(slot.daysOfWeek, t);
    const calNote = slotCalendarNote(slot, t);
    const dayQualifier = daysText !== null
        ? (calNote !== null ? t('pricing.calendarSuffix', { base: daysText, note: calNote }) : daysText)
        : calNote;
    const windowsText = slot.windows.map(windowText).join(t('pricing.windowSep'));
    const tzSuffix = slot.tzOffsetHours !== undefined && slot.tzOffsetHours !== SLOT_TZ_OFFSET_HOURS
        ? ` (${formatUtcOffset(slot.tzOffsetHours)})`
        : '';
    return dayQualifier !== null
        ? `${baseLabel} · ${dayQualifier} ${windowsText}${tzSuffix}`
        : `${baseLabel} ${windowsText}${tzSuffix}`;
}
/**
 * The price rows of one rate node (a time rule's or the model root's): the
 * node's own base rates (labeled off-peak when the node defines peak slots),
 * then its context tiers (ascending, each followed by the peak slots hanging
 * on that tier), then the node's peak slots — mirroring {@link resolveRate}'s
 * node chain, where a matching tier's slots replace the node's and peak rates
 * replace the node's rates wholesale.
 */
function nodePriceRows(node, t) {
    const nodeSlots = node.slots ?? [];
    const rows = [{
            condition: nodeSlots.length > 0 ? t('pricing.offPeak') : t('pricing.default'),
            rates: node.rates,
        }];
    const tiers = [...node.tiers ?? []].sort((a, b) => a.threshold - b.threshold);
    for (const tier of tiers) {
        const tierSlots = tier.dailySlots ?? [];
        const tierCondition = t('pricing.tier', { threshold: formatTokens(tier.threshold) });
        rows.push({
            condition: tierSlots.length > 0 ? `${tierCondition} · ${t('pricing.offPeak')}` : tierCondition,
            rates: tier.rates,
        });
        for (const slot of tierSlots) {
            rows.push({
                condition: `${tierCondition} · ${slotCondition(slot, t)}`,
                rates: slot.rates,
                multiplier: peakMultiplierBadge(slot.rates, tier.rates),
            });
        }
    }
    for (const slot of nodeSlots) {
        rows.push({
            condition: slotCondition(slot, t),
            rates: slot.rates,
            multiplier: peakMultiplierBadge(slot.rates, node.rates),
        });
    }
    return rows;
}
/**
 * One model's price table: rows are billing conditions — grouped into the
 * model root (“常规”, omitted when it is the only group) and one group per
 * time rule with its date window — so tier, peak, and time-rule pricing
 * each show when they apply and what they bill. The structure mirrors
 * {@link resolveRate}'s node chain.
 */
export function ModelPriceTable({ rules, view, t }) {
    // Groups follow resolveRate's chain: the model root (the current era)
    // first, then each time rule as an isolated price world, newest era
    // first (descending rule end), regardless of the feed's listing order.
    const groups = [
        {
            title: rules.timeRules.length > 0 ? t('pricing.regular') : null,
            rows: nodePriceRows({ rates: rules.base, tiers: rules.contextTiers, slots: rules.dailySlots }, t),
        },
        ...[...rules.timeRules]
            .sort((a, b) => b.endTime - a.endTime)
            .map(rule => ({
            // A zero start (the “since forever” rules some feeds carry) drops
            // the bogus 1970 date and reads as “through <end>”.
            title: `${rule.label !== undefined ? `${rule.label} ` : ''}${rule.startTime > 0 ? `${dayKeyOf(new Date(rule.startTime * 1000))} ~ ` : '~ '}${dayKeyOf(new Date(rule.endTime * 1000))}`,
            rows: nodePriceRows({ rates: rule.rates, tiers: rule.contextTiers, slots: rule.dailySlots }, t),
        })),
    ];
    return (_jsxs("div", { className: styles['tableWrap'], children: [_jsxs("table", { className: styles['table'], "aria-label": t('pricing.title'), children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: styles['conditionHead'], children: t('pricing.condition') }), _jsxs("th", { children: [t('pricing.input'), t('pricing.perMillion')] }), _jsxs("th", { children: [t('pricing.output'), t('pricing.perMillion')] }), _jsxs("th", { children: [t('pricing.cacheRead'), t('pricing.perMillion')] }), _jsxs("th", { children: [t('pricing.cacheWrite'), t('pricing.perMillion')] })] }) }), _jsx("tbody", { children: groups.flatMap(group => [
                            ...(group.title !== null
                                ? [
                                    _jsx("tr", { className: styles['groupRow'], children: _jsx("td", { colSpan: 5, children: group.title }) }, group.title),
                                ]
                                : []),
                            ...group.rows.map((row, index) => {
                                const billed = billedRates(row.rates, view);
                                return (_jsxs("tr", { children: [_jsxs("td", { className: styles['conditionCell'], children: [_jsx("span", { children: row.condition }), row.multiplier !== undefined && row.multiplier !== null
                                                    ? _jsx("span", { className: styles['peakMult'], children: row.multiplier })
                                                    : null] }), _jsx("td", { children: billed.input }), _jsx("td", { children: billed.output }), _jsx("td", { children: billed.cacheRead }), _jsx("td", { children: billed.cacheWrite })] }, `${group.title ?? ''}-${index}-${row.condition}`));
                            }),
                        ]) })] }), hasDailySlots(rules)
                ? _jsx("p", { className: styles['rateNote'], children: t(hasHolidayCalendarSlots(rules) ? 'pricing.tzHolidayNote' : 'pricing.tzNote') })
                : null, view.symbol === '$'
                ? _jsx("p", { className: styles['rateNote'], children: t('pricing.exchangeRateNote', { rate: formatRate(view.rate) }) })
                : null] }));
}
/**
 * The pricing dialog of one model. Mounts only while a model is selected;
 * every close path funnels through the dialog's `close` event, which clears
 * the selection and unmounts it.
 */
export function PricingDialog({ model, rules, view, onClose, t, providerOnly, providerEntries, providers }) {
    const dialogRef = useRef(null);
    const [selectedProviderId, setSelectedProviderId] = useState(() => providerOnly === true && providerEntries !== undefined && providerEntries.length > 0
        ? providerEntries[0].providerId
        : '');
    // The backdrop-close press guard: a text-selection drag released outside
    // the dialog lands its click on the dialog element (the click fires on
    // the press/release targets' common ancestor, and outside a top-layer
    // dialog every point resolves to the dialog) — the same target a real
    // backdrop click produces. Only a press that began on the backdrop may
    // close; see the overview dialog's backdropPress for the full story.
    const backdropPress = useRef(false);
    useEffect(() => {
        const dialog = dialogRef.current;
        if (dialog !== null && !dialog.open)
            dialog.showModal();
    }, []);
    useEffect(() => {
        setSelectedProviderId(providerOnly === true && providerEntries !== undefined && providerEntries.length > 0
            ? providerEntries[0].providerId
            : '');
    }, [model, providerOnly, providerEntries]);
    const hasProviders = providerEntries !== undefined && providerEntries.length > 0;
    const activeEntry = hasProviders && selectedProviderId !== ''
        ? providerEntries.find(entry => entry.providerId === selectedProviderId)
        : undefined;
    const activeRules = activeEntry !== undefined ? activeEntry.rules : rules;
    return (_jsxs("dialog", { ref: dialogRef, className: styles['dialog'], "aria-label": t('pricing.title'), onClose: onClose,
        // A click that landed on the dialog element itself hit the backdrop
        // (the content sits in child elements), which closes like Esc does —
        // but only when the press started there too: a selection drag
        // released outside produces the same click target.
        onMouseDown: event => { backdropPress.current = event.target === dialogRef.current; }, onClick: event => {
            if (event.target === dialogRef.current && backdropPress.current)
                dialogRef.current?.close();
        }, onKeyDown: event => { if (event.key === 'Escape')
            event.stopPropagation(); }, children: [_jsxs("div", { className: styles['dialogHead'], children: [_jsxs("span", { className: styles['dialogTitleWrap'], children: [_jsx("span", { className: styles['dialogTitle'], children: model }), providerOnly === true
                                ? (_jsx(HoverHint, { label: t('pricing.providerOnlyHint'), side: "bottom", align: "start", maxWidth: 320, children: _jsx("span", { className: styles['helpBadge'], tabIndex: 0, role: "note", "aria-label": t('card.hintBadgeAria'), children: "?" }) }))
                                : null] }), _jsx("button", { type: "button", className: styles['dialogClose'], "aria-label": t('pricing.close'), autoFocus: true, onClick: () => dialogRef.current?.close(), children: "\u2715" })] }), hasProviders
                ? (_jsxs("div", { className: styles['providerTabs'], role: "tablist", children: [providerOnly !== true
                            ? (_jsx("button", { type: "button", role: "tab", "aria-selected": selectedProviderId === '', className: styles['providerTab'], onClick: () => setSelectedProviderId(''), children: t('pricing.providerOfficial') }))
                            : null, providerEntries.map(entry => (_jsx("button", { type: "button", role: "tab", "aria-selected": selectedProviderId === entry.providerId, className: styles['providerTab'], onClick: () => setSelectedProviderId(entry.providerId), children: providers?.[entry.providerId]?.label ?? entry.providerId }, entry.providerId)))] }))
                : null, _jsx(ModelPriceTable, { rules: activeRules, view: view, t: t })] }));
}
//# sourceMappingURL=PricingDialog.js.map