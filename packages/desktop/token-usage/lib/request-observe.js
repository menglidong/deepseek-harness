/**
 * Live request observation (node half): a passive, pass-through watcher on
 * the `llm/stream` waterfall that tracks one entry per real provider attempt
 * (per `sessionId` + turn/step + attempt ordinal) so the conversation usage
 * tab can show 请求池 rows WHILE a request waits, streams, fails, or is
 * cancelled — not only after its usage record lands.
 *
 * Registration is INDEPENDENT of the auxiliary-recording switch: the
 * listener is installed unconditionally whenever the llm service exists, so
 * `recordAux: false` cannot silently disable the pool. The listener is
 * strictly passive — every chunk is yielded unchanged, nothing is buffered,
 * awaited on disk, or pre-read; cancel, backpressure, and listener-chain
 * semantics are the caller's own (same shape as the auxiliary recorder).
 * Prompt text, reasoning, tool arguments, and credentials never leave this
 * module: only counts, timings, model ids, and failure codes cross to the
 * stats route.
 *
 * Lifecycle facts this module relies on (verified against the host source):
 * - Every provider attempt dispatches its own `llm/stream` waterfall call —
 *   dsh-llm-retry retries on the agent loop's `agent/request-error` seam,
 *   and the loop re-dispatches through `llm.stream()` within the SAME
 *   turn/step, so the Nth waterfall call of one (session, turn, step) is
 *   the Nth attempt.
 * - The streaming protocol carries `usage` exactly once, just before the
 *   terminal `finish` — there is NO provider-authoritative in-generation
 *   token count, so `liveCapability` stays `lifecycle`, while streaming
 *   attempts maintain a passive 3s rolling-window estimate (`LiveStreamMeter`)
 *   and switch seamlessly to the settled usage/speed on completion.
 * - A mid-stream abort settles as `assistant/message` (interrupted, partial
 *   usage) or `assistant/attempt` (nothing delivered, which this plugin does
 *   not record); a retried failure settles as `assistant/attempt` then
 *   `llm/retry` / `llm/retry-started`. Every settlement the plugin records a
 *   row for is LINKED here by its durable id: `assistant/message` names the
 *   turn/step's completing attempt, `llm/retry` (appended before the
 *   backoff, so the cell's latest dispatch is the attempt that just failed)
 *   and a turn-ending error map to `failure:<session>:<seq>`, and a
 *   `compaction/summary` maps to its summarize call via the compaction lock
 *   window (`compaction/start` holds the per-session lock through `end`, so
 *   the window's compaction attempt is the summarized one). `turn/end`
 *   resolves whatever the stream never did.
 * - Compaction summarize calls carry `purpose: 'compaction'` and the owning
 *   session id but no step. Host-attributed auxiliary calls (session-title,
 *   auto-review, timeline-report, or future purpose-marked bypass calls
 *   carrying `sessionId`) enter the pool as `aux`; unowned bypass calls
 *   stay out because the stats route cannot safely attribute them.
 *
 * @module token-usage/request-observe
 */
import { isBilledFinishedAttempt, isTokenDelta } from "./usage-record.js";
import { LiveStreamMeter, ModelTokenCalibrator } from "./live-stream-meter.js";
import { classifyAuxRequest } from "./aux-request.js";
import { isOwnSessionEvent } from "./sync.js";
/** How long a SETTLED live attempt lingers before cleanup (the merge needs
 * it only until the persisted row exists; a generous TTL also keeps a just
 * -settled row visible on slow-disk flushes). Unsettled rows are never
 * TTL'd — they are the pool's live rows. */
const SETTLED_TTL_MS = 10 * 60_000;
/** Per-session bound on retained SETTLED attempts (2× the pool limit): the
 * oldest settled rows drop first. Unsettled rows never count toward the
 * bound. */
const SETTLED_KEEP_PER_SESSION = 40;
/**
 * Passive live-request observer. One instance per plugin apply; the stats
 * route reads `snapshot()` per request, and dispose clears everything.
 */
