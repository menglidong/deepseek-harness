/**
 * Stats computation of the token-usage plugin: read the day files and fold
 * the records into totals, per-day rows, per-model rows, and a bounded recent
 * window — keeping one row per (day, model, rate identity) so every record
 * is billed at the rate its own timestamp resolved through (see
 * pricing.resolveRate). Frozen (pre-today) day files are served from the
 * on-disk rollup (see rollup.ts); only today's file is read on every call.
 * Pure aggregation lives apart from the file walk so the web route and tests
 * share one implementation.
 *
 * @module token-usage/stats
 */
import type { PricingContext } from './pricing.ts';
import { type LoggerLike } from './log.ts';
import type { UsageRecord } from './usage-record.ts';
import type { SessionMeta } from './session-meta.ts';
import type { ChildGroup, ChildTiming, ContextHealthRollupSummary, CostedSummary, CostState, DisplayCurrency, GlobalContextHealthOverview, StatsScope, PricingTable, RateKey, RequestPoint, ParentSessionRef, SessionAuxSummary, SessionUsageRow, SideConversationIdentity, SubagentRoster, TokenSummary, UsageHeatmapDay, UsageRateRow, UsageTotals } from './wire.ts';
/** Bounded recent window length: only the newest records cross the wire. */
export declare const RECENT_LIMIT = 20;
/**
 * Resolves the rate identity one record was billed at. The route builds this
 * from the pricing table (pricing.resolveRate over the record's model, time,
 * and input-side tokens); the neutral default leaves every record unpriced.
 */
export type RateResolver = (record: UsageRecord) => RateKey;
/** Zeroed totals; requests counts rows, the token buckets sum reported usage. */
export declare function emptyTotals(): UsageTotals;
/** Smallest generation span (latency − first token) a request must show to
 * count as a streaming sample for the performance accumulators: a shorter
 * span means the response landed in one shot (non-streaming), and its
 * "speed" — thousands of tokens over a few ms — is pure noise. The request
 * pool's settled-speed gate shares the gate (request-details.ts), so one
 * threshold cannot drift between the model table and the request rows. */
export declare const PERF_STREAM_MIN_GEN_MS = 500;
/**
 * Fold records into the token summary shape, one rate row per (day, model,
 * rate identity) the resolver assigns. Every model-scoped dimension keys on
 * the record's effective model name ({@link effectiveModelOf}: the
 * provider-reported response model when present, the routed name otherwise),
 * so pricing resolution and canonical folding see the name the provider
 * itself reported. The recent window keeps the last {@link RECENT_LIMIT}
 * records in input order (day files are chronological) and then sorts them
 * by time descending.
 * @param records - parsed records in day-file order.
 * @param resolve - the rate resolver; defaults to leaving every record unpriced.
 * @returns totals, day rows, model rows, rate rows, and the recent window.
 */
export declare function summarizeRecords(records: readonly UsageRecord[], resolve?: RateResolver): TokenSummary;
/**
 * Keep only the records owned by one of the listed sessions. The rollup
 * carries no session dimension (its rows are (day, model, rate) cells), so a
 * session-scoped read cannot reuse it and must fold the filtered raw records
 * instead — cheap in practice (the JSONL day files are a few hundred KB) and
 * only triggered by per-session fetches (view switches), never the settings
 * page's whole-log read.
 * @param records - parsed records in day-file order.
 * @param sessionIds - the sessions whose requests stay; [] yields no records.
 * @returns the records owned by those sessions, in the original order.
 */
export declare function filterRecordsBySessions(records: readonly UsageRecord[], sessionIds: readonly string[]): UsageRecord[];
/**
 * Fold first-token latency and decode throughput over a set of records into
 * the same buckets the framework's `sessionStats` projection uses. Unlike
 * the projection this sees only requests the plugin recorded — no
 * pre-install history — which is what a per-child breakdown can honestly
 * report for sessions the runtime mirror no longer retains.
 *
 * A record contributes only when it carries a first-token figure, a positive
 * output token count and a positive decode window; a whole-body (non-streaming)
 * response with no first token must not fabricate an enormous tok/s. The
 * exact `attemptTiming.firstTokenAt → settledAt` clock wins over the legacy
 * `latencyMs - firstTokenLatencyMs` estimate when both exist.
 * @param records - the scoped records (already filtered to one child group).
 * @returns the summed buckets, or undefined when no record qualified.
 */
