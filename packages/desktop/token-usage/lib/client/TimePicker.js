import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Themed 24-hour time picker (`HH:MM`, optionally `24:00`) replacing native
 * `<input type="time">`, whose Chromium dark-mode popup ignores plugin design
 * tokens. Uses `useFloatingOverlay` + dialog portal so the two-column hour /
 * minute popover never clips inside scrollable dialogs and consumes Escape
 * before enclosing modals.
 *
 * @module token-usage/client/TimePicker
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useFloatingOverlay } from "./use-floating-overlay.js";
import css from './TimePicker.module.css';
const HOURS_24 = Array.from({ length: 24 }, (_, i) => i);
const HOURS_WITH_END_OF_DAY = [...HOURS_24, 24];
const MINUTES_60 = Array.from({ length: 60 }, (_, i) => i);
const QUICK_MINUTES = [0, 30];
function pad2(n) {
    return String(n).padStart(2, '0');
}
function formatMinuteOfDay(minute) {
    if (minute >= 1440)
        return '24:00';
    const clamped = ((Math.floor(minute) % 1440) + 1440) % 1440;
    return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`;
}
/**
 * Render a themed `HH:MM` trigger button and two-column floating time popover.
 */
export function TimePicker({ valueMinute, allowEndOfDay = false, ariaLabel, hourLabel, minuteLabel, doneLabel, disabled = false, onChange, }) {
    const triggerRef = useRef(null);
    const panelRef = useRef(null);
    const hourListRef = useRef(null);
    const minuteListRef = useRef(null);
    const hourBtnRefs = useRef([]);
    const minuteBtnRefs = useRef([]);
    const [open, setOpen] = useState(false);
    const currentHour = valueMinute >= 1440 ? (allowEndOfDay ? 24 : 0) : Math.floor(Math.max(0, valueMinute) / 60);
    const currentMinute = valueMinute >= 1440 ? 0 : Math.max(0, valueMinute) % 60;
    const hours = allowEndOfDay ? HOURS_WITH_END_OF_DAY : HOURS_24;
    const overlay = useFloatingOverlay({
        open,
        anchor: triggerRef,
        panelRef,
        preferredSide: 'bottom',
        align: 'start',
        gap: 6,
        margin: 10,
        estimatedWidth: 168,
        estimatedHeight: 256,
        onOutsideScroll: 'reposition',
        dismissOnOutsidePointer: true,
        restoreFocusOnDismiss: true,
        onDismiss: () => { setOpen(false); },
    });
    useEffect(() => {
        if (disabled && open)
            setOpen(false);
    }, [disabled, open]);
    // Center the active hour and minute inside their own columns on open.
    useEffect(() => {
        if (!open)
            return;
        const centerInScrollport = (container, item) => {
            if (container === null || item === null || item === undefined)
                return;
            if (container.scrollHeight > container.clientHeight) {
                container.scrollTop = Math.max(0, item.offsetTop - (container.clientHeight - item.offsetHeight) / 2);
            }
        };
        centerInScrollport(hourListRef.current, hourBtnRefs.current[currentHour]);
        centerInScrollport(minuteListRef.current, minuteBtnRefs.current[currentMinute]);
    }, [open]);
    const selectHour = (hour) => {
        if (hour === 24) {
            onChange(1440);
            overlay.dismissWithFocus();
            return;
        }
        const nextMin = currentHour === 24 ? 0 : currentMinute;
        onChange(hour * 60 + nextMin);
    };
    const selectMinute = (minute) => {
        const baseHour = currentHour === 24 ? 23 : currentHour;
        onChange(baseHour * 60 + minute);
    };
    const onTriggerKeyDown = (event) => {
        if (disabled)
            return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!open)
                setOpen(true);
        }
    };
    const panelNode = open ? (_jsxs("div", { ref: panelRef, className: css.panel, style: {
            left: `${String(overlay.left)}px`,
            top: `${String(overlay.top)}px`,
        }, role: "dialog", "aria-label": ariaLabel, "data-time-picker-panel": "true", children: [_jsxs("div", { className: css.columnsHead, children: [_jsx("span", { className: css.colTitle, children: hourLabel }), _jsx("span", { className: css.colTitle, children: minuteLabel })] }), _jsxs("div", { className: css.columns, children: [_jsx("div", { ref: hourListRef, className: css.column, role: "listbox", "aria-label": hourLabel, children: hours.map(h => {
                            const active = h === currentHour;
                            return (_jsx("button", { ref: el => { hourBtnRefs.current[h] = el; }, type: "button", role: "option", "aria-selected": active, className: active ? `${css.cell} ${css.cellActive}` : css.cell, onClick: () => { selectHour(h); }, children: pad2(h) }, h));
                        }) }), _jsx("div", { className: css.colDivider, "aria-hidden": "true" }), _jsx("div", { ref: minuteListRef, className: css.column, role: "listbox", "aria-label": minuteLabel, children: MINUTES_60.map(m => {
                            const active = m === currentMinute && currentHour < 24;
                            const minuteDisabled = currentHour === 24 && m !== 0;
                            return (_jsx("button", { ref: el => { minuteBtnRefs.current[m] = el; }, type: "button", role: "option", "aria-selected": active, disabled: minuteDisabled, className: active ? `${css.cell} ${css.cellActive}` : css.cell, onClick: () => { selectMinute(m); }, children: pad2(m) }, m));
                        }) })] }), _jsxs("div", { className: css.footer, children: [_jsx("div", { className: css.quickRow, children: QUICK_MINUTES.map(qm => (_jsxs("button", { type: "button", disabled: currentHour === 24 && qm !== 0, className: currentMinute === qm && currentHour < 24 ? `${css.quickBtn} ${css.quickBtnActive}` : css.quickBtn, onClick: () => { selectMinute(qm); }, children: [":", pad2(qm)] }, qm))) }), _jsx("button", { type: "button", className: css.doneBtn, onClick: () => { overlay.dismissWithFocus(); }, children: doneLabel })] })] })) : null;
    return (_jsxs("span", { className: css.wrapper, children: [_jsxs("button", { ref: triggerRef, type: "button", className: css.trigger, disabled: disabled, "aria-label": ariaLabel, "aria-expanded": open, "aria-haspopup": "dialog", "data-time-picker-trigger": "true", onClick: () => { setOpen(prev => !prev); }, onKeyDown: onTriggerKeyDown, children: [_jsx("span", { className: css.triggerText, children: formatMinuteOfDay(valueMinute) }), _jsxs("svg", { className: css.clockIcon, viewBox: "0 0 14 14", fill: "none", "aria-hidden": "true", children: [_jsx("circle", { cx: "7", cy: "7", r: "5.3", stroke: "currentColor", strokeWidth: "1.25" }), _jsx("path", { d: "M7 4.2V7.2L9 8.4", stroke: "currentColor", strokeWidth: "1.25", strokeLinecap: "round", strokeLinejoin: "round" })] })] }), overlay.portalTarget !== null ? createPortal(panelNode, overlay.portalTarget) : panelNode] }));
}
//# sourceMappingURL=TimePicker.js.map