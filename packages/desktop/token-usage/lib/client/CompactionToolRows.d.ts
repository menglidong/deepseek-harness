/**
 * Custom Chat tool rows for `compact_context` and `defer_compaction` registered
 * against the host's keyed `tool.call.toolview` slot.
 *
 * Surfaces the model's explicit consent or short deferral reason right on the
 * collapsed 24px row (matching DSH native ToolRow rhythm) so users can follow
 * the plugin <-> model collaboration directly in the live conversation flow.
 *
 * @module token-usage/client/CompactionToolRows
 */
import { type ReactNode } from 'react';
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots';
/** Minimal structural shape of the host's `tool.call.toolview` owner props. */
export interface CompactionToolViewProps extends PropsLocale<'token-usage'> {
    readonly callId: string;
    readonly toolName: string;
    readonly phase: 'preparing' | 'start' | 'result';
    readonly block: {
        readonly kind?: 'tool-result';
        readonly argsRaw?: string;
        readonly call?: {
            readonly name?: string;
            readonly argsRaw?: string;
        } | null;
        readonly isError?: boolean;
        readonly meta?: unknown;
        readonly content?: readonly {
            readonly type?: string;
            readonly text?: string;
        }[];
        readonly args?: {
            readonly value?: unknown;
        };
    };
    readonly useDisclosure?: () => {
        readonly expanded: boolean;
        readonly toggle: () => void;
    };
}
/** Custom Chat tool row for `compact_context` (model accepted/scheduled compaction). */
export declare function CompactContextToolRow({ phase, block, useDisclosure, t }: CompactionToolViewProps): ReactNode;
/** Custom Chat tool row for `defer_compaction` (model explicitly declined compaction with short reason). */
export declare function DeferCompactionToolRow({ phase, block, useDisclosure, t }: CompactionToolViewProps): ReactNode;
/** Chat node payload projected from `token-usage-context-advisory` user/message events. */
export interface ContextAdvisoryChatNodeData {
    readonly seq: number;
    readonly time: number;
    readonly content: readonly {
        readonly type?: string;
        readonly text?: string;
    }[];
    readonly source: unknown;
}
/** Props handed to the keyed `conversation.chat.node` renderer for `token-usage-context-advisory`. */
export interface ContextAdvisoryNodeViewProps extends PropsLocale<'token-usage'> {
    readonly node: {
        readonly data: ContextAdvisoryChatNodeData;
    };
}
/**
 * Custom localized Chat row for `token-usage-context-advisory` injections.
 * Replaces the generic `ContextInjectionRow` (which prints raw `source.kind`
 * and English summary text) with a native-rhythm 24px disclosure row whose
 * labels and metrics follow the active UI locale.
 */
export declare function ContextAdvisoryNodeView({ node, t }: ContextAdvisoryNodeViewProps): ReactNode;
//# sourceMappingURL=CompactionToolRows.d.ts.map