/**
 * Ollama Cloud adapter: the included monthly allowance and the purchased
 * credits of an Ollama API key (`OLLAMA_API_KEY` is the inference key
 * itself — no second credential).
 *
 * Endpoint: `GET https://ollama.com/api/balance` (https://docs.ollama.com/api/balance)
 * with a Bearer key. The current plan shape answers
 * `included.{ balance_usd, allowance_usd, period: { until } }` plus
 * `purchased.balance_usd`; the legacy plan shape replaces the included
 * amount with `included.session.remaining_percent` /
 * `included.weekly.remaining_percent` and their `resets_at`.
 *
 * Mapping onto the wire's window vocabulary:
 * - the included monthly allowance is a `monthly` window — `remainingValue`
 *   over `maxValue` (allowance) gives the spend bar, `period.until` its
 *   reset countdown; with no allowance there is no denominator, so the same
 *   amount stays a plain `balance` rather than a fabricated 100% total;
 * - the legacy `remaining_percent` fields are the share REMAINING, so they
 *   land as `remainingPercent` (this repo derives the used share) — never
 *   inverted the way cost-meter does for its used-percent model;
 * - the purchased credits are a separate purse, hence their own `balance`
 *   window (`included` vs `purchased` are different budgets).
 *
 * Matching is host-only: pi-ai's catalog ships no Ollama Cloud route, and
 * the local `localhost:11434` daemon (also an Ollama) must never match.
 *
 * @module token-usage/quota/adapters/ollama-cloud
 */
import type { QuotaAdapter } from '../types.ts';
/** Whether a base URL points at Ollama's cloud (not the local daemon). */
export declare function isOllamaCloudUrl(baseUrl: string | undefined): boolean;
/** The Ollama Cloud adapter: monthly allowance + legacy plan limits + purchased credits. */
export declare const ollamaCloudAdapter: QuotaAdapter;
//# sourceMappingURL=ollama-cloud.d.ts.map