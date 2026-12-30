/**
 * Sub2API relay adapter: reads usage limits, subscription periods, and wallet
 * balance from `GET {origin}/v1/usage` using the route's inference Bearer key.
 *
 * Security boundary: ONLY matches routes whose provider key explicitly contains
 * `sub2api` (case-insensitive). Never probes or sends API keys to arbitrary
 * unknown public domains.
 *
 * @module token-usage/quota/adapters/sub2api
 */
import type { QuotaAdapter } from '../types.ts';
/** The Sub2API relay usage/subscription/balance adapter. */
export declare const sub2apiAdapter: QuotaAdapter;
//# sourceMappingURL=sub2api.d.ts.map