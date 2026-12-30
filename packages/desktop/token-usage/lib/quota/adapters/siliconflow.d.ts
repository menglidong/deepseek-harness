/**
 * SiliconFlow adapter (硅基流动): the prepaid account balance of an API key.
 *
 * Endpoint: `GET https://api.siliconflow.cn/v1/user/info` (the
 * international station mirrors it at `https://api.siliconflow.com`), with
 * a Bearer key. The response wraps the account in `data` and carries the
 * balance as strings: `totalBalance` (the account total the console
 * shows), `chargeBalance` (topped-up credits) and `balance` (granted
 * credits). The endpoint reports no allowance at all, so the window is a
 * plain `balance` — the amount IS the signal, with no `maxValue` and no
 * reset. The station also picks the currency: the China station bills in
 * CNY, the international one in USD.
 *
 * Matching is host-only: pi-ai's catalog ships no SiliconFlow route, so a
 * route key carries no catalog identity here — the base-URL host is the
 * only stable signal (an empty `routes` table marks every hit as a
 * host-matched custom route).
 *
 * @module token-usage/quota/adapters/siliconflow
 */
import type { QuotaAdapter } from '../types.ts';
/** Whether a base URL points at either SiliconFlow station. */
export declare function isSiliconFlowUrl(baseUrl: string | undefined): boolean;
/** The SiliconFlow account-balance adapter. */
export declare const siliconFlowAdapter: QuotaAdapter;
//# sourceMappingURL=siliconflow.d.ts.map