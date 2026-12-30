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
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { computeFloatingPosition, getFixedContainingBlockOffset, resolvePortalContainer, } from "./overlay-position.js";
import { useColorSchemeMirror } from "./use-color-scheme.js";
const escapeStack = [];
function onGlobalEscape(event) {
    if (event.key !== 'Escape' || escapeStack.length === 0)
        return;
    const top = escapeStack[escapeStack.length - 1];
    if (top === undefined)
        return;
    // If a native modal <dialog open> sits above this overlay (i.e. the event
    // originated inside an open <dialog> that does NOT contain our panel), let
    // that dialog handle Escape first.
    const target = event.target;
    if (target instanceof Element) {
        const activeDialog = target.closest('dialog[open]');
        const panel = top.panelRef.current;
        if (activeDialog !== null && (panel === null || !activeDialog.contains(panel))) {
            return;
        }
    }
    event.preventDefault();
    event.stopPropagation();
    top.onEscape();
}
/**
 * Register a dismiss handler onto the top of the floating-overlay Escape stack.
 * Only the most recently opened overlay receives Escape and stops propagation.
 */
export function registerOverlayEscape(entry) {
    if (escapeStack.length === 0 && typeof window !== 'undefined') {
        window.addEventListener('keydown', onGlobalEscape, true);
    }
    escapeStack.push(entry);
    return () => {
        const idx = escapeStack.lastIndexOf(entry);
        if (idx !== -1)
            escapeStack.splice(idx, 1);
        if (escapeStack.length === 0 && typeof window !== 'undefined') {
            window.removeEventListener('keydown', onGlobalEscape, true);
        }
    };
}
function resolveAnchorElement(anchor) {
    if (anchor === null)
        return null;
    if ('current' in anchor)
        return anchor.current;
    return anchor;
}
/**
 * Manage positioning, portal container, dark-mode theme mirroring, top-most
 * Escape handling, scroll/resize lifecycle, and optional outside-click & focus
 * restoration for one floating overlay.
 */
export function useFloatingOverlay(options) {
    const { open, anchor, panelRef, preferredSide, align = 'center', gap = 8, margin = 12, estimatedWidth, estimatedHeight, constrainHeight = false, maxHeightCap, onOutsideScroll, onResize = 'reposition', dismissOnOutsidePointer = false, restoreFocusOnDismiss = false, onDismiss, layoutDeps = [], } = options;
    const onDismissRef = useRef(onDismiss);
    onDismissRef.current = onDismiss;
    const [coords, setCoords] = useState({
        left: margin,
        top: margin,
        side: preferredSide,
        maxHeight: constrainHeight ? maxHeightCap : undefined,
    });
    useColorSchemeMirror(panelRef, open);
    const anchorEl = resolveAnchorElement(anchor);
    const portalTarget = open ? resolvePortalContainer(anchorEl) : null;
    const restoreFocus = useCallback(() => {
        if (!restoreFocusOnDismiss)
            return;
        const target = resolveAnchorElement(anchor);
        if (target !== null && target.isConnected) {
            target.focus();
        }
    }, [anchor, restoreFocusOnDismiss]);
    const dismissWithFocus = useCallback(() => {
        onDismissRef.current();
        restoreFocus();
    }, [restoreFocus]);
    const updatePosition = useCallback(() => {
        const el = resolveAnchorElement(anchor);
        if (el === null)
            return;
        const vw = window.innerWidth || 1024;
        const vh = window.innerHeight || 768;
        const rect = el.getBoundingClientRect();
        const panel = panelRef.current;
        const panelRect = panel?.getBoundingClientRect();
        const measuredW = panelRect !== undefined && panelRect.width > 0
            ? panelRect.width
            : (panel !== null && panel.offsetWidth > 0 ? panel.offsetWidth : Math.min(estimatedWidth, Math.max(0, vw - margin * 2)));
        const measuredH = panelRect !== undefined && panelRect.height > 0
            ? panelRect.height
            : (panel !== null && panel.offsetHeight > 0 ? panel.offsetHeight : estimatedHeight);
        const placed = computeFloatingPosition({
            anchor: rect,
            panel: { width: measuredW, height: measuredH },
            viewport: { width: vw, height: vh },
            preferredSide,
            align,
            gap,
            margin,
            constrainHeight,
            ...(maxHeightCap !== undefined ? { maxHeightCap } : {}),
        });
        const container = resolvePortalContainer(el);
        const offset = getFixedContainingBlockOffset(container);
        const left = placed.left - offset.left;
        const top = placed.top - offset.top;
        setCoords(prev => (Math.abs(prev.left - left) < 0.5
            && Math.abs(prev.top - top) < 0.5
            && prev.side === placed.side
            && prev.maxHeight === placed.maxHeight
            ? prev
            : { left, top, side: placed.side, maxHeight: placed.maxHeight }));
    }, [anchor, panelRef, preferredSide, align, gap, margin, estimatedWidth, estimatedHeight, constrainHeight, maxHeightCap]);
    useLayoutEffect(() => {
        if (!open)
            return;
        updatePosition();
        let rafId = null;
        const scheduleReflow = () => {
            if (typeof window.requestAnimationFrame !== 'function') {
                updatePosition();
                return;
            }
            if (rafId !== null)
                return;
            rafId = window.requestAnimationFrame(() => {
                rafId = null;
                updatePosition();
            });
        };
        const handleScroll = (event) => {
            const target = event.target;
            if (target instanceof Node && panelRef.current?.contains(target))
                return;
            if (onOutsideScroll === 'close') {
                onDismissRef.current();
                return;
            }
            scheduleReflow();
        };
        const handleResize = () => {
            if (onResize === 'close') {
                onDismissRef.current();
                return;
            }
            scheduleReflow();
        };
        window.addEventListener('resize', handleResize);
        window.addEventListener('scroll', handleScroll, { capture: true, passive: true });
        let observer;
        if (onResize !== 'close' && typeof ResizeObserver !== 'undefined' && panelRef.current !== null) {
            observer = new ResizeObserver(scheduleReflow);
            observer.observe(panelRef.current);
        }
        return () => {
            if (rafId !== null && typeof window.cancelAnimationFrame === 'function') {
                window.cancelAnimationFrame(rafId);
            }
            window.removeEventListener('resize', handleResize);
            window.removeEventListener('scroll', handleScroll, { capture: true });
            observer?.disconnect();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, onOutsideScroll, onResize, updatePosition, panelRef, ...layoutDeps]);
    useEffect(() => {
        if (!open)
            return;
        const unregisterEscape = registerOverlayEscape({
            panelRef,
            onEscape: () => {
                onDismissRef.current();
                restoreFocus();
            },
        });
        if (!dismissOnOutsidePointer)
            return unregisterEscape;
        const handlePointerDown = (event) => {
            const target = event.target;
            if (!(target instanceof Node))
                return;
            const el = resolveAnchorElement(anchor);
            if (el?.contains(target) || panelRef.current?.contains(target))
                return;
            onDismissRef.current();
        };
        document.addEventListener('pointerdown', handlePointerDown);
        return () => {
            unregisterEscape();
            document.removeEventListener('pointerdown', handlePointerDown);
        };
    }, [open, anchor, panelRef, dismissOnOutsidePointer, restoreFocus]);
    return {
        left: coords.left,
        top: coords.top,
        side: coords.side,
        maxHeight: coords.maxHeight,
        portalTarget,
        dismissWithFocus,
    };
}
//# sourceMappingURL=use-floating-overlay.js.map