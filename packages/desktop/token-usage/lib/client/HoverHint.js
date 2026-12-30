import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Shared compact hover/focus hint card (body-portaled, theme-aware).
 *
 * Replaces the host `Tooltip` bubble for the plugin's request-pool, stat-card,
 * provider-row, stale-tool, association-badge, and quota-trigger explanations
 * so every hover hint shares one rounded card language with the richer
 * `FailureHint` / `PeakCostPill` / methodology cards. The trigger element is
 * cloned rather than wrapped, keeping existing row/cell layouts untouched; it
 * receives keyboard focus, hover/focus handlers, and `aria-describedby` while
 * open. Multi-line labels preserve their newlines and indentation.
 *
 * @module token-usage/client/HoverHint
 */
import { cloneElement, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useFloatingOverlay } from "./use-floating-overlay.js";
import styles from './HoverHint.module.css';
const INTERACTIVE_CLOSE_DELAY_MS = 150;
function invokeHandler(handler, event) {
    if (typeof handler === 'function') {
        handler(event);
    }
}
/** True when the element received visible keyboard focus (`:focus-visible`).
 * Falls back to `true` in environments where the selector is unsupported. */
function isFocusVisible(el) {
    try {
        return el.matches(':focus-visible');
    }
    catch {
        return true;
    }
}
/**
 * Render one trigger element with a body-portaled hover/focus hint card.
 * Hover leave / blur closes immediately (read-only copy, no interactive
 * content inside the card); Escape, outside scroll, and resize close through
 * the shared floating-overlay lifecycle.
 */
