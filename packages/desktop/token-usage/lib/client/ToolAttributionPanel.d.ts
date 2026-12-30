/**
 * Minimal Tool / MCP context re-read token ranking panel with on-demand
 * deep-dive modal on row click.
 *
 * Shared by the Global Context Checkup overview and single-session
 * `ContextHealthCard`. The card itself renders only sanitized tool/source names
 * and cumulative context re-read tokens; clicking any row opens a compact
 * `<dialog>` showing single-call peak re-read, output/retention stats, size
 * distribution, and top contributing sessions or turns.
 *
 * @module token-usage/client/ToolAttributionPanel
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { DisplayCurrency, ToolAttributionItem, ToolAttributionSessionRef, ToolDefGroupKind } from '../wire.ts';
/** Grouping mode inside the ranking list. */
export type ToolAttributionGroupBy = 'tool' | 'source';
/** Source origin filter chip. */
export type ToolAttributionSourceFilter = 'all' | ToolDefGroupKind;
/** Props for {@link ToolAttributionPanel}. */
export interface ToolAttributionPanelProps {
    variant: 'global' | 'session';
    items: readonly ToolAttributionItem[];
    rereadTokens: number;
    currency?: DisplayCurrency | null | undefined;
    schemaTokensBySource?: Readonly<Record<string, number>> | undefined;
    sourceTopSessions?: Readonly<Record<string, readonly ToolAttributionSessionRef[]>> | undefined;
    /** Optional reset anchor (e.g. `sessionId`) to reset filter/expansion on session switch. */
    resetKey?: string | undefined;
    sessionListed?: ((id: string) => boolean) | undefined;
    onSessionOpen?: ((sessionId: string) => void) | undefined;
    onInspectCall?: ((callId: string, seq?: number) => void) | undefined;
    t: TranslateNS<'token-usage'>;
}
/**
 * Compact Tool / MCP context re-read token ranking list with on-demand modal analysis.
 */
export declare function ToolAttributionPanel(props: ToolAttributionPanelProps): ReactNode;
//# sourceMappingURL=ToolAttributionPanel.d.ts.map