export declare function aggregateRequestTiming(records: readonly UsageRecord[]): ChildTiming | undefined;
/** Inclusive day-range bounds derived from optional day keys; the window
 * covers `[from 00:00, to 23:59:59.999]` local time on the boundary days. */
export interface DayRangeFilter {
    /** Inclusive lower bound, epoch ms; undefined when unconstrained. */
    start?: number;
    /** Inclusive upper bound (with the day's millisecond span folded in), epoch ms. */
    end?: number;
    /** Selected model id (or a priced alias of it); undefined matches any model. */
    model?: string;
    /** Alias → modelId map; when present, `model` matches the whole priced family. */
    canonical?: ReadonlyMap<string, string>;
    /** Selected provider route key (or {@link MISSING_PROVIDER_KEY}); undefined matches any provider. */
    provider?: string;
}
/**
 * Whether a record or cell provider route key matches the selected provider
 * filter. Empty / undefined selects all providers; {@link MISSING_PROVIDER_KEY}
 * selects records lacking a provider route key.
 */
export declare function matchesProvider(recordProvider: string | undefined, selected: string | undefined): boolean;
/**
 * Derive the half-open day-range bounds from optional `YYYY-MM-DD` keys. A
 * missing key leaves that side unbounded; the upper bound inherits the day's
 * full millisecond span (the day-key convention used everywhere else).
 * @param from - first day key (`YYYY-MM-DD`), inclusive; '' ignores both ends.
 * @param to - last day key (`YYYY-MM-DD`), inclusive.
 * @param model - selected model id (or alias); undefined matches any model.
 * @param canonical - alias → modelId map so a priced family matches as one.
 * @param provider - selected provider route key (or {@link MISSING_PROVIDER_KEY}); undefined matches any provider.
 * @returns the bounds (every field may be undefined).
 */
export declare function dayRangeFilter(from?: string, to?: string, model?: string, canonical?: ReadonlyMap<string, string>, provider?: string): DayRangeFilter;
/**
 * Combine a day-range filter with a session-id filter. The session ids are
 * applied first (cheap, preroll), the day-range second (per-record); the
 * model id and provider key, if any, are per-record too. Returns the records passing all.
 * @param records - parsed records in chronological order.
 * @param sessions - the session ids whose records stay; undefined skips that
 * dimension.
 * @param range - the day-range + model + provider filter; undefined skips every dimension.
 */
export declare function filterRecordsByRange(records: readonly UsageRecord[], sessions: readonly string[] | undefined, range?: DayRangeFilter): UsageRecord[];
/**
 * The per-request token series of a record set, in time order — one point
 * per request, so a 55-request session plots 55 points. Failed requests are
 * excluded: they carry no token figure, and a zero-token point per failure
 * would only sawtooth the curve. The conversation view tab draws this at
 * request granularity; the settings page's hourly aggregation is unchanged
 * (this field is session-scope only).
 * @param records - the scoped records (day-file order is chronological).
 * @param from - optional inclusive day key; the series keeps those requests.
 * @param to - optional inclusive day key.
 * @param model - optional selected model id (or a priced alias of it).
 * @param canonical - alias → modelId map so a priced family matches as one.
 * @returns one point per kept request, in the original time order.
 */
/** Session request series split between all non-web calls and main-conversation
 * calls only (with nearby auxiliary bypass calls folded onto `auxDetails`). */
export interface SplitRequestSeries {
    all: RequestPoint[];
    main: RequestPoint[];
    auxSummary?: SessionAuxSummary;
}
/**
 * Compute both the complete non-web request series (`all`, carrying `isAux`
 * markers on bypass calls) and the main-conversation-only series (`main`,
 * excluding `kind === 'aux'` bars while folding each bypass call onto the
 * temporally nearest main point's `auxDetails`).
 */
