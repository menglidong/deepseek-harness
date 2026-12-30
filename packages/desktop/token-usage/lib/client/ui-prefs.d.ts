/**
 * Frontend UI preference persistence with two-tier caching:
 * 1. Module-level in-memory cache guarantees preferences survive dialog
 *    close/reopen and view switches within a single WebView lifetime even when
 *    `localStorage` is disabled or the desktop host randomises origins.
 * 2. Versioned `localStorage` (`dsh-token-usage:ui-prefs:v1`) persists across
 *    restarts whenever the host keeps a stable origin.
 *
 * All fields are validated against strict allowlists on read and write;
 * corrupt or legacy payloads silently fall back to defaults.
 *
 * @module token-usage/client/ui-prefs
 */
export declare const UI_PREFS_STORAGE_KEY = "dsh-token-usage:ui-prefs:v1";
export type DatePreset = '1d' | 'yesterday' | 'thisWeek' | '7d' | 'lastWeek' | '30d' | 'thisMonth' | 'lastMonth' | 'all' | 'custom';
export type DetailModePref = 'project' | 'model' | 'session' | 'provider' | 'aux';
export type PageViewPref = 'usage' | 'context' | 'quota';
export type TokenCostSort = 'tokens' | 'cost';
/** Performance-view speed metric: `total` includes the first-token wait
 * (overall effective speed, the default); `decode` is the decode-only mean. */
export type ModelPerfSpeedMode = 'total' | 'decode';
export type SessionSortPref = 'tokens' | 'cost' | 'recent' | 'loss';
export type TrendModePref = 'interval' | 'cumulative' | 'heatmap';
export type QuotaIntervalSec = 0 | 30 | 60 | 300 | 900;
export interface CustomDateRange {
    from: string;
    to: string;
}
export interface UiPrefs {
    datePreset: DatePreset;
    customRange?: CustomDateRange | undefined;
    detailMode: DetailModePref;
    pageView: PageViewPref;
    projectSort: TokenCostSort;
    modelSort: TokenCostSort;
    modelPerfView: boolean;
    modelPerfSpeedMode: ModelPerfSpeedMode;
    providerSort: TokenCostSort;
    sessionSort: SessionSortPref;
    trendMode: TrendModePref;
    quotaIntervalSec: QuotaIntervalSec;
}
export declare const DEFAULT_UI_PREFS: Readonly<UiPrefs>;
/** Validate and normalise an untrusted preference payload into a safe {@link UiPrefs}. */
export declare function sanitizeUiPrefs(raw: unknown): UiPrefs;
/** Load persisted UI preferences, falling back to memory cache or defaults. */
export declare function loadUiPrefs(): UiPrefs;
/** Merge a partial preference update into both the memory cache and `localStorage`. */
export declare function updateUiPrefs(patch: Partial<UiPrefs>): UiPrefs;
/**
 * Reset the in-memory preference cache (and optionally `localStorage`).
 * Intended for unit tests to isolate runs or simulate a fresh WebView launch.
 */
export declare function clearUiPrefsCache(clearStorage?: boolean): void;
//# sourceMappingURL=ui-prefs.d.ts.map