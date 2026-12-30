import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Themed multi-date off-peak calendar popover replacing native `<input type="date">`.
 * Reuses `DateRangePicker.module.css` calendar grid tokens and `./day.ts` month
 * math, rendered through `useFloatingOverlay` + dialog portal so it flips upward
 * cleanly near the bottom of `PeakRulesDialog` without clipping.
 *
 * @module token-usage/client/OffDayPicker
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { dayKeyOf, monthGrid, monthViewOf, shiftMonth } from "./day.js";
import { useFloatingOverlay } from "./use-floating-overlay.js";
import calStyles from './DateRangePicker.module.css';
import css from './OffDayPicker.module.css';
const WEEKDAY_KEYS = [
    'calendar.weekday.0', 'calendar.weekday.1', 'calendar.weekday.2', 'calendar.weekday.3',
    'calendar.weekday.4', 'calendar.weekday.5', 'calendar.weekday.6',
];
/**
 * Render a themed trigger button + floating calendar popover where clicking
 * any date toggles it in the off-peak list.
 */
export function OffDayPicker({ selectedDays, onToggleDay, triggerLabel, ariaLabel, todayLabel, doneLabel, disabled = false, t, }) {
    const triggerRef = useRef(null);
    const panelRef = useRef(null);
    const [open, setOpen] = useState(false);
    const today = dayKeyOf(new Date());
    const [view, setView] = useState(() => monthViewOf(selectedDays[selectedDays.length - 1] ?? today));
    const selectedSet = useMemo(() => new Set(selectedDays), [selectedDays]);
    const overlay = useFloatingOverlay({
        open,
        anchor: triggerRef,
        panelRef,
        preferredSide: 'top',
        align: 'start',
        gap: 6,
        margin: 10,
        estimatedWidth: 266,
        estimatedHeight: 268,
        onOutsideScroll: 'reposition',
        dismissOnOutsidePointer: true,
        restoreFocusOnDismiss: true,
        onDismiss: () => { setOpen(false); },
        layoutDeps: [view.year, view.month],
    });
    useEffect(() => {
        if (disabled && open)
            setOpen(false);
    }, [disabled, open]);
    const openCalendar = () => {
        if (disabled)
            return;
        const latest = selectedDays[selectedDays.length - 1];
        setView(monthViewOf(latest ?? today));
        setOpen(true);
    };
    const panelNode = open ? (_jsxs("div", { ref: panelRef, className: css.panel, style: {
            left: `${String(overlay.left)}px`,
            top: `${String(overlay.top)}px`,
        }, role: "dialog", "aria-label": ariaLabel, "data-off-day-picker-panel": "true", children: [_jsxs("div", { className: calStyles['head'], children: [_jsx("button", { type: "button", className: calStyles['nav'], "aria-label": t('calendar.prevMonth'), onClick: () => { setView(shiftMonth(view, -1)); }, children: "\u2039" }), _jsx("span", { className: calStyles['monthTitle'], children: t('calendar.monthTitle', { year: String(view.year), month: String(view.month + 1) }) }), _jsx("button", { type: "button", className: calStyles['nav'], "aria-label": t('calendar.nextMonth'), onClick: () => { setView(shiftMonth(view, 1)); }, children: "\u203A" })] }), _jsx("div", { className: calStyles['weekdays'], children: WEEKDAY_KEYS.map(key => _jsx("span", { className: calStyles['weekday'], children: t(key) }, key)) }), _jsx("div", { className: calStyles['grid'], children: monthGrid(view).map(cell => {
                    if (!cell.inMonth) {
                        return _jsx("span", { className: calStyles['blank'], "aria-hidden": "true" }, `blank-${cell.day}`);
                    }
                    const picked = selectedSet.has(cell.day);
                    const classes = [calStyles['day']];
                    if (picked)
                        classes.push(css.dayPicked);
                    if (cell.day === today)
                        classes.push(calStyles['dayToday']);
                    return (_jsx("button", { type: "button", className: classes.join(' '), "aria-label": cell.day, "aria-pressed": picked, "aria-current": cell.day === today ? 'date' : undefined, onClick: () => { onToggleDay(cell.day); }, children: Number(cell.day.slice(8)) }, cell.day));
                }) }), _jsxs("div", { className: css.foot, children: [_jsx("button", { type: "button", className: calStyles['clear'], onClick: () => { setView(monthViewOf(today)); }, children: todayLabel }), _jsx("button", { type: "button", className: css.doneBtn, onClick: () => { overlay.dismissWithFocus(); }, children: doneLabel })] })] })) : null;
    return (_jsxs("span", { className: css.wrapper, children: [_jsxs("button", { ref: triggerRef, type: "button", className: css.trigger, disabled: disabled, "aria-label": ariaLabel, "aria-expanded": open, "aria-haspopup": "dialog", "data-off-day-picker-trigger": "true", onClick: () => { (open ? setOpen(false) : openCalendar()); }, children: [_jsxs("svg", { className: css.calendarIcon, viewBox: "0 0 14 14", fill: "none", "aria-hidden": "true", children: [_jsx("rect", { x: "1.6", y: "2.6", width: "10.8", height: "9.6", rx: "1.8", stroke: "currentColor", strokeWidth: "1.2" }), _jsx("path", { d: "M1.8 5.6H12.2M4.4 1.5V3.4M9.6 1.5V3.4", stroke: "currentColor", strokeWidth: "1.2", strokeLinecap: "round" })] }), _jsx("span", { children: triggerLabel })] }), overlay.portalTarget !== null ? createPortal(panelNode, overlay.portalTarget) : panelNode] }));
}
//# sourceMappingURL=OffDayPicker.js.map