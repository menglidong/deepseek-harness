/**
 * Shared validation, normalization, scope matching, and rate-tree overlay for
 * user-configured peak-pricing overrides (`peakRules`).
 *
 * Zero Node I/O so both the host plugin (`src/index.ts`, `src/pricing.ts`,
 * `src/stats-route.ts`) and the browser runtime (`src/client/*`) share one
 * deterministic source of truth.
 *
 * Scope precedence (highest to lowest):
 *   1. `provider` + `model`
 *   2. `provider` only (all models on that provider)
 *   3. `model` only (all providers for that model)
 *   4. global override (neither `provider` nor `model`)
 *   5. cloud pricing table defaults (UTC+8)
 *
 * @module token-usage/peak-rules
 */
import type { ModelRates, PeakRuleOverride, PeakRuleWindow, RateWindow } from './wire.ts';
/** Inclusive minimum fixed UTC offset in hours (`UTC-12`). */
export declare const PEAK_RULE_TZ_MIN = -12;
/** Inclusive maximum fixed UTC offset in hours (`UTC+14`). */
export declare const PEAK_RULE_TZ_MAX = 14;
/** Inclusive minimum custom peak multiplier relative to base rates. */
export declare const PEAK_RULE_MULTIPLIER_MIN = 0.01;
/** Inclusive maximum custom peak multiplier relative to base rates. */
export declare const PEAK_RULE_MULTIPLIER_MAX = 20;
/** Hard cap on rule count to keep config files and lookups bounded. */
export declare const PEAK_RULE_MAX_COUNT = 64;
/** Quick preset peak multipliers offered inside the collapsed advanced section. */
export declare const PEAK_RULE_MULTIPLIER_PRESETS: readonly [0.5, 1.5, 2];
/** Common UTC offset choices offered in the peak-rule editor dropdown. */
export declare const PEAK_RULE_COMMON_TZ_OFFSETS: readonly [-12, -8, -7, -6, -5, -4, -3, 0, 1, 2, 3, 5.5, 7, 8, 9, 9.5, 10, 12];
/** True when `value` is a real Gregorian `YYYY-MM-DD` calendar date string. */
export declare function isValidPeakRuleDate(value: unknown): value is string;
/** True when `value` is a finite UTC offset in `[-12, 14]` aligned to 15-minute increments. */
export declare function isValidPeakRuleTzOffset(value: unknown): value is number;
/** True when `value` is a finite peak multiplier within `[0.01, 20]`. */
export declare function isValidPeakRuleMultiplier(value: unknown): value is number;
/** True when `value` is a valid non-zero-length daily peak window (cross-midnight allowed). */
export declare function isValidPeakRuleWindow(value: unknown): value is PeakRuleWindow;
/** Compute the canonical scope key used to reject duplicate `(provider, model)` rules. */
export declare function peakRuleScopeKey(provider?: string, model?: string): string;
/** Scope specificity level: 1 (`provider + model`), 2 (`provider`), 3 (`model`), 4 (`global`). */
export declare function peakRuleScopeLevel(rule: Pick<PeakRuleOverride, 'provider' | 'model'>): 1 | 2 | 3 | 4;
/**
 * Strictly validate a raw `peakRules` configuration value. Rejects unknown keys,
 * duplicate IDs, duplicate `(provider, model)` scopes, invalid dates/offsets/windows,
 * and overlapping `offDays`/`workDays`.
 * @param raw - raw `peakRules` config field after volatile unwrap.
 */
export declare function validatePeakRulesConfig(raw: unknown): void;
/**
 * Expand cross-midnight peak windows (`startMinute > endMinute`) into half-open
 * `[start, end)` intra-day intervals, then sort and merge overlapping/abutting spans.
 */
export declare function expandPeakWindows(windows: readonly PeakRuleWindow[]): RateWindow[];
/**
 * Normalize a raw `peakRules` list into canonical, deterministic form:
 * trims strings, deduplicates/sorts dates and weekdays, omits redundant default
 * fields (`inheritOfficialCalendar: true`, `disabled: false`, empty date arrays),
 * drops invalid or duplicate-scope/id entries defensively.
 */
export declare function normalizePeakRulesConfig(raw?: readonly PeakRuleOverride[] | undefined): PeakRuleOverride[];
/** Semantic comparison of two `peakRules` values (`undefined` and `[]` are equal). */
export declare function peakRulesEqual(a: unknown, b: unknown): boolean;
/** Strict comparison for settings read-after-write verification. */
export declare function peakRulesExactEqual(a: unknown, b: unknown): boolean;
/**
 * Deterministic semantic payload of active (enabled) peak rules for hashing into
 * `PricingContext.fingerprint`. Rule display IDs and disabled rules do not affect
 * billing and are excluded so toggling/renaming IDs never forces unnecessary rebuilds.
 */
export declare function peakRulesFingerprintInput(rules: readonly PeakRuleOverride[] | undefined): unknown[];
/**
 * Resolve the single highest-precedence enabled override matching `(provider, model)`:
 *   1. `provider` + `model`
 *   2. `provider` only
 *   3. `model` only
 *   4. global override
 * Returns `undefined` when no enabled override matches.
 */
export declare function resolvePeakRuleFor(rules: readonly PeakRuleOverride[] | undefined, provider?: string, canonicalModelId?: string, rawModel?: string): PeakRuleOverride | undefined;
/**
 * Derive an effective {@link ModelRates} tree by applying a matched
 * {@link PeakRuleOverride} onto the cloud feed's base `ModelRates`.
 * Never mutates the source `ModelRates`.
 */
export declare function applyPeakRuleToModelRates(baseRates: ModelRates, rule: PeakRuleOverride): ModelRates;
//# sourceMappingURL=peak-rules.d.ts.map