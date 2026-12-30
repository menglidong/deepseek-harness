/**
 * Xiaomi MiMo adapter: supports both pay-as-you-go balance (`sk-` keys) and
 * Token Plan quota windows (`tp-` keys / `token-plan` routes or hosts).
 *
 * The two key kinds hit distinct read-only endpoints and are never mixed:
 * - Token Plan: `GET {origin}/v1/quota`
 * - Pay-as-you-go: `GET {origin}/v1/balance`
 *
 * @module token-usage/quota/adapters/mimo
 */
import type { QuotaAdapter } from '../types.ts';
/** The Xiaomi MiMo adapter (Token Plan quota or pay-as-you-go balance). */
export declare const mimoAdapter: QuotaAdapter;
//# sourceMappingURL=mimo.d.ts.map