export class RequestObserver {
    epoch;
    attempts = new Map();
    /** The loop's open step per session (`step/start` … `assistant/message` /
     * `step/end`). Attempt ordinals read it at dispatch time. */
    activeSteps = new Map();
    /** Next attempt ordinal per (session, turn, step) — and per session for
     * out-of-step callers (compaction). */
    counters = new Map();
    /** The compaction currently holding a session's lock (`compaction/start`
     * … `compaction/end`): the lock window a summarize waterfall call
     * dispatches inside, keyed by its `compactionId`. */
    openCompactions = new Map();
    /** 每个会话尚未回结果的工具调用（`tool/call` 已发生、`tool/result` 未到）。
     * 非空即「正在等工具结果」。 */
    pendingToolCalls = new Map();
    /** 每个会话最近一轮 turn 的收尾：`true` = 本轮正常结束（`completed`）。
     * 新一轮 `turn/start` 会清掉它——上一轮的完成不代表现在。 */
    endedTurns = new Set();
    /** 每个会话当前的重试窗口（`llm/retry` 已记录、退避等待中）。退避结束
     * （`llm/retry-started`）或回合结束时清掉。 */
    retryWindows = new Map();
    /** 流式生成中的实时计量器（按 attemptId 索引，流结束即删）。 */
    meters = new Map();
    /** 按 `(provider, model)` 维护的在线输出 token 校准倍率（EMA）。 */
    calibrator = new ModelTokenCalibrator();
    disposed = false;
    disposers = [];
    constructor(epoch) {
        this.epoch = epoch;
    }
    /**
     * Register the waterfall watcher. Returns the detach function (the caller
     * wraps it in its effect); the listener is inert after {@link dispose}.
     * Until this is wired the snapshot stays empty (capability
     * `settled-only`).
     */
    attachLlm(llmCtx) {
        const dispose = llmCtx.on('llm/stream', (options, next) => {
            if (this.disposed)
                return next();
            return this.observe(options, next);
        });
        this.disposers.push(dispose);
        return dispose;
    }
    /** Track the loop's step boundaries and resolve settlements the stream
     * itself could not (message ids, turn-end failure codes). */
    attachSessions(ctx) {
        const off = ctx.on('session/event', (session, event) => {
            if (this.disposed || !isOwnSessionEvent(session, event))
                return;
            this.observeEvent(session.id, event);
        });
        this.disposers.push(off);
    }
    /** Clear every tracked attempt and detach nothing (listeners self-inert). */
    dispose() {
        this.disposed = true;
        this.attempts.clear();
        this.activeSteps.clear();
        this.counters.clear();
        this.openCompactions.clear();
        this.pendingToolCalls.clear();
        this.endedTurns.clear();
        this.retryWindows.clear();
        this.meters.clear();
        this.calibrator.clear();
        for (const off of this.disposers)
            off();
        this.disposers = [];
    }
    /** The scope's live attempts plus its in-flight count. */
    snapshot(sessionIds, now = Date.now()) {
        const wanted = new Set(sessionIds);
        const attempts = [];
        const conversations = new Map();
        let activeCount = 0;
        for (const attempt of this.attempts.values()) {
            if (!wanted.has(attempt.sessionId))
                continue;
            if (attempt.state === 'waiting' || attempt.state === 'streaming')
                activeCount += 1;
            if (attempt.state === 'streaming') {
                const meter = this.meters.get(attempt.id);
                if (meter !== undefined) {
                    const factor = this.calibrator.factorOf(attempt.provider, attempt.requestedModel);
                    const liveMetrics = meter.snapshot(now, factor);
                    attempts.push({
                        ...attempt,
                        ...(liveMetrics.estimatedOutputTokens !== undefined ? { estimatedOutputTokens: liveMetrics.estimatedOutputTokens } : {}),
                        ...(liveMetrics.liveSpeed !== undefined ? { liveSpeed: liveMetrics.liveSpeed } : {}),
                    });
                    continue;
                }
            }
            attempts.push(attempt);
        }
        for (const sessionId of wanted) {
            const state = this.conversationStateOf(sessionId);
            if (state !== undefined)
                conversations.set(sessionId, state);
        }
        return { attempts, activeCount, conversations };
    }
    /** 一个会话的对话状态。重试窗口优先于等工具与本轮完成——它是当下正在
     * 发生的事，其余两者是回合的收尾结论。 */
    conversationStateOf(sessionId) {
        const retry = this.retryWindows.get(sessionId);
        if (retry !== undefined)
            return { state: 'retrying', retry };
        const pending = this.pendingToolCalls.get(sessionId);
        if (pending !== undefined && pending.size > 0)
            return { state: 'awaiting-tool' };
        if (this.endedTurns.has(sessionId))
            return { state: 'turn-complete' };
        return undefined;
    }
    /** Persist the exact linked attempt clock without changing the ledger's
     * step timings or billing timestamp. This survives cleanup/restarts. */
    decorateRecord(record) {
        for (const attempt of this.attempts.values()) {
            if (attempt.sessionId !== record.sessionId || attempt.durableRequestId !== record.requestId)
                continue;
            if (attempt.settledAt === undefined)
                return record;
            return {
                ...record,
                attemptTiming: {
                    startedAt: attempt.startedAt,
                    settledAt: attempt.settledAt,
                    ...(attempt.firstTokenAt !== undefined ? { firstTokenAt: attempt.firstTokenAt } : {}),
                },
                ...(record.provider === undefined ? { provider: attempt.provider } : {}),
            };
        }
        return record;
    }
    /** Link a successful, host-attributed auxiliary stream to the id used by
     * the JSONL recorder. Attributed auxiliary requests (session-title,
     * auto-review, timeline-report) are observed by both listeners and have no
     * session event to provide a durable id of their own. */
    linkAuxAttempt(input) {
        let found;
        let distance = Number.POSITIVE_INFINITY;
        for (const attempt of this.attempts.values()) {
            if (attempt.kind !== 'aux' || attempt.auxKind !== input.auxKind
                || attempt.sessionId !== input.sessionId || attempt.durableRequestId !== undefined
                || attempt.provider !== input.provider || attempt.requestedModel !== input.model)
                continue;
            const nextDistance = Math.abs(attempt.startedAt - input.startedAt);
            if (nextDistance > 2_000 || nextDistance >= distance)
                continue;
            found = attempt;
            distance = nextDistance;
        }
        if (found !== undefined)
            found.durableRequestId = input.requestId;
    }
    /** Housekeeping the route never sees: drop settled rows past the TTL or
     * beyond the per-session bound, so idle sessions shrink back to zero. */
    cleanup(now = Date.now()) {
        const settledPerSession = new Map();
        for (const attempt of this.attempts.values()) {
            if (attempt.state === 'waiting' || attempt.state === 'streaming')
                continue;
            const settledAt = attempt.settledAt ?? 0;
            if (now - settledAt > SETTLED_TTL_MS) {
                this.attempts.delete(attempt.id);
                this.meters.delete(attempt.id);
            }
        }
        for (const attempt of this.attempts.values()) {
            if (attempt.state === 'waiting' || attempt.state === 'streaming')
                continue;
            const bucket = settledPerSession.get(attempt.sessionId) ?? [];
            bucket.push(attempt);
            settledPerSession.set(attempt.sessionId, bucket);
        }
        for (const bucket of settledPerSession.values()) {
            if (bucket.length <= SETTLED_KEEP_PER_SESSION)
                continue;
            bucket.sort((left, right) => left.startedAt - right.startedAt);
            for (const attempt of bucket.slice(0, bucket.length - SETTLED_KEEP_PER_SESSION)) {
                this.attempts.delete(attempt.id);
                this.meters.delete(attempt.id);
            }
        }
    }
    observeEvent(sessionId, event) {
        if (event.type === 'step/start') {
            this.activeSteps.set(sessionId, { turn: event.data.turn, step: event.data.step });
            return;
        }
        if (event.type === 'turn/start') {
            // A new turn opens: the previous turn's completion says nothing about
            // the one now running — and neither does its retry window.
            this.endedTurns.delete(sessionId);
            this.retryWindows.delete(sessionId);
            return;
        }
        if (event.type === 'tool/call') {
            // The model asked for a tool: the conversation is now waiting for that
            // result, whatever the request row's own state says.
            const pending = this.pendingToolCalls.get(sessionId) ?? new Set();
            pending.add(event.data.callId);
            this.pendingToolCalls.set(sessionId, pending);
            this.endedTurns.delete(sessionId);
            return;
        }
        if (event.type === 'tool/result') {
            const pending = this.pendingToolCalls.get(sessionId);
            if (pending === undefined)
                return;
            pending.delete(event.data.message.toolCallId);
            if (pending.size === 0)
                this.pendingToolCalls.delete(sessionId);
            return;
        }
        if (event.type === 'assistant/attempt') {
            // DSH 0.4.0+ same-step compaction resend settles the truncated attempt
            // with a finish chunk + usage and no `llm/retry`. Link its durable row
            // (`attempt:<session>:<seq>`) so the subsequent resend gets its own slot
            // instead of overwriting this finished attempt in the request pool.
            if (isBilledFinishedAttempt(event)) {
                const linked = this.lastAttemptOf(sessionId, event.data.turn, event.data.step);
                if (linked !== undefined && linked.durableRequestId === undefined) {
                    linked.durableRequestId = `attempt:${sessionId}:${String(event.seq)}`;
                }
            }
            return;
        }
        if (event.type === 'assistant/message') {
            // The durable settlement of this turn/step's LAST attempt: link it so
            // the merge can fold the persisted row into the live one in place.
            const linked = this.lastAttemptOf(sessionId, event.data.turn, event.data.step);
            if (linked !== undefined && linked.durableRequestId === undefined) {
                linked.durableRequestId = event.data.message.id;
            }
            return;
        }
        if (event.type === 'llm/retry') {
            // One failed attempt that dsh-llm-retry scheduled another try for. The
            // event is appended BEFORE the backoff wait (and so before the next
            // dispatch): the (session, turn, step) cell's latest dispatch is the
            // attempt that just failed, and the recorded row will be
            // `failure:<session>:<seq>`. The state guard keeps a lost finish
            // observation from claiming the link — turn/end still resolves it.
            const linked = this.lastAttemptOf(sessionId, event.data.turn, event.data.step);
            // A provider can throw without emitting a finish chunk. The stream
            // wrapper marks that attempt interrupted, but this retry event is
            // authoritative evidence that it was a failed provider attempt.
            if (linked !== undefined && linked.kind !== 'aux' && (linked.state === 'failed' || linked.state === 'interrupted') && linked.durableRequestId === undefined) {
                linked.state = 'failed';
                linked.failureCode ??= event.data.failure.code;
                linked.durableRequestId = `failure:${sessionId}:${String(event.seq)}`;
            }
            // The conversation is now waiting out a backoff before the next try:
            // the panel says so instead of leaving a bare failed row behind. The
            // `always` policy has no retry ceiling — the count stands alone.
            this.retryWindows.set(sessionId, {
                count: event.data.retry,
                max: 'maxRetries' in event.data ? event.data.maxRetries : 0,
                delayMs: event.data.delayMs,
                code: event.data.failure.code,
            });
            this.endedTurns.delete(sessionId);
            return;
        }
        if (event.type === 'llm/retry-started') {
            // The backoff is over; the next attempt is about to dispatch. The
            // conversation is no longer waiting out a retry delay.
            this.retryWindows.delete(sessionId);
            return;
        }
        if (event.type === 'compaction/start') {
            // The summarize call(s) until `end` dispatch inside this lock window.
            this.openCompactions.set(sessionId, event.data.compactionId);
            return;
        }
        if (event.type === 'compaction/summary') {
            // The summarize call's durable row: `compaction:<session>:<seq>`. The
            // lock guarantees at most one compaction per session at a time, so the
            // window's attempt (matched by compactionId; the latest unlinked
            // compaction attempt as the fallback for a window missed before
            // install) is the one this event summarizes. A summary without usable
            // usage records no row — the unlinked live row stays, harmless.
            const linked = this.compactionAttemptOf(sessionId, event.data.compactionId);
            if (linked !== undefined) {
                linked.durableRequestId = `compaction:${sessionId}:${String(event.seq)}`;
            }
            return;
        }
        if (event.type === 'compaction/end') {
            this.openCompactions.delete(sessionId);
            return;
        }
        if (event.type === 'turn/end') {
            // Resolve whatever the stream never did (a lost waterfall observation,
            // a turn that died outside the generator's finally). The turn's end
            // reason is a durable fact: error → failed, abort → cancelled,
            // anything else → interrupted (unknown, never guessed as a success).
            const reason = event.data.reason;
            // The turn is over: a tool result that never came will never come, so
            // the pending calls are dropped, and no retry window outlives the turn.
            // Only a normally completed turn reads as 「本轮对话已完成」.
            this.pendingToolCalls.delete(sessionId);
            this.retryWindows.delete(sessionId);
            if (reason.kind === 'completed')
                this.endedTurns.add(sessionId);
            else
                this.endedTurns.delete(sessionId);
            const state = reason.kind === 'error' ? 'failed'
                : reason.kind === 'aborted' ? 'cancelled'
                    : 'interrupted';
            const code = reason.kind === 'error' ? reason.error.code : undefined;
            // An error turn records a `failure:<session>:<seq>` row — link the
            // attempts it settles so the merge folds them into it. The failed
            // attempt usually went failed on its own finish chunk moments before,
            // so already-failed unlinked rows claim the link too (exactly one per
            // turn: earlier failures were linked by their own llm/retry events).
            // Compaction rows keep their own stream's verdict: the turn's reason
            // is not theirs.
            const durable = reason.kind === 'error' ? `failure:${sessionId}:${String(event.seq)}` : undefined;
            let terminal;
            if (durable !== undefined) {
                for (const attempt of this.attempts.values()) {
                    if (attempt.sessionId !== sessionId || attempt.turn !== event.data.turn || attempt.kind === 'compaction' || attempt.kind === 'aux')
                        continue;
                    if (attempt.durableRequestId !== undefined || attempt.state === 'cancelled' || attempt.state === 'completed')
                        continue;
                    if (terminal === undefined || attempt.startedAt >= terminal.startedAt)
                        terminal = attempt;
                }
            }
            for (const attempt of this.attempts.values()) {
                if (attempt.sessionId !== sessionId)
                    continue;
                if (attempt.turn !== event.data.turn)
                    continue;
                if (attempt.kind === 'compaction' || attempt.kind === 'aux')
                    continue;
                const inFlight = attempt.state === 'waiting' || attempt.state === 'streaming';
                if (!inFlight && attempt !== terminal)
                    continue;
                if (inFlight) {
                    attempt.state = state;
                    attempt.settledAt = event.time;
                    if (code !== undefined && attempt.failureCode === undefined)
                        attempt.failureCode = code;
                    this.meters.delete(attempt.id);
                }
                if (durable !== undefined && attempt === terminal) {
                    attempt.state = 'failed';
                    if (code !== undefined && attempt.failureCode === undefined)
                        attempt.failureCode = code;
                    attempt.durableRequestId = durable;
                }
            }
            this.activeSteps.delete(sessionId);
            return;
        }
        if (event.type === 'step/end') {
            this.activeSteps.delete(sessionId);
        }
    }
    /** The counter key of one (session, turn, step) cell. */
    keyOf(sessionId, turn, step) {
        return `${sessionId}\nt${String(turn)}\ns${String(step)}`;
    }
    /** The most recent request attempt of one (session, turn, step) cell — its
     * last request dispatch, excluding aux and compaction calls (which link
     * through their own paths and can run inside the same step during 0.4.0+
     * max-tokens compaction resend). */
    lastAttemptOf(sessionId, turn, step) {
        let found;
        for (const attempt of this.attempts.values()) {
            if (attempt.sessionId !== sessionId || attempt.turn !== turn || attempt.step !== step || attempt.kind !== 'request')
                continue;
            if (found === undefined || attempt.startedAt >= found.startedAt)
                found = attempt;
        }
        return found;
    }
    /** The compaction attempt a `compaction/summary` names: the lock window's
     * own attempt when the waterfall dispatch was observed inside it (matched
     * by `compactionId`), else the session's latest unlinked compaction
     * attempt — the lock admits at most one at a time, so "latest" is the
     * structural answer, not a timing guess. */
    compactionAttemptOf(sessionId, compactionId) {
        let windowed;
        let fallback;
        for (const attempt of this.attempts.values()) {
            if (attempt.sessionId !== sessionId || attempt.kind !== 'compaction')
                continue;
            if (attempt.durableRequestId !== undefined)
                continue;
            if (attempt.compactionId === compactionId) {
                if (windowed === undefined || attempt.startedAt >= windowed.startedAt)
                    windowed = attempt;
            }
            else if (attempt.compactionId === undefined) {
                if (fallback === undefined || attempt.startedAt >= fallback.startedAt)
                    fallback = attempt;
            }
        }
        return windowed ?? fallback;
    }
    /**
     * The waterfall listener body: stamp a live attempt, pass the stream
     * through untouched, and fold the observed chunks back into the attempt's
     * lifecycle. The wrapper is a plain async generator object, so the
     * waterfall chain keeps its synchronous shape.
     */
    observe(options, next) {
        const sessionId = options.sessionId;
        // No owning session → an unattributed auxiliary bypass call (translation,
        // global timeline report, or Auto review on legacy hosts). It cannot safely
        // appear in a session pool, so leave it to the global auxiliary recorder only.
        if (sessionId === undefined || sessionId === '')
            return next();
        const purpose = options.purpose;
        // Share `classifyAuxRequest` with the persistent auxiliary recorder so
        // both waterfall listeners agree on kind/auxKind and `linkAuxAttempt`
        // never misses its target attempt.
        const auxKind = purpose === 'compaction' ? undefined : classifyAuxRequest(options);
        const kind = purpose === 'compaction' ? 'compaction' : auxKind !== undefined ? 'aux' : 'request';
        const active = this.activeSteps.get(sessionId);
        const turn = active?.turn ?? -1;
        const step = active?.step ?? -1;
        const attemptNo = this.bumpCounter(sessionId, turn, step);
        const id = `${String(this.epoch)}:${sessionId}:t${String(turn)}:s${String(step)}:a${String(attemptNo)}`;
        const startedAt = Date.now();
        const compactionId = kind === 'compaction' ? this.openCompactions.get(sessionId) : undefined;
        const live = {
            id,
            sessionId,
            kind,
            ...(auxKind !== undefined ? { auxKind } : {}),
            state: 'waiting',
            wasActive: true,
            provider: options.provider,
            requestedModel: options.model,
            startedAt,
            turn,
            step,
            ...(compactionId !== undefined ? { compactionId } : {}),
        };
        this.track(live);
        const observer = this;
        let upstream;
        try {
            upstream = next();
        }
        catch (error) {
            live.settledAt = Date.now();
            live.state = options.signal?.aborted === true ? 'cancelled' : 'failed';
            this.cleanup();
            throw error;
        }
        return (async function* () {
            const meter = new LiveStreamMeter();
            if (!observer.disposed)
                observer.meters.set(id, meter);
            try {
                for await (const chunk of upstream) {
                    const now = Date.now();
                    if (live.state === 'waiting' && isTokenDelta(chunk)) {
                        live.state = 'streaming';
                        live.firstTokenAt = now;
                    }
                    meter.recordChunk(chunk, now);
                    if (chunk.type === 'usage') {
                        // The copy keeps a reported 0 as 0 (presence IS the evidence)
                        // and lands only when every required bucket is trustworthy — a
                        // malformed report never renders, an absent one reads unknown.
                        const copied = observer.copyUsage(chunk.usage);
                        if (copied !== undefined)
                            live.usage = copied;
                    }
                    if (chunk.type === 'finish') {
                        live.settledAt = Date.now();
                        if (chunk.reason.kind === 'error') {
                            live.state = 'failed';
                            live.failureCode = chunk.reason.failure.code;
                        }
                        else if (chunk.reason.kind === 'aborted') {
                            live.state = 'cancelled';
                        }
                        else if (chunk.reason.kind === 'max-tokens') {
                            // Truncated but finished: usage and message settle normally.
                            live.state = 'completed';
                        }
                        else {
                            // stop / tool-calls: the stream succeeded; the durable
                            // `assistant/message` names the request id moments later.
                            live.state = 'completed';
                        }
                        if (live.state === 'completed' && live.usage !== undefined) {
                            observer.calibrator.observeSettlement(live.provider, live.requestedModel, live.usage.outputTokens, meter.rawOutputTokens());
                        }
                    }
                    yield chunk;
                }
            }
            catch (error) {
                live.settledAt = Date.now();
                live.state = options.signal?.aborted === true ? 'cancelled' : 'failed';
                throw error;
            }
            finally {
                // The generator died without a finish chunk: the consumer stopped
                // early (the loop throws on abort between chunks) or the observation
                // was lost. An aborted signal is a cancellation — a user stop, not a
                // provider failure; anything else is an unknown interruption, never
                // guessed into a success or a failure.
                if (live.state === 'waiting' || live.state === 'streaming') {
                    live.settledAt = Date.now();
                    live.state = options.signal?.aborted === true ? 'cancelled' : 'interrupted';
                }
                observer.meters.delete(id);
                observer.cleanup();
            }
        })();
    }
    /** Defensive usage copy: keep only trustworthy, non-negative finite
     * counts; a bad bucket drops the whole usage (the record path does the
     * same via projectUsage). */
    copyUsage(usage) {
        const isCount = (value) => value !== undefined && Number.isFinite(value) && value >= 0;
        if (!isCount(usage.inputTokens) || !isCount(usage.outputTokens))
            return undefined;
        return {
            inputTokens: usage.inputTokens,
            outputTokens: usage.outputTokens,
            ...(isCount(usage.cacheReadTokens) ? { cacheReadTokens: usage.cacheReadTokens } : {}),
            ...(isCount(usage.cacheWriteTokens) ? { cacheWriteTokens: usage.cacheWriteTokens } : {}),
        };
    }
    bumpCounter(sessionId, turn, step) {
        const key = this.keyOf(sessionId, turn, step);
        const next = (this.counters.get(key) ?? 0) + 1;
        this.counters.set(key, next);
        // Keep the counter map bounded: one entry per live (session, turn, step)
        // cell plus the out-of-step slot; drop finished cells when a session
        // starts a new turn.
        if (this.counters.size > 512)
            this.pruneCounters(sessionId);
        return next;
    }
    /** Drop counters of other sessions' finished cells (rarely needed; a
     * purely defensive bound on a map that only grows per step). */
    pruneCounters(keepSession) {
        for (const key of this.counters.keys()) {
            if (!key.startsWith(`${keepSession}\n`))
                this.counters.delete(key);
        }
    }
    track(attempt) {
        this.attempts.set(attempt.id, attempt);
    }
}
//# sourceMappingURL=request-observe.js.map