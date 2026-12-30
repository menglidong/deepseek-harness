/**
 * Pure session-scope helpers of the conversation view tab (browser half):
 * subagent-tree traversal over the runtime's session-list mirror
 * (parentId + origin), the whole-subtree projection aggregation for TTFT
 * and decode throughput, and the parent lookup the back control uses.
 * No runtime imports beyond types, so the view tab and its tests share one
 * implementation.
 *
 * @module token-usage/client/session-stats
 */
/** Build a session-parent → direct-subagent-children index in one O(n) pass:
 * every session whose `origin === 'subagent'` lands in its `parentId`'s
 * bucket, in iteration order (so the result matches {@link directSubagentIds}).
 * @param rows - the retained session-summary mirror.
 * @returns the immutable child index.
 */
export function buildChildIndex(rows) {
    const index = new Map();
    for (const [id, summary] of Object.entries(rows)) {
        if (summary.origin !== 'subagent' || summary.parentId === undefined)
            continue;
        const bucket = index.get(summary.parentId);
        if (bucket === undefined)
            index.set(summary.parentId, [id]);
        else
            bucket.push(id);
    }
    return index;
}
/** Look up the direct subagent children of one session. Falls back to a
 * fresh {@link buildChildIndex} when the caller has no cached index. */
export function directSubagentIds(rows, parentId, index) {
    if (index !== undefined)
        return index.get(parentId) ?? [];
    return buildChildIndex(rows).get(parentId) ?? [];
}
/**
 * The whole subagent subtree of one session, including the root itself,
 * using the parent → children index for an O(n) walk regardless of depth.
 * Cycles are bounded by a `seen` set (a depth-first traversal visits each
 * id once), so a self-referential or cyclic record set returns the root
 * alone. Stacks are reversed after pushing so siblings come back out in
 * insertion order, matching the runtime's lineage index.
 * @param rows - the retained session-summary mirror (unused when the
 * caller already built an index).
 * @param rootId - the scope's root session id.
 * @param index - optional precomputed index from {@link buildChildIndex}.
 * @returns the root and its subagent descendants, depth-first.
 */
export function subtreeIds(rows, rootId, index = buildChildIndex(rows)) {
    const out = [rootId];
    if (!index.has(rootId) && rows[rootId] === undefined)
        return out;
    const seen = new Set([rootId]);
    const stack = [];
    const seedChildren = index.get(rootId) ?? [];
    for (let i = seedChildren.length - 1; i >= 0; i -= 1)
        stack.push(seedChildren[i]);
    while (stack.length > 0) {
        const current = stack.pop();
        if (seen.has(current))
            continue;
        seen.add(current);
        out.push(current);
        const children = index.get(current) ?? [];
        for (let i = children.length - 1; i >= 0; i -= 1)
            stack.push(children[i]);
    }
    return out;
}
/**
 * The immediate subagent parent of one session, when the record is tagged
 * `origin === 'subagent'` and names a parent. Ordinary forks — including
 * historical forks that retained `parentId` without `origin: 'subagent'` —
 * answer `undefined`, matching {@link buildChildIndex}.
 * @param rows - the retained session-summary mirror.
 * @param id - the current focus session id.
 * @returns the parent session id, or undefined when the record is not a
 * subagent child.
 */
export function subagentParentOf(rows, id) {
    const row = rows[id];
    if (row?.origin !== 'subagent')
        return undefined;
    const parent = row.parentId;
    return parent === undefined || parent === id ? undefined : parent;
}
/** Immediate parent of a derived session (`origin === 'subagent'` or
 * `origin === 'side'`). Ordinary forks still return `undefined`. */
export function derivedParentOf(rows, id) {
    const row = rows[id];
    if (row?.origin !== 'subagent' && row?.origin !== 'side')
        return undefined;
    const parent = row.parentId;
    return parent === undefined || parent === id ? undefined : parent;
}
/** Direct side-conversation children (`origin === 'side'`) of `parentId` in the mirror. */
export function directSideIds(rows, parentId) {
    const out = [];
    for (const [id, summary] of Object.entries(rows)) {
        if (summary.origin === 'side' && summary.parentId === parentId && id !== parentId) {
            out.push(id);
        }
    }
    return out;
}
/** Subtree including both subagent descendants and direct side conversations. */
export function subtreeIdsWithSide(rows, rootId, subagentIndex = buildChildIndex(rows), extraSideIds = []) {
    const base = subtreeIds(rows, rootId, subagentIndex);
    const seen = new Set(base);
    for (const id of directSideIds(rows, rootId)) {
        if (!seen.has(id)) {
            seen.add(id);
            base.push(id);
        }
    }
    for (const id of extraSideIds) {
        if (!seen.has(id)) {
            seen.add(id);
            base.push(id);
        }
    }
    return base;
}
/**
 * Merge server-authoritative side-conversation roster (includes archived side
 * chats) with the live client mirror, keeping only rows that have recorded
 * usage or active/running requests (filtering out unused blank side tabs).
 */
