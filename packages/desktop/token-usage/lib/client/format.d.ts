/**
 * Browser-side display formatting of the token-usage settings page: token
 * abbreviation (K/M/B), the cache hit rate, the cost/rate figures of the
 * pricing layer (wire amounts are RMB; the currency view converts them to
 * the region-picked display currency, ¥ or $), and the failure-pill
 * tooltip labels. Pure functions only, shared by the section and the
 * trend chart.
 *
 * @module token-usage/client/format
 */
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { DisplayCurrency, StatsCostTotalsFields, UsageAuxKindRow, UsageTotals } from '../wire.ts';
export { providerLabel } from '../provider-label.ts';
/**
 * Locale-aware provider display label for client UI surfaces: aligns
 * `deepseek-account` with DSH 0.3's localized label ("DeepSeek 账号" /
 * "DeepSeek Account") and `deepseek-official` with "DeepSeek API".
 */
export declare function localizedProviderLabel(id: string, rawName: string | undefined, t: TranslateNS<'token-usage'>): string;
/**
 * Abbreviate a token count: raw below 1K, `xxK` below 1M, `xxM` below 10 亿
 * (1e9) — 1 亿 is `100M`, 2.5 亿 is `250M`, 9.5 亿 is `950M` — and `xxB`
 * only from 10 亿 up (B = 10 亿, no fractional-B tier): `1B`, `1.5B`, `3B`.
 * One decimal while the scaled value is below 10, integer otherwise —
 * `950K`, `1.5M`, `950M`, `3B`.
 * @param count - a non-negative token count.
 * @returns the compact display string.
 */
export declare function isChineseLocale(lang?: string): boolean;
export declare function formatTokensZh(count: number): string;
export declare function formatTokens(count: number, lang?: string): string;
/**
 * Cache hit rate as display text: cache reads over served input
 * (missed input + cache reads). `—` when nothing was served.
 * @param totals - the aggregated totals.
 * @returns e.g. `87.5%`, or `—` for an empty denominator.
 */
export declare function formatHitRate(totals: UsageTotals): string;
/**
 * The threshold bucket the chip color picks from. Four levels (worst →
 * best) along one warm→cool traffic-light arc:
 *   <60%  `critical` (red)
 *   60–80% `amber`   (orange-yellow — "needs attention")
 *   80–95% `lime`    (yellow-green — "almost there")
 *   ≥95%  `healthy` (green)
 *
 * Violet/teal were tried earlier to dodge the cost cell's warn accent,
 * but they sit on opposite sides of the hue wheel so the middle two
 * stops never read as a progression. Cost figures are now uncolored,
 * so the classic red→amber→lime→green scale is free again.
 *
 * The empty-denominator path lands in `amber` so a brand-new session
 * neither alarms (`critical`) nor celebrates (`healthy`).
 */
export type HitRateBand = 'critical' | 'amber' | 'lime' | 'healthy';
/** Map a 0-1 fraction to one of the four chip color buckets. */
export declare function bandOf(hitRate: number): HitRateBand;
/** Cache hit rate broken out into a display shape: the text the user sees
 * plus the color bucket the UI maps onto it. Sessions with no served input
 * read `—` in the `amber` bucket so a fresh session never paints cold. */
export interface HitRateDisplay {
    text: string;
    band: HitRateBand;
}
/**
 * Compute the cache hit rate's display shape in one pass.
 * @param totals - the aggregated totals.
 * @returns `{ text, band }` — `text` is `—` for an empty denominator,
 * `band` defaults to `amber` so an unused session reads as a mild
 * "no signal yet" (neither alarming nor celebratory).
 */
export declare function hitRateDisplay(totals: UsageTotals): HitRateDisplay;
/**
 * How cost figures render: the symbol plus, for USD, the RMB-per-USD
 * divisor every wire amount (always RMB) divides by for display.
 */
export interface CurrencyView {
    symbol: '￥' | '$';
    /** RMB per USD; 1 in the CNY view (amounts pass through untouched). */
    rate: number;
}
/**
 * The display view of one stats summary: USD when the region pick says so
 * (amounts ÷ `usdExchangeRate`, `$` prefix), else RMB as stored.
 * @param summary - the stats payload (its `currency`/`usdExchangeRate` fields).
 * @returns the view the format functions render through.
 */
export declare function currencyViewOf(summary: Pick<StatsCostTotalsFields, 'currency' | 'usdExchangeRate'>): CurrencyView;
/**
 * Floor below which a converted monetary figure is treated as exact zero,
 * filtering IEEE-754 subtraction noise (e.g. `tree.totalCost - self.totalCost`)
 * while preserving every genuine 1-token charge (>= ~1e-8 even after USD FX).
 */
export declare const COST_ZERO_EPSILON = 1e-9;
/**
 * Smallest two-decimal monetary display unit (`0.01` in the active display
 * currency). Positive converted amounts strictly below this render as `<0.01`.
 */
