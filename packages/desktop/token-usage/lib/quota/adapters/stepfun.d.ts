/**
 * StepFun pay-as-you-go balance adapter (阶跃星辰): reads the prepaid CNY
 * balance of a StepFun API key.
 *
 * Endpoint: `GET {origin}/v1/balance` (defaults to `https://api.stepfun.com/v1/balance`)
 * with a Bearer API key.
 *
 * @module token-usage/quota/adapters/stepfun
 */
import type { QuotaAdapter } from '../types.ts';
/** The StepFun pay-as-you-go balance adapter. */
export declare const stepfunAdapter: QuotaAdapter;
//# sourceMappingURL=stepfun.d.ts.map