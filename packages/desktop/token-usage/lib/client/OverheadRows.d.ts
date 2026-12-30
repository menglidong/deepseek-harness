/**
 * The runtime-overhead card's row shape (browser half): one collapsed-by-
 * default row per auxiliary kind — the row carries the kind's aggregate
 * (calls · cost · tokens) and discloses its per-model lines on toggle — plus
 * one collapsed-by-default web-tools row that carries the total call count and
 * discloses its per-tool lines (`web_search`, `web_fetch`) on toggle. The
 * total line beneath the list covers the auxiliary kinds only: web tools
 * never join it, and any tokens a search reported are billed with the
 * ordinary request totals.
 *
 * @module token-usage/client/OverheadRows
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { AuxSummary, CostState, WebSearchSummary } from '../wire.ts';
import type { CurrencyView } from './format.ts';
/**
 * Render the overhead rows: one disclosure row per auxiliary kind, the
 * web-search row, then the auxiliary total line. A summary without auxiliary
 * requests — including an older host payload with no `aux` field at all —
 * renders the empty hint instead, unless the web-search layer has calls.
 * A web row renders one line: its call count.
 * @param props - the aux layer (possibly absent), the web-search layer
 *   (absent on legacy payloads), the cost state, the display currency view,
 *   and the locale translator.
 */
export declare function OverheadRows({ aux, web, costState, view, t }: {
    aux: AuxSummary | undefined;
    web?: WebSearchSummary | undefined;
    costState: CostState;
    view: CurrencyView;
    t: TranslateNS<'token-usage'>;
}): ReactNode;
//# sourceMappingURL=OverheadRows.d.ts.map