/**
 * Zhipu GLM Coding Plan reset-card inventory lookup, candidate selection, and
 * explicit-`recordId` redemption.
 *
 * Upstream endpoints (same domestic/international stations and Bearer-less
 * `Authorization` header as the main quota limit endpoint):
 * - `GET  /api/biz/customer-package-reset/list?targetType=PERSONAL`
 * - `POST /api/biz/customer-package-reset/use`
 *
 * Safety invariants:
 * 1. Inventory reads are best-effort and silently degrade to `undefined` on
 *    any transport, HTTP, auth, or shape error so the main quota query is
 *    never impacted.
 * 2. Redemption MUST carry a positive-integer `recordId`. Upstream treats a
 *    missing id as "spend the first available card", so any missing, zero,
 *    negative, or non-integer `recordId` is rejected BEFORE any network call.
 * 3. Tie-breaking on equal expiry prefers `WEEK` over `FIVE_HOUR` because a
 *    weekly reset card restores the broader allowance.
 *
 * @module token-usage/quota/adapters/zhipu-reset-cards
 */
import type { GlmResetCardKind, QuotaResetCardsSummary } from '../../wire.ts';
import type { QuotaQueryContext } from '../types.ts';
/** Upstream personal reset-card inventory path. */
export declare const GLM_RESET_CARD_LIST_PATH = "/api/biz/customer-package-reset/list?targetType=PERSONAL";
/** Upstream personal reset-card redemption path. */
export declare const GLM_RESET_CARD_USE_PATH = "/api/biz/customer-package-reset/use";
/** Reset type string sent to the upstream `/use` endpoint. */
export type GlmResetType = 'WEEK' | 'FIVE_HOUR';
/** A validated, redeemable reset card candidate selected by {@link pickExpiringGlmResetCard}. */
export interface ExpiringGlmResetCard {
    kind: GlmResetCardKind;
    resetType: GlmResetType;
    recordId: number;
    grantType: string;
    expireTime: string;
    expireAt: number;
}
/** Input parameters for {@link useGlmResetCard}. */
export interface UseGlmResetCardInput {
    fetchFn: typeof fetch;
    baseUrl: string;
    apiKey: string;
    card: {
        recordId: unknown;
        resetType: GlmResetType;
        grantType?: string;
    };
    requestId: string;
    signal?: AbortSignal;
}
/** Strip an accidental `Bearer ` prefix — GLM Coding Plan endpoints require the raw key. */
export declare function stripBearerPrefix(token: string): string;
/** Validate a base URL (`http:` or `https:` with a non-empty host). */
export declare function isValidHttpBaseUrl(value: unknown): value is string;
/**
 * Validate a reset-card `recordId`: strictly a positive safe integer.
 * Returns `null` for missing, zero, negative, fractional, or non-numeric values.
 */
export declare function usableRecordId(value: unknown): number | null;
/**
 * Parse a GLM console wall-clock timestamp (`YYYY-MM-DD HH:mm:ss`, UTC+8) into
 * epoch ms. Rejects impossible calendar dates (e.g. Feb 31) by round-tripping
 * through `Date.UTC`. Also tolerates finite positive epoch-ms numbers.
 */
export declare function parseGlmWallClockMs(value: unknown): number | undefined;
/**
 * Parse a raw `/api/biz/customer-package-reset/list` response body into a
 * normalized {@link QuotaResetCardsSummary}, or `undefined` when empty/unusable.
 */
export declare function parseGlmResetCardsResponse(body: unknown): QuotaResetCardsSummary | undefined;
/**
 * Best-effort query of the personal GLM reset-card inventory.
 * Any network, HTTP, timeout, or schema failure silently degrades to `undefined`.
 */
export declare function fetchGlmResetCards(ctx: Pick<QuotaQueryContext, 'apiKey' | 'fetchFn' | 'signal'>, baseUrl: string, timeoutMs?: number): Promise<QuotaResetCardsSummary | undefined>;
/**
 * Pick the single highest-priority expiring reset card within `beforeMs` of
 * expiry, or `null` when none is due.
 *
 * Selection rules:
 * 1. Only cards with a valid positive-integer `recordId` and parseable expiry
 *    with `expireAt - now <= beforeMs` are eligible.
 * 2. Earliest `expireAt` wins.
 * 3. On equal `expireAt`, `week` beats `five-hour`.
 * 4. Deterministic fallback by `recordId` ascending.
 */
export declare function pickExpiringGlmResetCard(resetCards: Pick<QuotaResetCardsSummary, 'fiveHour' | 'week'> | null | undefined, beforeMs: number, now?: number): ExpiringGlmResetCard | null;
/**
 * Redeem one specific GLM reset card by its positive-integer `recordId`.
 *
 * Refuses immediately (before calling `fetchFn`) if `baseUrl`, `apiKey`,
 * `recordId`, `resetType`, or `requestId` is invalid.
 */
export declare function useGlmResetCard(input: UseGlmResetCardInput): Promise<unknown>;
//# sourceMappingURL=zhipu-reset-cards.d.ts.map