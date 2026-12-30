/**
 * Themed multi-date off-peak calendar popover replacing native `<input type="date">`.
 * Reuses `DateRangePicker.module.css` calendar grid tokens and `./day.ts` month
 * math, rendered through `useFloatingOverlay` + dialog portal so it flips upward
 * cleanly near the bottom of `PeakRulesDialog` without clipping.
 *
 * @module token-usage/client/OffDayPicker
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
export interface OffDayPickerProps {
    /** Currently selected off-peak `YYYY-MM-DD` day keys. */
    selectedDays: readonly string[];
    /** Toggle one day in or out of the off-peak list. */
    onToggleDay: (day: string) => void;
    /** Button copy shown on the trigger. */
    triggerLabel: string;
    /** Accessible name for trigger and popover calendar. */
    ariaLabel: string;
    /** Footer button label jumping back to today's month. */
    todayLabel: string;
    /** Footer button label closing the calendar. */
    doneLabel: string;
    /** Disable opening and interaction. */
    disabled?: boolean;
    /** Localized translator for calendar weekday and month labels. */
    t: TranslateNS<'token-usage'>;
}
/**
 * Render a themed trigger button + floating calendar popover where clicking
 * any date toggles it in the off-peak list.
 */
export declare function OffDayPicker({ selectedDays, onToggleDay, triggerLabel, ariaLabel, todayLabel, doneLabel, disabled, t, }: OffDayPickerProps): ReactNode;
//# sourceMappingURL=OffDayPicker.d.ts.map