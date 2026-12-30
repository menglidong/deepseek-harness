/**
 * Shared viewport-anchored body-portal hook for composer click-open panels
 * (`QuotaButton` and `CostPill`).
 *
 * The shell's active `composerSeat` carries `position: sticky`, `z-index: 9`,
 * and `will-change: transform` inside `[data-conversation-scroll]` (whose
 * `overflow-y: auto` computes `overflow-x: auto` too). Rendering a click-open
 * panel in place inside the seat traps its stacking context at `z-index: 9`
 * and lets a wide panel extend `[data-conversation-scroll]`'s horizontal scroll
 * width whenever a side panel narrows the conversation column. Portaling the
 * panel to `document.body` with `position: fixed; z-index: 1100` matches the
 * shell's own `ContextMeter` contract:
 *   - centers horizontally on the trigger, clamped inside viewport margins;
 *   - prefers above the trigger and flips below when vertical room is larger,
 *     bounding `maxHeight` to the tightest vertical clipping ancestor;
 *   - closes on Escape or pointerdown outside BOTH the anchor and the panel;
 *   - mirrors `document.documentElement.style.colorScheme` onto the portaled
 *     panel so scrollbars and controls stay themed in dark mode.
 *
 * @module token-usage/client/use-composer-portal-panel
 */
import type { CSSProperties, RefObject } from 'react';
/** Inputs for {@link useComposerPortalPanel}. */
export interface ComposerPortalPanelOptions {
    /** Whether the panel is open and mounted in `document.body`. */
    readonly open: boolean;
    /** Wrapper/trigger element the panel anchors to. */
    readonly anchorRef: RefObject<HTMLElement | null>;
    /** Portaled panel element (exempt from outside-pointer dismissal and themed). */
    readonly panelRef: RefObject<HTMLElement | null>;
    /** Fixed panel width in pixels (clamped to the viewport when narrower).
     * Mutually exclusive with `maxWidth`. */
    readonly width?: number;
    /** Cap in pixels for a content-sized panel (`width: max-content`, clamped
     * to the viewport when narrower). Mutually exclusive with `width`. */
    readonly maxWidth?: number;
    /** Callback invoked on outside pointerdown or Escape. */
    readonly onClose: () => void;
    /** Distance (px) between trigger edge and panel edge (default 8). */
    readonly gap?: number;
    /** Viewport edge margin (px) on all four sides (default 16). */
    readonly margin?: number;
}
/**
 * Compute viewport-fixed placement, outside-dismissal, and theme mirroring for
 * a body-portaled composer panel.
 * @param options - open state, refs, width, close callback, and spacing.
 * @returns inline style (`width`, `left`, `top` or `bottom`, `maxHeight`) to
 * spread onto the portaled `position: fixed` panel.
 */
export declare function useComposerPortalPanel({ open, anchorRef, panelRef, width, maxWidth, onClose, gap, margin, }: ComposerPortalPanelOptions): CSSProperties;
//# sourceMappingURL=use-composer-portal-panel.d.ts.map