export declare const COST_SUB_CENT_THRESHOLD = 0.01;
/**
 * Whether `cost` is a genuine positive charge strictly below one display cent
 * (`COST_ZERO_EPSILON < cost / view.rate < 0.01`). Single source of truth used
 * by UI surfaces to decide whether to attach an exact-precision hover hint.
 * @param cost - a non-negative cost in ¥ (as carried on the wire).
 * @param view - the display currency view.
 */
export declare function isSubCentCost(cost: number, view?: CurrencyView): boolean;
/**
 * Cost as display text: two decimals plus the view's symbol SUFFIXED —
 * `1.25￥` — matching the dock row's number-first unit idiom (`12.2M tok`,
 * `98%`), where every reading leads with its magnitude. USD divides the
 * wire's RMB amount by the exchange rate (`0.18$` under a rate-7 view).
 * Genuine positive charges strictly below `0.01` in the active display
 * currency render as `<0.01￥` / `<0.01$` so tiny billed requests never masquerade
 * as zero-cost or excluded rows; exact zero (and floating-point residue at
 * `<= COST_ZERO_EPSILON`) stays `0.00￥` / `0.00$`.
 * @param cost - a non-negative cost in ¥ (as carried on the wire).
 * @param view - the display currency view.
 * @returns e.g. `1.25￥`, `<0.01￥`, or `0.18$` under a rate-7 USD view.
 */
export declare function formatCost(cost: number, view?: CurrencyView): string;
/**
 * Higher-precision cost text for hover hints on sub-cent figures:
 * - Zero / `>= 0.01`: matches {@link formatCost}.
 * - `[0.0001, 0.00995)`: four decimals (`0.0034￥`).
 * - `[0.00995, 0.01)`: up to six decimals without rounding up to `0.0100`, so
 *   the tooltip never contradicts the `<0.01` main label.
 * - `(COST_ZERO_EPSILON, 0.0001)`: up to six decimals stripped of trailing
 *   zeroes, or `<0.000001` below `1e-6` so tiny billed charges never read `0.0000`.
 * @param cost - a non-negative cost in ¥ (as carried on the wire).
 * @param view - the display currency view.
 */
export declare function formatCostExact(cost: number, view?: CurrencyView): string;
/**
 * Compact cost label for chart Y-axis ticks and average-line annotations.
 * Unlike {@link formatCost}, positive sub-cent tick values render with 3–4
 * fractional digits (e.g. `0.002￥`, `0.0025￥`) instead of collapsing multiple
 * ticks into duplicate `<0.01￥` labels.
 * @param cost - a non-negative cost in ¥ (as carried on the wire).
 * @param view - the display currency view.
 */
export declare function formatCostAxisTick(cost: number, view?: CurrencyView): string;
/**
 * A per-million-token rate as display text, converted through the view:
 * integral rates stay bare (`8`, `$1.14`-style conversion applied first for
 * USD), fractional ones keep up to four decimals with trailing zeros
 * stripped and a two-decimal minimum (`0.50`, `0.25`, `0.025`). The caller
 * appends the `/M` unit and the view's symbol where needed.
 * @param rate - a non-negative rate in ¥ per million tokens.
 * @param view - the display currency view.
 * @returns the display string (symbol-less, converted for USD).
 */
export declare function formatRate(rate: number, view?: CurrencyView): string;
/**
 * A per-million-token rate as complete display text: the view's symbol plus
 * {@link formatRate}'s converted number — what the pricing table cells render.
 * @param rate - a non-negative rate in ¥ per million tokens.
 * @param view - the display currency view.
 * @returns e.g. `¥8`, or `$1.1429` under a rate-7 USD view.
 */
export declare function formatRateWithSymbol(rate: number, view?: CurrencyView): string;
/**
 * Average first-token latency in the shell's compact duration shape:
 * one decimal under a minute (`45.2s`), `2m42s` from there on.
 * @param ms - total first-token latency.
 * @returns the display string.
 */
export declare function formatTtft(ms: number): string;
/**
 * Decode-throughput display figure in the shell's shape: whole tokens from
 * ten up, one decimal below (the `tok/s` unit lives in the locale template).
 * @param tokensPerSecond - tokens per second.
 * @returns the display number.
 */
export declare function formatSpeed(tokensPerSecond: number): string;
/**
 * One request's cache-hit rate as display text, for the usage tab's request
 * pool ONLY: at most one decimal (`49.96%` → `50%` — the rounding that the
 * raw-value-first policy must see through). Undefined renders `—` (unknown,
 * never 0%). The global `hitRateDisplay` keeps summarizing whole sessions.
 * @param rate - the raw [0,1] rate, or undefined when unknown.
 */
export declare function formatRequestRate(rate: number | undefined): string;
/**
 * A full-precision rate text for tooltips: two decimals (`49.96%`), so a
 * displayed `50%` that is actually below the threshold can explain itself.
 */
export declare function formatRequestRateExact(rate: number): string;
/**
 * Time-of-day text for a request-pool row (`15:45:08`, locale-independent
 * zero-padded) — the compact column form the 11-column table needs.
 * @param ms - epoch milliseconds.
 */
