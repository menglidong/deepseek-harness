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
import type { ReactNode } from 'react';
/** Accent tone of the hint card (dot + faint top-left wash). */
export type HoverHintTone = 'neutral' | 'amber' | 'error';
export interface HoverHintProps {
    /** Hint copy; newlines and leading indentation are rendered verbatim. */
    label?: string | undefined;
    /** Optional rich structured content; replaces `label` and suppresses the default bullet dot. */
    content?: ReactNode | undefined;
    /** Single trigger element cloned to own the hover/focus handlers. */
    children: ReactNode;
    /** Preferred side; flips automatically when the viewport lacks room. */
    side?: 'top' | 'bottom' | 'right' | undefined;
    /** Horizontal alignment relative to the trigger (default `'center'`). */
    align?: 'center' | 'start' | undefined;
    /** Accent tone (default `'neutral'`). */
    tone?: HoverHintTone | undefined;
    /** Optional cap (px) for wider copy such as paths; viewport-clamped. */
    maxWidth?: number | undefined;
    /** Optional floor (px) when `matchAnchorWidth` is enabled. */
    minWidth?: number | undefined;
    /** Match the popover's outer width to the trigger element (clamped by `minWidth`/`maxWidth`). */
    matchAnchorWidth?: boolean | undefined;
    /** Keep short single-line copy on one line; only the viewport caps width. */
    nowrap?: boolean | undefined;
    /** Allow hovering/clicking inside the popover with a short bridge delay across the gap. */
    interactive?: boolean | undefined;
    /** Only open when the trigger element is horizontally truncated (`scrollWidth > clientWidth`). */
    onlyWhenTruncated?: boolean | undefined;
    /** Suppress the card (e.g. while an adjacent dialog is open). */
    disabled?: boolean | undefined;
}
/**
 * Render one trigger element with a body-portaled hover/focus hint card.
 * Hover leave / blur closes immediately (read-only copy, no interactive
 * content inside the card); Escape, outside scroll, and resize close through
 * the shared floating-overlay lifecycle.
 */
export declare function HoverHint({ label, content, children, side, align, tone, maxWidth, minWidth, matchAnchorWidth, nowrap, interactive, onlyWhenTruncated, disabled, }: HoverHintProps): ReactNode;
//# sourceMappingURL=HoverHint.d.ts.map