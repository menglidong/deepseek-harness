/**
 * Shared async-resource state machine for the conversation-view consumers.
 * Every fetch-driven component repeats the same shape — three states
 * (`loading` / `error` / `ready`), a retry counter, and cancellation on
 * dependency change. Centralising the pattern here means a regression in
 * the cancellation logic lands in one spot instead of three.
 *
 * @module token-usage/client/async-resource
 */
/** The discriminated union a fetch-driven component exposes to its renderer. */
export type AsyncResource<T> = {
    status: 'loading';
} | {
    status: 'error';
    message: string;
} | {
    status: 'ready';
    value: T;
};
/**
 * Drive one fetcher's lifecycle: reruns on dependency change, cancels the
 * previous attempt on a new fetch, and on retry-bump refetches even with
 * the same deps. `silentAfterFirst` keeps the previous value on screen —
 * the dashboard never blanks during a refresh once data is up.
 *
 * @param fetcher - the async loader; receives an `AbortSignal` for
 * cancellation. Throwing aborts the fetch (the next effect run triggers
 * a fresh attempt).
 * @param deps - the dependency list that retriggers a fetch (passed
 * through to React's effect; the retry counter joins the list).
 * @param options.silentAfterFirst - when true, the first fetch goes to
 * `loading` and subsequent refreshes keep the prior `value` on screen
 * until the new one lands.
 * @param options.resetOnScopeChange - when true, changing `scopeKey`
 * resets to `loading` immediately (even in `silentAfterFirst` mode) so a
 * prior scope's `ready` snapshot is never projected onto the new scope;
 * same-`scopeKey` refreshes still stay silent. Defaults to `false`.
 * @param options.scopeKey - the data range the on-screen snapshot belongs
 * to (e.g. the scoped session ids). A snapshot is only kept WITHIN the
 * range that produced it: while a new range's fetch is in flight the old
 * figures stay on screen (no flash), but if that fetch FAILS the kept value
 * belongs to another range — the hook lands in `error` instead of showing
 * the old range's rows as if they were the current one's. Same-key refresh
 * failures keep the silent semantics.
 * @param options.retryToken - bumping this value triggers a refetch even
 * with unchanged deps (the consumer wires a "retry" button to it).
 * @returns `[state, retry]` — the current state plus a stable `retry()`
 * callback that bumps the internal counter and re-runs the effect.
 */
export declare function useAsyncResource<T>(fetcher: (signal: AbortSignal) => Promise<T>, deps: ReadonlyArray<unknown>, options: {
    silentAfterFirst?: boolean;
    resetOnScopeChange?: boolean;
    retryToken: number;
    scopeKey?: string;
}): [AsyncResource<T>, () => void];
/**
 * Return a value that lags behind its source by `delayMs` — a debounced
 * snapshot. The initial render already holds `value` (no null sentinel), so
 * a consumer can fetch immediately on mount without a second shot when the
 * first debounce window closes on the same value. When `resetKey` changes,
 * the snapshot snaps to the current `value` immediately so a scope switch
 * fires one fetch instead of a second delayed one when the old timer lands.
 *
 * @param value - the source value to debounce.
 * @param delayMs - the lag window in milliseconds.
 * @param resetKey - optional identity whose change bypasses the debounce lag.
 * @returns the debounced value.
 */
export declare function useDebouncedValue<T>(value: T, delayMs: number, resetKey?: unknown): T;
//# sourceMappingURL=async-resource.d.ts.map