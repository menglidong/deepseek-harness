/**
 * New API / One API / VoAPI relay token usage adapter: reads the token's
 * remaining/used quota from `GET {root}/api/usage/token/` using the route's
 * inference Bearer key (`500_000` quota units = `$1.00`).
 *
 * Security boundary: ONLY matches routes whose provider key explicitly contains
 * `newapi`, `new-api`, `oneapi`, `one-api`, or `voapi` (case-insensitive).
 * Never probes or sends API keys to arbitrary unknown public domains.
 *
 * @module token-usage/quota/adapters/new-api
 */
import type { QuotaAdapter } from '../types.ts';
/** The New API / One API / VoAPI token-usage adapter. */
export declare const newApiAdapter: QuotaAdapter;
//# sourceMappingURL=new-api.d.ts.map