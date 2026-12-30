/**
 * Pairing state machine of the web-tools dimension. One tracker observes one
 * session's own events and turns each settled `web_search` or `web_fetch`
 * tool call into one log row:
 *
 * - `tool/call` opens a draft (tool, call id, dispatch time, plus search
 *   queries for `web_search`);
 * - `web/deepseek-search-llm-request` marks one model round of an open
 *   `web_search` call and contributes the round's token figure when the host
 *   ever reports one (current hosts record only the request body, so it
 *   usually does not);
 * - `tool/result` closes the draft and yields the row.
 *
 * The live recorder and the history sync share this class, so both paths
 * produce identical rows and a backfill is reproducible. Inherited fork
 * prefixes never reach a tracker: the live path filters them out and the sync
 * path reads only the session's own event slice.
 *
 * @module token-usage/web-call
 */
import type { SessionEvent } from '@deepseek-ai/dsh-session';
import { type UsageRecord } from './usage-record.ts';
/** Event the DeepSeek official search provider appends before each model round. */
export declare const WEB_SEARCH_LLM_REQUEST_EVENT = "web/deepseek-search-llm-request";
/**
 * Per-session web-search recorder. Feed it every own session event in order;
 * it returns a row exactly when a recorded `web_search` call settles.
 */
export declare class WebCallTracker {
    private readonly sessionId;
    private readonly drafts;
    /**
     * @param sessionId - the owning session, stamped onto every emitted row.
     */
    constructor(sessionId: string);
    /**
     * Observe one session event.
     * @param event - the next own event of this session.
     * @returns the settled call's row, or null when the event is not a
     *   settlement of a recorded search.
     */
    observe(event: SessionEvent): UsageRecord | null;
    /** Drop every open draft (used when a session ends or a sync walk aborts). */
    clear(): void;
    private openCall;
    private noteModelRound;
    /**
     * Find the call a model round belongs to. A query match wins (the recorded
     * request carries the query verbatim); without a usable query, the newest
     * open draft is the only defensible guess.
     */
    private matchDraft;
    private closeCall;
}
//# sourceMappingURL=web-call.d.ts.map