/**
 * Viewport horizontal-clamping hook for inline `position: absolute` dropdown
 * panels (`DateRangePicker`, `MenuSelect`, `ExportMenu`).
 *
 * Narrow viewports (`<= 390px`) often place triggers near a right or left
 * edge where an unshifted `left: 0` or `right: 0` panel would overflow the
 * viewport. Measures the panel synchronously before paint, strips any
 * previously applied `translateX` to recover its natural position without
 * oscillation, and returns an integer `shiftX` keeping the panel inside
 * `[margin, window.innerWidth - margin]`.
 *
 * @module token-usage/client/use-dropdown-clamp
 */
import type { RefObject } from 'react';
/**
 * Compute horizontal `translateX` offset (px) to keep an open dropdown panel
 * within the horizontal viewport bounds.
 * @param open - whether the dropdown panel is currently mounted and open.
 * @param panelRef - ref pointing to the positioned `.panel` element.
 * @param margin - minimum horizontal clearance (px) from both viewport edges.
 * @returns integer horizontal offset in px (`0` when closed or unshifted).
 */
export declare function useDropdownClamp(open: boolean, panelRef: RefObject<HTMLElement | null>, margin?: number): number;
//# sourceMappingURL=use-dropdown-clamp.d.ts.map