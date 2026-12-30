import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Range date picker (browser half): the filter bar's single date control —
 * one trigger showing the active day range plus a lightweight calendar
 * popover. The range is picked with two clicks: the first lands an anchor
 * (start or end, order does not matter), the second settles the range
 * (min/max sorted); month navigation keeps the anchor, so a range may span
 * months (navigate, click, navigate back, click). While an anchor is live,
 * hovering previews the pending range; Escape or an outside pointerdown
 * closes the popover and DISCARDS the unfinished anchor (the committed
 * filters never change on cancel). A clear affordance releases the range
 * back to unconstrained — the capability the two native date inputs it
 * replaces carried.
 *
 * The popover interaction copies QuotaButton's pattern verbatim (click
 * toggles, document pointerdown outside closes, Escape closes); the plate
 * styling mirrors its panel (menu background, inverted border, shadow,
 * z-index 100).
 *
 * @module token-usage/client/DateRangePicker
 */
import { useEffect, useRef, useState } from 'react';
import { dayKeyOf, monthGrid, monthViewOf, shiftMonth } from "./day.js";
import { useDropdownClamp } from "./use-dropdown-clamp.js";
import { registerOverlayEscape } from "./use-floating-overlay.js";
import styles from './DateRangePicker.module.css';
/** Monday-first weekday header keys (index 0 = Monday). */
const WEEKDAY_KEYS = [
    'calendar.weekday.0', 'calendar.weekday.1', 'calendar.weekday.2', 'calendar.weekday.3',
    'calendar.weekday.4', 'calendar.weekday.5', 'calendar.weekday.6',
];
/** The month view the popover opens on: the range end, else its start, else today. */
function initialView(from, to, todayKey) {
    const focus = to !== '' ? to : from !== '' ? from : (todayKey ?? dayKeyOf(new Date()));
    return monthViewOf(focus);
}
/**
 * Render the trigger + calendar popover.
 * @param props - the committed range, the change lift, and the locale seat.
 * @returns the inline wrapper holding the trigger and, while open, the panel.
 */
export function DateRangePicker({ from, to, onChange, t, placement = 'bottom', clearable = true, todayKey, }) {
    const rootRef = useRef(null);
    const panelRef = useRef(null);
    const [open, setOpen] = useState(false);
    const shiftX = useDropdownClamp(open, panelRef);
    const [view, setView] = useState(() => initialView(from, to, todayKey));
    // The first click's day key; null until it lands, cleared on close.
    const [anchor, setAnchor] = useState(null);
    // The hovered day key while an anchor is live (range preview); else null.
    const [hovered, setHovered] = useState(null);
    // Every close path funnels here: cancel discards the unfinished anchor
    // (only a second click or the clear button commits anything).
    const closePanel = () => {
        setOpen(false);
        setAnchor(null);
        setHovered(null);
    };
    // Opening resets the selection progress and lands on the focused month.
    const openPanel = () => {
        setView(initialView(from, to, todayKey));
        setAnchor(null);
        setHovered(null);
        setOpen(true);
    };
    // Outside click / Escape close — register on the shared LIFO Escape stack
    // so dismissing the popover never leaks Escape to an enclosing dialog.
    useEffect(() => {
        if (!open)
            return;
        const onPointerDown = (event) => {
            if (event.target instanceof Node && rootRef.current?.contains(event.target) === true)
                return;
            closePanel();
        };
        const unregisterEscape = registerOverlayEscape({
            panelRef,
            onEscape: closePanel,
        });
        document.addEventListener('pointerdown', onPointerDown);
        return () => {
            unregisterEscape();
            document.removeEventListener('pointerdown', onPointerDown);
        };
    }, [open]);
    // The two-click state machine: first click anchors, second settles the
    // sorted range, commits it, and closes. Clicking an EARLIER day second
    // still yields from <= to (the order of the two clicks never matters).
    const pickDay = (day) => {
        if (anchor === null) {
            setAnchor(day);
            return;
        }
        const lo = anchor < day ? anchor : day;
        const hi = anchor < day ? day : anchor;
        closePanel();
        onChange({ from: lo, to: hi });
    };
    const clear = () => {
        closePanel();
        onChange({ from: '', to: '' });
    };
    // What the grid highlights: the pending anchor (previewing through the
    // hover when one is live) while selecting, else the committed range.
    const shown = anchor !== null
        ? {
            from: hovered !== null && hovered < anchor ? hovered : anchor,
            to: hovered !== null && hovered > anchor ? hovered : anchor,
        }
        : { from, to };
    const today = todayKey ?? dayKeyOf(new Date());
    const summary = from !== '' && to !== ''
        ? `${from} ${t('filter.separator')} ${to}`
        : from !== ''
            ? from
            : to !== ''
                ? to
                : t('filter.allDates');
    return (_jsxs("span", { ref: rootRef, className: styles['wrapper'], children: [_jsx("button", { type: "button", className: styles['trigger'], "aria-label": t('filter.dateRange'), "aria-expanded": open, onClick: () => { (open ? closePanel : openPanel)(); }, children: summary }), open
                ? (_jsxs("div", { ref: panelRef, className: placement === 'top' ? `${styles['panel']} ${styles['panelTop']}` : styles['panel'], style: shiftX !== 0 ? { transform: `translateX(${String(shiftX)}px)` } : undefined, role: "dialog", "aria-label": t('filter.dateRange'), children: [_jsxs("div", { className: styles['head'], children: [_jsx("button", { type: "button", className: styles['nav'], "aria-label": t('calendar.prevMonth'), onClick: () => { setView(shiftMonth(view, -1)); }, children: "\u2039" }), _jsx("span", { className: styles['monthTitle'], children: t('calendar.monthTitle', { year: String(view.year), month: String(view.month + 1) }) }), _jsx("button", { type: "button", className: styles['nav'], "aria-label": t('calendar.nextMonth'), onClick: () => { setView(shiftMonth(view, 1)); }, children: "\u203A" })] }), _jsx("div", { className: styles['weekdays'], children: WEEKDAY_KEYS.map(key => _jsx("span", { className: styles['weekday'], children: t(key) }, key)) }), _jsx("div", { className: styles['grid'], children: monthGrid(view).map(cell => {
                                if (!cell.inMonth) {
                                    // Neighbouring-month days render as blank placeholders so
                                    // the shown month's date texts stay unique.
                                    return _jsx("span", { className: styles['blank'], "aria-hidden": "true" }, `blank-${cell.day}`);
                                }
                                const classes = [styles['day']];
                                if (cell.day === shown.from || cell.day === shown.to)
                                    classes.push(styles['daySelected']);
                                else if (shown.from !== '' && cell.day > shown.from && cell.day < shown.to)
                                    classes.push(styles['dayInRange']);
                                if (cell.day === today)
                                    classes.push(styles['dayToday']);
                                return (_jsx("button", { type: "button", className: classes.join(' '), "aria-label": cell.day, "aria-pressed": cell.day === shown.from || cell.day === shown.to, "aria-current": cell.day === today ? 'date' : undefined, onMouseEnter: () => { setHovered(cell.day); }, onMouseLeave: () => { setHovered(null); }, onClick: () => { pickDay(cell.day); }, children: Number(cell.day.slice(8)) }, cell.day));
                            }) }), clearable ? (_jsx("div", { className: styles['foot'], children: _jsx("button", { type: "button", className: styles['clear'], onClick: clear, children: t('filter.clear') }) })) : null] }))
                : null] }));
}
//# sourceMappingURL=DateRangePicker.js.map