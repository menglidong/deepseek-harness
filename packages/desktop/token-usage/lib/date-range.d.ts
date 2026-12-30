/**
 * Shared local calendar day-key and quick-range helpers reused by both the
 * browser dashboard (`src/client/day.ts`) and the read-only `token_usage_stats`
 * agent tool (`src/agent-tool.ts`) so natural week/month boundaries never drift.
 *
 * Pure and browser-safe (no Node built-in imports).
 *
 * @module token-usage/date-range
 */
/** Inclusive local `YYYY-MM-DD` date range. */
export interface LocalDayRange {
    from: string;
    to: string;
}
/** Local `YYYY-MM-DD` key of a date, matching the host's day-file convention. */
export declare function dayKeyOf(date: Date): string;
/** Local day key of today shifted by whole days (test seam on `now`). */
export declare function shiftedDayKey(deltaDays: number, now?: () => Date): string;
/** Local `[yesterday, yesterday]` inclusive day range (test seam on `now`). */
export declare function yesterdayRange(now?: () => Date): LocalDayRange;
/** Local month-to-date `[YYYY-MM-01, today]` inclusive day range (test seam on `now`). */
export declare function monthToDateRange(now?: () => Date): LocalDayRange;
/** Local week-to-date `[this Monday, today]` inclusive day range (test seam on `now`). */
export declare function weekToDateRange(now?: () => Date): LocalDayRange;
/** Local previous calendar week `[last Monday, last Sunday]` inclusive day range (test seam on `now`). */
export declare function lastWeekRange(now?: () => Date): LocalDayRange;
/** Local previous calendar month `[prev-YYYY-MM-01, prev-YYYY-MM-last]` inclusive day range (test seam on `now`). */
export declare function lastMonthRange(now?: () => Date): LocalDayRange;
//# sourceMappingURL=date-range.d.ts.map