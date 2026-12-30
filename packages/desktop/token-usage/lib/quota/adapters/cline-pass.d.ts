/**
 * Cline Pass adapter: the 5-hour, weekly and monthly usage windows of a
 * Cline Pass subscription.
 *
 * Endpoint: `GET https://api.cline.bot/api/v1/users/me/plan/usage-limits`
 * with a Bearer key — the same `sk_…` key that authenticates the pass's
 * inference (subscription and free models share host, key and account).
 *
 * Response: `{ success, data: { limits: [{ type, percentUsed, resetsAt }] } }`.
 * `type` names the window (`five_hour` / `weekly` / `monthly`), and
 * `percentUsed` is ALREADY the used share in 0–100 — it must not be run
 * through a 0–1 heuristic (which would blow 1% up to 100%). An unknown
 * `type` and a non-numeric percentage are skipped rather than painted as
 * 0%; a response that only carries some of the three windows still
 * returns those it has.
 *
 * Matching is host-only: pi-ai's catalog ships no Cline route, so the
 * base-URL host is the only stable signal.
 *
 * @module token-usage/quota/adapters/cline-pass
 */
import type { QuotaAdapter } from '../types.ts';
/** Whether a base URL points at the Cline API. */
export declare function isClinePassUrl(baseUrl: string | undefined): boolean;
/** The Cline Pass adapter: used-percent windows keyed by the lane type. */
export declare const clinePassAdapter: QuotaAdapter;
//# sourceMappingURL=cline-pass.d.ts.map