export declare function requestSeriesSplitOf(records: readonly UsageRecord[], from?: string, to?: string, model?: string, canonical?: ReadonlyMap<string, string>, pricing?: PricingContext, excludedCostProviders?: ReadonlySet<string>, providerCostMultipliers?: ReadonlyMap<string, number>): SplitRequestSeries;
export declare function requestSeriesOf(records: readonly UsageRecord[], from?: string, to?: string, model?: string, canonical?: ReadonlyMap<string, string>, pricing?: PricingContext, excludedCostProviders?: ReadonlySet<string>, providerCostMultipliers?: ReadonlyMap<string, number>): RequestPoint[];
/**
 * Merge two summaries into one: totals and model rows add up, day rows fold
 * by day key (a same-day record set landing in a later file must join the
 * earlier bucket, never replace it), rate rows fold by their (day, model,
 * rate) key, and the recent window keeps the newest {@link RECENT_LIMIT}
 * records across both sides. Order-independent and associative: merging
 * partial summaries equals summarizing the concatenated records.
 * @param left - one partial summary.
 * @param right - the other partial summary.
 * @returns the folded summary.
 */
export declare function mergeSummaries(left: TokenSummary, right: TokenSummary): TokenSummary;
/**
 * Re-aggregate a summary under an optional inclusive day range and model
 * filter, drawing every dimension from the rate rows so no file is reread.
 * The recent window filters on its record timestamps
 * ([from 00:00, to 23:59:59.999] local). No filters returns the input as-is.
 * With a canonical map, `model` matches the priced family (the modelId and
 * every identified name of the same feed row); unpriced full names ignore case.
 * byModel rows stay keyed by the effective name (response model when the
 * adapter reported one, the routed name otherwise) — {@link attachCosts}
 * folds them.
 * @param summary - the unfiltered summary.
 * @param from - first day key (`YYYY-MM-DD`), inclusive.
 * @param to - last day key (`YYYY-MM-DD`), inclusive.
 * @param model - selected model id (or a priced alias of it).
 * @param canonical - alias → modelId map so a priced family matches as one.
 * @returns the filtered summary.
 */
export declare function filterSummary(summary: TokenSummary & {
    dataDir: string;
}, from?: string, to?: string, model?: string, canonical?: ReadonlyMap<string, string>, provider?: string): TokenSummary & {
    dataDir: string;
};
/** Available cached session cells retain usage even if raw history is lost.
 * Hourly/request timestamps cannot be recovered from these cells. */
export declare function summaryForSessions(summary: TokenSummary, sessionIds: readonly string[]): TokenSummary;
/**
 * Attach the cost layer to a token-only summary: each rate row is priced at
 * the prices its rate identity resolves to under the current table, folded
 * into per-model costs, the total, the unpriced model list, and the table
 * itself. Purely additive — totals, day rows, and the recent window are
 * returned untouched, so the token aggregation (and the rollup format)
 * never carries currency. Stored identities must match the current context.
 *
 * With a canonical map, byModel rows and the aux per-kind detail lines that
 * hit the same feed model (the modelId or any of its aliases) fold onto that
 * modelId; unpriced names group by their complete case-insensitive name,
 * retaining display spelling. rateRows / byHour / bySession keep the
 * effective name (response model when the adapter reported one, the routed
 * name otherwise) so a later pricing update can regroup without rebuild.
 * @param summary - the aggregated summary (build or filtered).
 * @param pricing - the active pricing table.
 * @param canonical - alias → modelId map; empty / omitted leaves raw names.
 * @returns the same summary plus the cost fields.
 */
export declare function attachCosts(summary: TokenSummary & {
    dataDir: string;
    costState?: CostState;
}, pricing: PricingTable, canonical?: ReadonlyMap<string, string>, context?: PricingContext, excludedCostProviders?: ReadonlySet<string>, providerCostMultipliers?: ReadonlyMap<string, number>): CostedSummary;
/** How many session rows the route sends, counted after the fold — the
 * truncation that makes folding a server-side concern in the first place. */
export declare const SESSION_ROW_LIMIT = 1000;
/** One entry of the session-metadata index the fold reads identities from:
 * the store's own row type, so the two can never drift apart. */
