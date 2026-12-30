/**
 * Annual usage report availability window and seen-state persistence helpers.
 *
 * The annual report entry is active every year from December 1 through
 * January 10 (local time), targeting the calendar year in December and the
 * previous year in early January. LocalStorage overrides allow manual preview
 * or suppression for QA without touching production schedules.
 *
 * @module token-usage/client/annual-window
 */
export declare const ANNUAL_PREVIEW_STORAGE_KEY = "dsh-token-usage:annual-preview";
export declare const ANNUAL_SEEN_STORAGE_PREFIX = "dsh-token-usage:annual-seen:";
export interface AnnualWindowState {
    /** 当前是否处于年度报告展示窗口（或命中本地预览键） */
    active: boolean;
    /** 统计目标年份（12月为当年，1月1–10日为上一年；未激活时为 null） */
    year: number | null;
    /** 是否因本地调试预览键激活 */
    preview: boolean;
}
/**
 * Determine whether the annual report entry should be displayed for the given
 * local date and optional storage override.
 */
export declare function resolveAnnualWindow(now?: Date, storage?: Pick<Storage, 'getItem'> | null): AnnualWindowState;
/**
 * Return whether the annual report for `year` has already been marked seen.
 */
export declare function isAnnualReportSeen(year: number, storage?: Pick<Storage, 'getItem'> | null): boolean;
/**
 * Persist that the user has opened the annual report for `year`.
 */
export declare function markAnnualReportSeen(year: number, storage?: Pick<Storage, 'setItem'> | null): void;
//# sourceMappingURL=annual-window.d.ts.map