/**
 * Zhipu GLM pay-as-you-go balance adapter: the prepaid balance of a standard
 * API key on Zhipu BigModel (`open.bigmodel.cn`) or Z.ai (`api.z.ai`).
 *
 * Coding Plan routes (`zai-coding-cn` or paths containing `/coding`) are owned
 * by `zhipuAdapter`, which is registered ahead of this adapter.
 *
 * Endpoint: `GET https://open.bigmodel.cn/api/paas/v4/billing/balance`
 * (international: `https://api.z.ai/api/paas/v4/billing/balance`) with a
 * Bearer API key.
 *
 * @module token-usage/quota/adapters/zhipu-balance
 */
import type { QuotaAdapter } from '../types.ts';
/** The Zhipu GLM pay-as-you-go balance adapter. */
export declare const zhipuBalanceAdapter: QuotaAdapter;
//# sourceMappingURL=zhipu-balance.d.ts.map