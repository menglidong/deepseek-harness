/**
 * Menu select (browser half): the filter bar's themed dropdown — one
 * trigger button plus a menu popover. It replaces the native `<select>`,
 * whose UA-painted option list ignores every design token (the shell sets
 * no color-scheme on plugin content, so it renders unthemed), and pairs
 * with the DateRangePicker so all three filter controls share one popover
 * language.
 *
 * Keyboard follows the listbox idiom: opening (trigger click, Enter, or
 * its arrow keys) lands focus on the SELECTED option — scrolled to the
 * center like the native select — or the first one; ArrowUp/Down and
 * Home/End roam (options are tabIndex -1, so Tab skips the list);
 * Enter/Space commits the focused row; Escape closes and returns focus
 * to the trigger; committing closes and refocuses the trigger too. An
 * outside pointerdown closes without stealing focus. The option list
 * carries listbox/option semantics with the selection marked
 * (aria-selected plus a check).
 *
 * The popover interaction copies QuotaButton's pattern verbatim (click
 * toggles, document pointerdown outside closes, Escape closes); the plate
 * styling mirrors the date-range picker's panel.
 *
 * @module token-usage/client/MenuSelect
 */
import type { ReactNode } from 'react';
/** One selectable entry of the menu. */
export interface MenuOption {
    value: string;
    label: string;
}
/** Props: the committed value, the option list, and the change lift. */
export interface MenuSelectProps {
    /** Optional DOM id on the trigger button so a form `<label htmlFor>` binds to it. */
    id?: string;
    value: string;
    options: readonly MenuOption[];
    /** Accessible name for the trigger and the listbox popup. */
    ariaLabel: string;
    onChange: (next: string) => void;
    /** Stretch variant: shrinkable, capped, ellipsized (the model menu). */
    grow?: boolean;
    /** Full-width form variant: fills its parent row and aligns trigger text left. */
    fullWidth?: boolean;
    /** Disable opening and interaction while preserving the current selection display. */
    disabled?: boolean;
    /**
     * Portal the listbox panel into the enclosing `<dialog>` (or `document.body`)
     * with fixed viewport placement so scroll containers cannot clip options.
     */
    portal?: boolean;
    /** Show a sticky search input at the top of the popover to filter options. */
    searchable?: boolean;
    /** Placeholder copy for the search input when `searchable` is true. */
    searchPlaceholder?: string;
    /** Empty-state text when search matches no regular options. */
    emptyText?: string;
    /** Option values kept pinned below a divider even when filtered out (e.g. manual entry). */
    pinnedBottomValues?: readonly string[];
    /** Portal and position the panel with `useFloatingOverlay` to escape scrollable containers. */
    floating?: boolean;
}
/**
 * Render the trigger + menu popover.
 * @param props - the committed value, options, name, and change lift.
 * @returns the inline wrapper holding the trigger and, while open, the list.
 */
export declare function MenuSelect({ id, value, options, ariaLabel, onChange, grow, fullWidth, disabled, portal, searchable, searchPlaceholder, emptyText, pinnedBottomValues, floating, }: MenuSelectProps): ReactNode;
//# sourceMappingURL=MenuSelect.d.ts.map