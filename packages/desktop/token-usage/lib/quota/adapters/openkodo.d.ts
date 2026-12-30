/**
 * OpenKodo adapter: the 5-hour, 7-day and monthly usage windows of an
 * OpenKodo plan, read with the `ok_live_…` inference key itself.
 *
 * Endpoint: `GET https://api.openkodo.dev/api/plugin/usage` with a Bearer
 * key. The body is
 * `{ api_version: 1, plan_used_pct, window_5h_used_pct, window_7d_used_pct,
 * resets_5h_at, resets_7d_at, period_end }`.
 *
 * The percentages are ALREADY percentage points — `1.06` means 1.06%, not
 * 0.0106 — so they map straight through (clamped to 0–100, never scaled or
 * guessed as a 0–1 ratio). `window_5h_*` is the five-hour window,
 * `window_7d_*` the weekly one and the plan window the monthly one; each
 * resets independently.
 *
 * An `api_version` other than 1 or a body carrying no window at all is a
 * parse failure — the panel must not paint a fabricated 0%.
 *
 * Matching is host-only: pi-ai's catalog ships no OpenKodo route, so the
 * base-URL host is the only stable signal.
 *
 * @module token-usage/quota/adapters/openkodo
 */
import type { QuotaAdapter } from '../types.ts';
/** Whether a base URL points at the OpenKodo API. */
export declare function isOpenKodoUrl(baseUrl: string | undefined): boolean;
/** The OpenKodo plan adapter: 5-hour + weekly + monthly used-percent windows. */
export declare const openKodoAdapter: QuotaAdapter;
//# sourceMappingURL=openkodo.d.ts.map