export function buildSideConversationRows(localSideIds, rows, roster, childrenUsage, activeSessionIds) {
    const byId = new Map();
    const order = [];
    const push = (id, title) => {
        const existing = byId.get(id);
        if (existing === undefined) {
            order.push(id);
            byId.set(id, { id, ...(title !== undefined ? { title } : {}) });
        }
        else if (existing.title === undefined && title !== undefined) {
            byId.set(id, { id, title });
        }
    };
    for (const item of roster ?? []) {
        const mirrorTitle = rows[item.id]?.title;
        push(item.id, mirrorTitle ?? item.title);
    }
    for (const id of localSideIds) {
        const mirror = rows[id];
        const title = mirror?.title ?? (mirror?.displayTitle !== undefined && mirror.displayTitle !== id ? mirror.displayTitle : undefined);
        push(id, title);
    }
    const out = [];
    for (const id of order) {
        const usage = childrenUsage?.[id];
        const hasUsage = usage !== undefined && (usage.total.requests > 0 || (usage.total.failures ?? 0) > 0);
        const isActive = rows[id]?.running === true || activeSessionIds?.has(id) === true;
        if (!hasUsage && !isActive)
            continue;
        out.push(byId.get(id));
    }
    return out;
}
/**
 * Merge the two sources the subagent table reads: the session mirror, which
 * lists the LOCAL children (and is what makes them drillable), and the
 * host's identity roster, which carries each child's name / label and is
 * the only place an external child appears at all (the mirror skips those).
 *
 * Local rows keep the mirror's order; external rows follow them, in roster
 * order. A roster entry that is neither external nor in the mirror is not a
 * row: a local child the mirror no longer lists (archived, deleted) was
 * never listed here, and a row without a mirror entry could not be drilled
 * into or navigated back from.
 */
export function buildSubagentRows(localIds, rows, roster) {
    const byId = new Map((roster?.children ?? []).map(child => [child.id, child]));
    const out = [];
    for (const id of localIds) {
        const identity = byId.get(id);
        const title = rows[id]?.title ?? identity?.title;
        out.push({
            id,
            ...(identity?.name !== undefined ? { name: identity.name } : {}),
            ...(identity?.label !== undefined ? { label: identity.label } : {}),
            ...(identity?.mode !== undefined ? { mode: identity.mode } : {}),
            ...(title !== undefined ? { title } : {}),
            external: false,
        });
    }
    const local = new Set(localIds);
    for (const child of roster?.children ?? []) {
        if (child.mode !== 'external' || local.has(child.id))
            continue;
        out.push({
            id: child.id,
            ...(child.name !== undefined ? { name: child.name } : {}),
            ...(child.label !== undefined ? { label: child.label } : {}),
            ...(child.mode !== undefined ? { mode: child.mode } : {}),
            ...(child.title !== undefined ? { title: child.title } : {}),
            external: true,
        });
    }
    return out;
}
/**
 * Resolve a subagent row's description text, delegation label first
 * (`label ?? title ?? name ?? id`). Pre-0.2.2-rc.3 subagent logs often hold
 * a fallback `session/title` truncated from the opening of the task prompt,
 * which obscures the concise delegation label written by the parent;
 * preferring the label avoids showing half a prompt when a label exists,
 * falling back to the mirror/index title, then the semantic name, and
 * finally the bare id.
 */
export function subagentRowText(row, mirror) {
    if (row.label !== undefined)
        return row.label;
    if (mirror?.displayTitle !== undefined && mirror.displayTitle !== row.id)
        return mirror.displayTitle;
    return mirror?.title ?? row.title ?? row.name ?? row.id;
}
/**
 * Sum one or more `SessionStatsProjection` values over a scope. A scope with
 * no value at all yields `undefined` — the view renders an em-dash for an
 * absent capability. The `contributing` count lets the caller tell
 * "every scope session was empty" apart from "the scope itself was empty".
 * @param values - the per-session projection values (typically drawn from
 * the mirror + the live hook).
 * @returns the summed buckets plus the contributing count, or undefined
 * when no projection was present.
 */
export function aggregateProjections(values) {
    let ttftMs = 0;
    let ttftSteps = 0;
    let decodeMs = 0;
    let decodeTokens = 0;
    let contributing = 0;
    for (const stats of values) {
        if (stats === undefined)
            continue;
        contributing += 1;
        ttftMs += stats.ttftMs;
        ttftSteps += stats.ttftSteps;
        decodeMs += stats.decodeMs;
        decodeTokens += stats.decodeTokens;
    }
    if (contributing === 0)
        return undefined;
    return { ttftMs, ttftSteps, decodeMs, decodeTokens, contributing };
}
/**
 * Compact fingerprint of one session's retained stats projection — bumps on
 * every finished request step (same signal that drives TTFT / throughput).
 */