export type SessionMetaEntry = SessionMeta;
/**
 * Build the child → parent lineage index from the session-metadata index.
 * Strictly admits only sessions tagged `origin === 'subagent'` or
 * `origin === 'side'`; ordinary forks (including historical forks retaining
 * `parentSession`) never collapse into a parent. Shared by the session-table
 * fold and the scope-rule expansion so both see exactly the same ancestry (a
 * parent the index never saw is a root). An external subagent never joins
 * either: its row carries the listing parent but no `origin`.
 */
export interface BuildHeatmapDaysOptions {
    rateRows: readonly UsageRateRow[];
    from: string;
    to: string;
    costState: CostState;
    pricing: PricingTable;
    canonical?: ReadonlyMap<string, string>;
    context?: PricingContext;
    model?: string;
    provider?: string;
    excludedCostProviders?: ReadonlySet<string>;
    providerCostMultipliers?: ReadonlyMap<string, number>;
}
/**
 * Aggregate per-day token, request, and billed-cost totals over a multi-week
 * window directly from `rateRows`, honoring the same model/provider filters,
 * cost exclusions, and custom multipliers as {@link attachCosts}.
 *
 * Returns only active days (`tokens > 0 || requests > 0`) sorted ascending by
 * day key so the wire payload stays compact.
 */
export declare function buildHeatmapDays(options: BuildHeatmapDaysOptions): UsageHeatmapDay[];
/**
 * Aggregate token totals and billed cost over one inclusive day range directly
 * from `rateRows`, honoring the exact same model/provider filters, cost
 * exclusions, and custom multipliers as {@link attachCosts}.
 * Used for equal-length previous-period KPI comparisons without duplicating
 * full session/hourly/auxiliary folding.
 */
export declare function buildPeriodTotals(options: BuildHeatmapDaysOptions): {
    total: UsageTotals;
    cost?: number;
};
export declare function buildLineageIndex(meta: ReadonlyMap<string, SessionMetaEntry>): Map<string, string>;
/**
 * The topmost ancestor of `id` along the lineage index — `id` itself for a
 * root. A `seen` guard stops a cyclic or self-referential lineage at the
 * first repeated node instead of looping. Only the strict subagent lineage
 * counts, so an ordinary fork is its own root.
 */
export declare function lineageRootOf(parentOf: ReadonlyMap<string, string>, id: string): string;
/**
 * The subagent-table identity block of one session: every direct child the
 * metadata index knows (local subagents AND external ones, in index order)
 * plus the team-mode selection of the lineage root. The browser's session
 * mirror carries neither — it skips external children entirely and never
 * carries a child's semantic name — so the server states them here, once
 * per `fields=session` read, from the catalog facts the sync folded.
 *
 * A row joins the roster when it names `id` as its parent and is either a
 * tagged subagent or an external entry; a historical ordinary fork that
 * merely retains `parentSession` does not. The root's team mode is omitted
 * when its log never recorded one (sessions older than the team package).
 */
export declare function buildSubagentRoster(meta: ReadonlyMap<string, SessionMetaEntry>, id: string): SubagentRoster;
/**
 * Direct side-conversation children of `id` from the metadata index, in index
 * order. Authoritative even when a side conversation has been archived and is
 * no longer present in the client's live session mirror.
 */
export declare function buildSideConversationRoster(meta: ReadonlyMap<string, SessionMetaEntry>, id: string): SideConversationIdentity[];
/**
 * Resolve the immediate parent session reference when `id` is a subagent or
 * side conversation, so the usage view can navigate back even if `id` is
 * archived and absent from the client session mirror.
 */
export declare function resolveParentSessionRef(meta: ReadonlyMap<string, SessionMetaEntry>, id: string): ParentSessionRef | undefined;
/**
 * Expand a `root` + `scope` read into the concrete session id set and the
 * direct-child groups the subagent table reads, entirely server-side. Nothing
 * derived here goes back on the request URL, so the request stays O(1) even
 * for a subtree of hundreds of sessions.
 *
 * `self` keeps the root alone; `subtree` folds the root and every subagent
 * descendant. `includeChildren` controls whether child groups are derived —
 * only `fields=session` (the usage tab) needs them. A root absent from the
 * metadata, or a metadata file with no lineage at all, degrades to the root
 * alone rather than erroring: the range is still meaningful, just narrower.
 */
