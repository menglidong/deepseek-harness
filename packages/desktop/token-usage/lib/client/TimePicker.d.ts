/**
 * Themed 24-hour time picker (`HH:MM`, optionally `24:00`) replacing native
 * `<input type="time">`, whose Chromium dark-mode popup ignores plugin design
 * tokens. Uses `useFloatingOverlay` + dialog portal so the two-column hour /
 * minute popover never clips inside scrollable dialogs and consumes Escape
 * before enclosing modals.
 *
 * @module token-usage/client/TimePicker
 */
import type { ReactNode } from 'react';
export interface TimePickerProps {
    /** Committed minute of day (`0..1439`, or `1440` when `allowEndOfDay` is true). */
    valueMinute: number;
    /** Allow selecting `24:00` (end of day). */
    allowEndOfDay?: boolean;
    /** Accessible name for trigger and popover dialog. */
    ariaLabel: string;
    /** Column heading for hours (e.g. `时` / `Hr`). */
    hourLabel: string;
    /** Column heading for minutes (e.g. `分` / `Min`). */
    minuteLabel: string;
    /** Footer close button label (e.g. `完成` / `Done`). */
    doneLabel: string;
    /** Disable opening and interaction. */
    disabled?: boolean;
    /** Called immediately when the user picks an hour, minute, or quick minute. */
    onChange: (nextMinute: number) => void;
}
/**
 * Render a themed `HH:MM` trigger button and two-column floating time popover.
 */
export declare function TimePicker({ valueMinute, allowEndOfDay, ariaLabel, hourLabel, minuteLabel, doneLabel, disabled, onChange, }: TimePickerProps): ReactNode;
//# sourceMappingURL=TimePicker.d.ts.map