export function sessionStatsFingerprint(stats) {
    if (stats === undefined)
        return '-';
    return [
        stats.steps,
        stats.ttftSteps,
        stats.decodeTokens,
        stats.turns,
    ].join('.');
}
/**
 * Compact fingerprint of one session's summary `tokenUsage` projection —
 * retained on `session.list` rows in DSH 0.2.2+ after `sessionStats` was
 * excluded from summaries, so subagent token progress still bumps freshness.
 */
export function tokenUsageFingerprint(usage) {
    if (usage === undefined)
        return '-';
    return [
        usage.uncachedInputTokens,
        usage.outputTokens,
        usage.cacheReadTokens,
        usage.cacheWriteTokens,
    ].join('.');
}
/**
 * Build a debounce key from mirror `updatedAt`, summary `tokenUsage` churn
 * (for subagents in DSH 0.2.2+), and `sessionStats` churn (active session and
 * legacy hosts).
 */
export function buildStatsFreshnessKey(ids, options) {
    return ids.map(id => {
        const row = options.rows[id];
        const tokenUsage = id === options.activeSessionId
            ? options.liveTokenUsage ?? row?.projectionValues?.tokenUsage
            : row?.projectionValues?.tokenUsage;
        const stats = id === options.activeSessionId
            ? options.liveSessionStats ?? row?.projectionValues?.sessionStats
            : row?.projectionValues?.sessionStats;
        return `${id}:${String(row?.updatedAt ?? 0)}:${tokenUsageFingerprint(tokenUsage)}:${sessionStatsFingerprint(stats)}`;
    }).join(',');
}
/**
 * Whether any session in the viewed scope is currently running according to
 * the host's live `useSession` snapshot (for `activeSessionId`) and the
 * `session.list` mirror (`running` or an open `subagentTiming.active` window).
 */
export function hasScopedRunningSession(ids, rows, activeSessionId, activeSessionRunning) {
    for (const id of ids) {
        const row = rows[id];
        if (id === activeSessionId && activeSessionRunning === true)
            return true;
        if (row?.running === true)
            return true;
        if (row?.projectionValues?.subagentTiming?.active !== undefined)
            return true;
    }
    return false;
}
/** Aggregate retained `sessionStats` projections across `ids`, preferring the
 * live hook for `activeSessionId` and reading mirror rows for legacy hosts. */
export function aggregateScopedProjections(ids, rows, activeSessionId, liveSessionStats) {
    return aggregateProjections(ids.map((id) => {
        if (id === activeSessionId)
            return liveSessionStats ?? rows[id]?.projectionValues?.sessionStats;
        return rows[id]?.projectionValues?.sessionStats;
    }));
}
function timingFromBuckets(bucket) {
    if (bucket === undefined)
        return {};
    return {
        ...(bucket.ttftSteps > 0 ? { ttftMs: bucket.ttftMs / bucket.ttftSteps } : {}),
        ...(bucket.decodeMs > 0 ? { tokensPerSec: bucket.decodeTokens / (bucket.decodeMs / 1_000) } : {}),
    };
}
function timingFromPerfTotals(totals) {
    const samples = totals?.perfStreamCount ?? 0;
    if (samples <= 0)
        return {};
    return {
        ...(totals?.perfStreamFirstMsSum !== undefined ? { ttftMs: totals.perfStreamFirstMsSum / samples } : {}),
        ...(totals?.perfStreamTpsSum !== undefined ? { tokensPerSec: totals.perfStreamTpsSum / samples } : {}),
    };
}
/**
 * Resolve header TTFT and decode throughput while keeping DSH's weighted
 * projection formula (`ttftMs / ttftSteps`, `decodeTokens / (decodeMs / 1_000)`):
 * - Solo active session: prefer live `sessionStats` projection (covers
 *   unlogged pre-install history and per-step retries), then host `summary.timing`.
 * - Subtree or drilled subagent: prefer host-aggregated `summary.timing` (which
 *   covers finished subagents even when `sessionStats` is excluded from
 *   summaries in DSH 0.2.2+), then legacy mirror projections, then `perfStream*`
 *   on `history-incomplete` rollup fallbacks.
 */
export function resolveHeaderTiming(input) {
    const candidates = input.isSoloActive
        ? [
            timingFromBuckets(input.liveStats),
            timingFromBuckets(input.serverTiming),
            timingFromBuckets(input.mirrorAggregate),
            timingFromPerfTotals(input.totalPerf),
        ]
        : [
            timingFromBuckets(input.serverTiming),
            timingFromBuckets(input.mirrorAggregate),
            timingFromPerfTotals(input.totalPerf),
        ];
    for (const candidate of candidates) {
        if (candidate.ttftMs !== undefined || candidate.tokensPerSec !== undefined) {
            return candidate;
        }
    }
    return {};
}
//# sourceMappingURL=session-stats.js.map