export function HoverHint({ label = '', content, children, side = 'top', align = 'center', tone = 'neutral', maxWidth, minWidth, matchAnchorWidth = false, nowrap = false, interactive = false, onlyWhenTruncated = false, disabled = false, }) {
    const anchorRef = useRef(null);
    const bubbleRef = useRef(null);
    const hovered = useRef(false);
    const popoverHovered = useRef(false);
    const focused = useRef(false);
    const closeTimer = useRef(null);
    const id = useId();
    const [open, setOpen] = useState(false);
    const hasRichContent = content !== undefined && content !== null && content !== false;
    const hasBody = hasRichContent || label !== '';
    const visible = open && !disabled && hasBody;
    const cancelClose = useCallback(() => {
        if (closeTimer.current !== null) {
            clearTimeout(closeTimer.current);
            closeTimer.current = null;
        }
    }, []);
    const scheduleClose = useCallback(() => {
        cancelClose();
        closeTimer.current = setTimeout(() => {
            closeTimer.current = null;
            if (!hovered.current && !popoverHovered.current && !focused.current) {
                setOpen(false);
            }
        }, INTERACTIVE_CLOSE_DELAY_MS);
    }, [cancelClose]);
    useEffect(() => cancelClose, [cancelClose]);
    useEffect(() => {
        if (disabled || !hasBody) {
            cancelClose();
            hovered.current = false;
            popoverHovered.current = false;
            focused.current = false;
            setOpen(false);
        }
    }, [disabled, hasBody, cancelClose]);
    const dismiss = useCallback(() => {
        cancelClose();
        hovered.current = false;
        popoverHovered.current = false;
        focused.current = false;
        setOpen(false);
    }, [cancelClose]);
    const [anchorWidth, setAnchorWidth] = useState(0);
    useLayoutEffect(() => {
        if (!visible || !matchAnchorWidth)
            return;
        const el = anchorRef.current;
        if (el === null)
            return;
        const syncWidth = () => {
            const next = Math.round(el.getBoundingClientRect().width);
            if (next > 0) {
                setAnchorWidth(prev => (prev === next ? prev : next));
            }
        };
        syncWidth();
        if (typeof ResizeObserver === 'undefined')
            return;
        const observer = new ResizeObserver(syncWidth);
        observer.observe(el);
        return () => {
            observer.disconnect();
        };
    }, [visible, matchAnchorWidth]);
    const matchedWidth = matchAnchorWidth && anchorWidth > 0
        ? Math.min(maxWidth ?? 520, Math.max(minWidth ?? 160, anchorWidth))
        : undefined;
    const overlay = useFloatingOverlay({
        open: visible,
        anchor: anchorRef,
        panelRef: bubbleRef,
        preferredSide: side,
        align,
        gap: 8,
        margin: matchAnchorWidth ? 8 : 12,
        estimatedWidth: matchedWidth ?? Math.min(maxWidth ?? 300, 360),
        estimatedHeight: hasRichContent ? 220 : 44,
        constrainHeight: true,
        maxHeightCap: 380,
        onOutsideScroll: 'close',
        onResize: 'close',
        onDismiss: dismiss,
        layoutDeps: [label, hasRichContent, matchedWidth],
    });
    if (!isValidElement(children))
        return children;
    const child = children;
    const childProps = child.props;
    const existingTabIndex = typeof childProps['tabIndex'] === 'number' ? childProps['tabIndex'] : 0;
    const existingDescribedBy = typeof childProps['aria-describedby'] === 'string' && childProps['aria-describedby'] !== ''
        ? childProps['aria-describedby']
        : undefined;
    const describedBy = visible
        ? (existingDescribedBy !== undefined ? `${existingDescribedBy} ${id}` : id)
        : existingDescribedBy;
    const trigger = cloneElement(child, {
        ref: anchorRef,
        tabIndex: existingTabIndex,
        'aria-describedby': describedBy,
        onMouseEnter: (event) => {
            invokeHandler(childProps['onMouseEnter'], event);
            if (disabled || !hasBody)
                return;
            if (onlyWhenTruncated && event.currentTarget.scrollWidth <= event.currentTarget.clientWidth)
                return;
            cancelClose();
            hovered.current = true;
            setOpen(true);
        },
        onMouseLeave: (event) => {
            hovered.current = false;
            if (interactive) {
                scheduleClose();
            }
            else if (!focused.current) {
                setOpen(false);
            }
            invokeHandler(childProps['onMouseLeave'], event);
        },
        onFocus: (event) => {
            invokeHandler(childProps['onFocus'], event);
            if (disabled || !hasBody)
                return;
            // Avoid auto-opening tooltips on programmatic or modal-initial focus.
            if (!isFocusVisible(event.currentTarget))
                return;
            if (onlyWhenTruncated && event.currentTarget.scrollWidth <= event.currentTarget.clientWidth)
                return;
            cancelClose();
            focused.current = true;
            setOpen(true);
        },
        onBlur: (event) => {
            focused.current = false;
            if (interactive) {
                scheduleClose();
            }
            else if (!hovered.current) {
                setOpen(false);
            }
            invokeHandler(childProps['onBlur'], event);
        },
    });
    return (_jsxs(_Fragment, { children: [trigger, visible && overlay.portalTarget !== null
                ? createPortal(_jsx("div", { ref: bubbleRef, id: id, role: "tooltip", "data-side": overlay.side, "data-tone": tone, "data-rich": hasRichContent ? 'true' : undefined, "data-interactive": interactive ? 'true' : undefined, className: styles['popover'], onMouseEnter: interactive
                        ? () => {
                            cancelClose();
                            popoverHovered.current = true;
                        }
                        : undefined, onMouseLeave: interactive
                        ? () => {
                            popoverHovered.current = false;
                            scheduleClose();
                        }
                        : undefined, style: {
                        left: `${overlay.left}px`,
                        top: `${overlay.top}px`,
                        ...(overlay.maxHeight !== undefined ? { maxHeight: `${overlay.maxHeight}px` } : {}),
                        ...(matchedWidth !== undefined
                            ? { width: `${matchedWidth}px`, maxWidth: 'calc(100vw - 16px)' }
                            : nowrap
                                ? { maxWidth: 'calc(100vw - 24px)', whiteSpace: 'nowrap', overflowWrap: 'normal' }
                                : maxWidth !== undefined
                                    ? { maxWidth: `min(${maxWidth}px, calc(100vw - 24px))` }
                                    : {}),
                    }, children: hasRichContent ? content : label }), overlay.portalTarget)
                : null] }));
}
//# sourceMappingURL=HoverHint.js.map