export declare function resolveSessionScope(meta: ReadonlyMap<string, SessionMetaEntry>, root: string, scope: StatsScope, includeChildren: boolean): {
    sessionIds: string[];
    childGroups: ChildGroup[];
};
export declare function buildSessionRows(summary: CostedSummary, meta: ReadonlyMap<string, SessionMetaEntry>, limit: number, rollupContextHealth?: Readonly<Record<string, ContextHealthRollupSummary>>, canonical?: ReadonlyMap<string, string>, includeContextHealth?: boolean): SessionUsageRow[];
/** Default maximum number of abnormal sessions returned in the global overview triage list. */
export declare const GLOBAL_ABNORMAL_SESSION_LIMIT = 500;
/**
 * Aggregate persisted per-session context health summaries across all root
 * sessions in the active filter window (prior to top-N session list truncation).
 *
 * Strictly separates monetary waste by currency (`CNY` / `USD`), preserves
 * unpriced abnormal sessions in `unpricedAbnormalCount` and `abnormalSessions`,
 * and treats sessions without a persisted summary as `unscanned`.
 */
export declare function buildGlobalContextHealthOverview(allSessionRows: readonly SessionUsageRow[], options: {
    displayCurrency: DisplayCurrency;
    usdExchangeRate: number;
    abnormalLimit?: number;
    canonical?: ReadonlyMap<string, string>;
    contextHealthSynced?: boolean;
    /** Epoch ms of the most recent historical context-health scan (`state.json`).
     * Used to distinguish pre-scan unreadable logs (`lastTime <= syncedAt`) from
     * newer sessions recorded after a scan or while Beta was disabled (`lastTime > syncedAt`). */
    contextHealthSyncedAt?: number;
    /** Optional inclusive local `YYYY-MM-DD` start bound for per-day tool attribution filtering. */
    from?: string;
    /** Optional inclusive local `YYYY-MM-DD` end bound for per-day tool attribution filtering. */
    to?: string;
}): GlobalContextHealthOverview;
/**
 * Read every day file into records, in day-file order. An absent data
 * directory (nothing written yet) yields an empty list. Uncached — the
 * session-scoped route uses `readCachedRecords` so repeated chip /
 * usage-tab polls do not re-parse frozen files.
 * @param dir - the plugin's data directory.
 * @returns parsed records, or [] when the directory does not exist.
 */ export declare function readAllRecords(dir: string, logger?: LoggerLike): Promise<UsageRecord[]>;
/**
 * Build the full stats payload for one data directory: the rollup over every
 * frozen day file (advanced lazily and rewritten atomically when unabsorbed
 * frozen files appear) merged with a fresh read of today's file. Day files
 * named at or after today but already absorbed by a later rollup `upto` are
 * skipped, so a clock stepping back cannot count an absorbed file twice.
 * A failed rollup write logs and does not block the response — the next read
 * retries the absorption. The resolver prices each record as it is absorbed,
 * so the rollup carries rate identities (never prices). Changed pricing
 * fingerprints rebuild those identities from the original records.
 * @param dir - the plugin's data directory.
 * @param now - clock source for the frozen/today boundary (test seam).
 * @param resolve - the rate resolver (see {@link RateResolver}).
 * @returns the summary served to the web settings page.
 */
interface PricingBuildOptions {
    fingerprint: string;
    /** Checked immediately before publishing derived state. */
    isCurrent: () => Promise<boolean>;
}
/** History sync invalidations share the rollup lock queue, including temp files. */
export declare function invalidateSummary(dir: string): Promise<void>;
export declare function buildSummary(dir: string, now?: () => Date, resolve?: RateResolver, logger?: LoggerLike, pricing?: PricingBuildOptions): Promise<TokenSummary & {
    dataDir: string;
    costState?: CostState;
    contextHealthBySession?: Record<string, ContextHealthRollupSummary>;
}>;
export {};
//# sourceMappingURL=stats.d.ts.map