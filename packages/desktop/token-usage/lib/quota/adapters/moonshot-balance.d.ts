/**
 * Moonshot Kimi pay-as-you-go balance adapter: the prepaid balance of an API
 * key on Moonshot's standard platform (`api.moonshot.cn` / `api.moonshot.ai`).
 *
 * Coding Plan subscriptions (`kimi-coding` / `api.kimi.com/coding`) are handled
 * separately by `kimiAdapter`, which sits ahead of this adapter in the registry.
 *
 * Endpoint: `GET {root}/v1/users/me/balance` with a Bearer key.
 * Response: `{ code, data: { available_balance, voucher_balance, cash_balance }, status }`.
 * Amounts may arrive as numbers or numeric strings.
 *
 * @module token-usage/quota/adapters/moonshot-balance
 */
import type { QuotaAdapter } from '../types.ts';
/** The Moonshot Kimi pay-as-you-go balance adapter. */
export declare const moonshotBalanceAdapter: QuotaAdapter;
//# sourceMappingURL=moonshot-balance.d.ts.map