/**
 * Shared floating-overlay lifecycle hook and LIFO Escape stack for tooltips,
 * pinnable explanation cards, and click-open detail popovers.
 *
 * Unifies:
 * - Pure viewport-relative placement via {@link computeFloatingPosition} plus
 *   transformed-ancestor containing-block compensation;
 * - Portal container selection (`anchor.closest('dialog') ?? document.body`);
 * - Dark-mode `color-scheme` mirroring onto the portaled node;
 * - Top-most-only `Escape` dismissal (prevents closing underlying host dialogs
 *   or settings pages when dismissing an inner overlay);
 * - Animation-frame coalesced resize / external-scroll reflow, ignoring scroll
 *   events inside the overlay itself, with clean separation between scroll-to-
 *   close tooltips and scroll-to-reposition cards;
 * - Optional outside-pointer dismissal and focus restoration.
 *
 * @module token-usage/client/use-floating-overlay
 */
import type { RefObject } from 'react';
import { type FloatingSide } from './overlay-position.ts';
interface EscapeStackEntry {
    panelRef: RefObject<HTMLElement | null>;
    onEscape: () => void;
}
/**
 * Register a dismiss handler onto the top of the floating-overlay Escape stack.
 * Only the most recently opened overlay receives Escape and stops propagation.
 */
export declare function registerOverlayEscape(entry: EscapeStackEntry): () => void;
export interface UseFloatingOverlayOptions {
    /** Whether the overlay is currently open. */
    readonly open: boolean;
    /** Trigger / anchor element (either a React ref or a direct HTMLElement). */
    readonly anchor: RefObject<HTMLElement | null> | HTMLElement | null;
    /** Portaled overlay root ref (for measurement, scroll exemption, theming). */
    readonly panelRef: RefObject<HTMLElement | null>;
    /** Preferred side when viewport room permits. */
    readonly preferredSide: FloatingSide;
    /** Horizontal alignment relative to anchor (default `'center'`). */
    readonly align?: 'center' | 'start';
    /** Separation between anchor and overlay in px (default 8). */
    readonly gap?: number;
    /** Viewport edge margin in px (default 12). */
    readonly margin?: number;
    /** Fallback width (px) before measurable layout is available. */
    readonly estimatedWidth: number;
    /** Fallback height (px) before measurable layout is available. */
    readonly estimatedHeight: number;
    /** Constrain height and allow internal scrolling on viewport overflow. */
    readonly constrainHeight?: boolean;
    /** Optional upper cap (px) on `maxHeight` when `constrainHeight` is true. */
    readonly maxHeightCap?: number;
    /** External scroll policy: `'close'` for transient hover tips, `'reposition'` for pinned/detail cards. */
    readonly onOutsideScroll: 'close' | 'reposition';
    /** Window resize policy (default `'reposition'`). */
    readonly onResize?: 'close' | 'reposition';
    /** Close when clicking outside both anchor and overlay. */
    readonly dismissOnOutsidePointer?: boolean;
    /** Restore keyboard focus to anchor when dismissed via Escape or `dismissWithFocus`. */
    readonly restoreFocusOnDismiss?: boolean;
    /** Close callback owned by the caller. */
    readonly onDismiss: () => void;
    /** Optional extra dependencies that trigger re-measurement while open. */
    readonly layoutDeps?: readonly unknown[];
}
export interface FloatingOverlayState {
    readonly left: number;
    readonly top: number;
    readonly side: FloatingSide;
    readonly maxHeight: number | undefined;
    readonly portalTarget: HTMLElement | null;
    /** Close the overlay and restore focus to the anchor when `restoreFocusOnDismiss` is set. */
    readonly dismissWithFocus: () => void;
}
/**
 * Manage positioning, portal container, dark-mode theme mirroring, top-most
 * Escape handling, scroll/resize lifecycle, and optional outside-click & focus
 * restoration for one floating overlay.
 */
export declare function useFloatingOverlay(options: UseFloatingOverlayOptions): FloatingOverlayState;
export {};
//# sourceMappingURL=use-floating-overlay.d.ts.map