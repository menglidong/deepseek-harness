/**
 * Conversation UI surfaces for opt-in request-image compression:
 * 1. `ImageCompressedNodeView`: compact inline notice rendered under the
 *    originating user bubble (right-aligned) or tool result row (left-aligned)
 *    via `conversation.chat.node` for each `token-usage/image-compressed` event.
 * 2. `ImageCompressionPill`: composer-dock summary pill beside `CostPill`
 *    (`conversation.composer.dock`, order 12) backed by the plugin-owned
 *    `image-compressions.jsonl` ledger published via `fields=chip` (zero extra
 *    HTTP polling), while merging any legacy session-log events for backward
 *    compatibility.
 *
 * @module token-usage/client/ImageCompressedViews
 */
import type { ReactNode } from 'react';
import type { PropsLocale, PropsRuntime, TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { SessionId } from '@deepseek-ai/dsh-client-connection/client';
import type { SessionImageCompressionSummaryItem } from '../wire.ts';
import type { ImageCompressionPreset } from './card-form.ts';
/** Session event type and chat-node kind for plugin request-image compression notices. */
export declare const IMAGE_COMPRESSED_EVENT_TYPE: "token-usage/image-compressed";
/** Parsed image-compression record carried on a `token-usage/image-compressed` event. */
export interface ImageCompressedRecord {
    readonly seq: number;
    readonly time: number;
    readonly attachmentId: string;
    readonly variantId: string;
    readonly source: 'user' | 'tool';
    readonly preset: ImageCompressionPreset;
    readonly originalWidth: number;
    readonly originalHeight: number;
    readonly originalBytes: number;
    readonly compressedWidth: number;
    readonly compressedHeight: number;
    readonly compressedBytes: number;
    readonly mediaType: string;
    readonly name?: string;
    readonly sendCount?: number;
    readonly cumulativeSavedBytes?: number;
}
/** Structural subset of `SessionEventSource` read from `ctx.sessions.binding(sessionId)?.events`. */
export interface SessionEventSourceLike {
    getSnapshot(): {
        readonly entries: readonly {
            readonly type?: string;
            readonly event?: {
                readonly type?: string;
                readonly seq?: number;
                readonly time?: number;
                readonly data?: unknown;
            };
        }[];
    };
    subscribe(listener: () => void): () => void;
}
/** Format raw bytes compactly as `71 KB` or `1.55 MB`. */
export declare function formatCompactBytes(bytes: number): string;
/** Compute integer percentage reduction clamped to `[0, 99]`. */
export declare function savedPercent(originalBytes: number, compressedBytes: number): number;
/** Narrow an untrusted session event payload into a typed {@link ImageCompressedRecord}. */
export declare function parseImageCompressedEvent(event: {
    readonly type?: unknown;
    readonly seq?: unknown;
    readonly time?: unknown;
    readonly data?: unknown;
} | undefined): ImageCompressedRecord | undefined;
/** Props bound by the host's `conversation.chat.node` slot for `ImageCompressedNodeView`. */
export interface ImageCompressedNodeViewProps {
    readonly node: {
        readonly data: ImageCompressedRecord;
    };
    readonly t: TranslateNS<'token-usage'>;
}
/**
 * Native-rhythm 24px left-aligned process row rendered inside the turn's
 * analysis/process group (matching `ContextInjectionRow` and `ToolRow`).
 */
export declare function ImageCompressedNodeView({ node, t }: ImageCompressedNodeViewProps): ReactNode;
/** Props bound for the composer-dock image compression summary pill. */
export type ImageCompressionPillProps = PropsRuntime<'conversation.composer.dock'> & PropsLocale<'token-usage'> & {
    /** Lookup the live event source for the active session. */
    readonly getSessionEvents?: (sessionId: SessionId) => SessionEventSourceLike | undefined;
};
/**
 * Publish the latest plugin-ledger image compression summary for a session
 * (piggybacking on `fields=chip` responses so the pill needs zero extra polling).
 */
export declare function publishSessionImageCompressions(sessionId: string, items: readonly SessionImageCompressionSummaryItem[]): void;
/** Clear the module-level session image compression cache (used by tests and resets). */
export declare function clearSessionImageCompressionsCache(): void;
/**
 * Composer-dock summary pill beside `CostPill`.
 * Renders nothing for sessions without plugin-compressed images; when active,
 * shows a compact native-family savings readout (collapsing to an icon-only
 * button inside narrow composer columns) and opens an upward detail popover.
 */
export declare function ImageCompressionPill(props: ImageCompressionPillProps): ReactNode;
//# sourceMappingURL=ImageCompressedViews.d.ts.map