/**
 * Pure viewport-relative placement math and fixed-containing-block helpers
 * shared by floating tooltips, pinnable explanation cards, and detail popovers.
 *
 * @module token-usage/client/overlay-position
 */
/** Minimal bounding box shape compatible with `DOMRect`. */
export interface RectLike {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly width: number;
    readonly height: number;
}
/** Minimal panel or viewport dimensions in CSS pixels. */
export interface SizeLike {
    readonly width: number;
    readonly height: number;
}
/** Preferred placement side of a floating overlay relative to its anchor. */
export type FloatingSide = 'top' | 'bottom' | 'right';
/** Inputs to {@link computeFloatingPosition}. */
export interface FloatingPositionInput {
    readonly anchor: RectLike;
    readonly panel: SizeLike;
    readonly viewport: SizeLike;
    readonly preferredSide: FloatingSide;
    readonly align?: 'center' | 'start';
    readonly gap?: number;
    readonly margin?: number;
    /** Constrain height and allow internal scrolling when the panel overflows. */
    readonly constrainHeight?: boolean;
    /** Optional upper cap (px) on `maxHeight` when `constrainHeight` is true. */
    readonly maxHeightCap?: number;
}
/** Computed viewport coordinates for a `position: fixed` floating surface. */
export interface FloatingPositionResult {
    readonly left: number;
    readonly top: number;
    readonly side: FloatingSide;
    readonly maxHeight: number | undefined;
}
/**
 * Compute clamped viewport coordinates for a floating overlay relative to an
 * anchor rect. Preserves `preferredSide` whenever it fits; otherwise flips to
 * the side with more vertical room. Horizontal coordinates clamp inside
 * `[margin, viewport.width - panel.width - margin]`. When `constrainHeight` is
 * enabled, vertical space is also bounded so tall interactive cards scroll
 * internally instead of clipping outside the viewport.
 */
export declare function computeFloatingPosition(input: FloatingPositionInput): FloatingPositionResult;
/**
 * Pick the portal mount container for an overlay anchored at `anchor`.
 * Prefers the enclosing native `<dialog>` so the overlay renders inside its
 * top-layer stacking context instead of behind it; falls back to `document.body`.
 */
export declare function resolvePortalContainer(anchor: Element | null): HTMLElement | null;
/**
 * Return the viewport offset `(left, top)` of the nearest ancestor of
 * `portalContainer` (including itself) that creates a `position: fixed`
 * containing block, or `{ left: 0, top: 0 }` when fixed coordinates match the
 * layout viewport directly.
 */
export declare function getFixedContainingBlockOffset(portalContainer: Element | null): {
    left: number;
    top: number;
};
//# sourceMappingURL=overlay-position.d.ts.map