export declare function formatTimeOfDay(ms: number): string;
/**
 * Local calendar-day key for grouping request rows by day. Uses the browser's
 * local timezone, matching the `formatTimeOfDay` column beside it.
 * @param ms - epoch milliseconds.
 */
export declare function requestDayKey(ms: number): string;
/**
 * Date-divider label for the request-pool history table: e.g.
 * `12月27日 周日` / `2025年12月27日 周六`, prefixed with `昨天 · ` or `前天 · `
 * when the local calendar day sits 1 or 2 days before `now`. The year appears
 * only when it differs from `now`'s year; a request from today carries the
 * plain date (today groups never render a divider).
 * @param ms - the first request's display time in the group, epoch ms.
 * @param now - reference "today" epoch ms (the render time).
 * @param t - locale lookup for the weekday and month names.
 */
export declare function formatRequestDay(ms: number, now: number, t: TranslateNS<'token-usage'>): string;
/**
 * The failure pill's hover tooltip text: one `label ×count` line per failure
 * class, largest count first (code name ascending breaks ties), newline-joined —
 * the shell Tooltip renders `pre-line`, so each line lands on its own row.
 * Known `LlmFailure.code`s map through `fail.*` locale keys (限流 / Rate
 * limited); an unknown future code renders verbatim. A legacy shape without
 * the breakdown, or an empty map, yields '' and the caller suppresses the
 * tooltip.
 * @param byCode - the per-code failure counts from the totals (may be undefined).
 * @param t - locale lookup; codes without a `fail.*` key stay verbatim.
 * @returns the multi-line tooltip label, or '' when there is nothing to show.
 */
export declare function failuresTooltip(byCode: Record<string, number> | undefined, t: TranslateNS<'token-usage'>): string;
/** Locale label for one failure code; unknown codes stay verbatim. */
export declare function failureCodeLabel(code: string, t: TranslateNS<'token-usage'>): string;
/**
 * The overhead pill's hover tooltip text: one `label ×count` line per
/**
 * Total auxiliary (bypass) call count: completed requests plus recorded
 * failures (for example `CONTENT_REFUSED` aux calls that billed before
 * refusal). Kept shared so the overhead pill, card rows, tooltip and detail
 * tab gate stay aligned.
 * @param totals - the totals bucket (usually `aux.total` or a kind row's totals).
 * @returns completed requests plus failures (treating absent failures as 0).
 */
export declare function auxCallCount(totals: Pick<UsageTotals, 'requests' | 'failures'>): number;
/**
 * Format a compact budget number with thousand separators: non-finite or
 * `<= COST_ZERO_EPSILON` yields `'0'`, genuine positive values `< 0.01` yield
 * `'<0.01'` (unless `allowSubCent: false`, used for configured limits),
 * `>= 100` rounds to integer, `>= 10` keeps at most 1 decimal, and `< 10`
 * keeps up to 2 decimals.
 * @param amount - budget spent or limit value.
 * @param options - pass `{ allowSubCent: false }` for configured budget limits.
 */
export declare function formatBudgetNumber(amount: number, options?: {
    allowSubCent?: boolean;
}): string;
/**
 * Format a compact budget figure for the given display currency with a suffixed
 * symbol matching {@link formatCost} (`200￥`, `6,000￥`, `55.6￥`, `5$`, `<0.01￥`).
 * @param amount - non-negative amount in `currency`.
 * @param currency - active display currency (`'CNY'` or `'USD'`).
 */
export declare function formatBudgetAmount(amount: number, currency: DisplayCurrency): string;
/**
 * Format a budget `spent / limit` pair with a single trailing currency symbol.
 * Sub-cent positive `spent` values render as `<0.01`, while configured `limit`
 * values never collapse into `<0.01`.
 * @param spent - spent amount in `currency`, or `null` when pricing is unavailable.
 * @param limit - positive budget limit in `currency`.
 * @param currency - active display currency (`'CNY'` or `'USD'`).
 * @param compact - omit spaces around `/` when true (e.g. `0/200￥` vs `0 / 200￥`).
 */
export declare function formatBudgetPair(spent: number | null, limit: number, currency: DisplayCurrency, compact?: boolean): string;
/**
 * Multi-line tooltip text for the overview card's `OverheadPill`: one line per
 * auxiliary kind, count descending, newline-joined — the same shape as
 * {@link failuresTooltip}. An absent breakdown yields '' and the caller
 * suppresses the tooltip (the pill itself still shows its count).
 * @param byKind - the per-kind rows of the aux summary (may be undefined).
 * @param t - locale lookup (`aux.kind.*`; the kind is a closed union, so
 *   every value has a key).
 * @returns the multi-line tooltip label, or '' when there is nothing to show.
 */
export declare function overheadTooltip(byKind: readonly UsageAuxKindRow[] | undefined, t: TranslateNS<'token-usage'>): string;
//# sourceMappingURL=format.d.ts.map