/**
 * The conversation usage tab's request pool (最新请求 / 实时请求): the
 * active-first request panel (items[0], six fixed metrics in order: cache hit,
 * input, output, first token, latency, speed — with cost / cache read /
 * cache write demoted to the footer) plus the history table of up to 19
 * earlier rows (columns frozen in order: origin, state, time, model, cache
 * hit, input, output, cache read, cache write, first token, latency, speed,
 * cost). The cache-write column is omitted when every visible request lacks
 * a reported write bucket.
 *
 * Every figure comes from the server snapshot (`requestDetails`) — the
 * component never re-derives rates or speeds, never runs its own clock
 * (in-flight elapsed is server-anchored), and never fills an unknown with a
 * zero or a session mean. Live streaming estimates carry explicit
 * `outputEstimated` / `speedEstimated` flags and render with a `~` prefix and
 * distinct accent until completion replaces them with settled provider counts.
 * The 「缓存过低」 label is a low-hit heuristic the
 * server already gated through every exclusion; its tooltip says so.
 *
 * @module token-usage/client/RequestPool
 */
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { CurrencyView } from './format.ts';
import type { CompactionRoiRecord, SessionRequestDetails } from '../wire.ts';
export interface RequestPoolProps {
    details: SessionRequestDetails;
    /** The focused session: rows from it are 「本会话」, from side chats
     * 「侧边对话」, and from subagent descendants 「子会话」. */
    focusId: string;
    /** Session ids known to be side conversations (`origin === 'side'`). */
    sideSessionIds?: ReadonlySet<string>;
    view: CurrencyView;
    /** Epoch ms of the last successful refresh; set while the latest refresh
     * failed and the panel kept its previous snapshot (the stale notice). */
    staleAt?: number;
    /** Optional completed compaction ROI + working-set page-fault records. */
    compactionRois?: readonly CompactionRoiRecord[];
    /** Snapshot currency for ROI figures; null when unpriced. */
    compactionCurrency?: 'CNY' | 'USD' | null;
    /** True when the pool mounts from an empty first-paint placeholder so the
     * outer reveal fade runs once without stacking `.latestPanel`'s arrival motion. */
    revealFade?: boolean;
    t: TranslateNS<'token-usage'>;
}
/**
 * Both request-pool sections: the latest panel and the history table. The
 * panel renders even for an empty pool (the empty prompt) — a session with
 * zero completed requests but one waiting must still show the area, with
 * the waiting row in it.
 */
export declare const RequestPoolSections: import("react").NamedExoticComponent<RequestPoolProps>;
//# sourceMappingURL=RequestPool.d.ts.map