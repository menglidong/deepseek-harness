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
export const ANNUAL_PREVIEW_STORAGE_KEY = 'dsh-token-usage:annual-preview';
export const ANNUAL_SEEN_STORAGE_PREFIX = 'dsh-token-usage:annual-seen:';
const MIN_PREVIEW_YEAR = 2020;
const MAX_PREVIEW_YEAR = 2100;
const PREVIEW_YEAR_PATTERN = /^\d{4}$/;
function resolveDefaultStorage() {
    try {
        return typeof window !== 'undefined' ? window.localStorage : null;
    }
    catch {
        return null;
    }
}
function safeGetItem(key, storage) {
    try {
        const target = storage !== undefined ? storage : resolveDefaultStorage();
        return target?.getItem(key) ?? null;
    }
    catch {
        return null;
    }
}
function safeSetItem(key, value, storage) {
    try {
        const target = storage !== undefined ? storage : resolveDefaultStorage();
        target?.setItem(key, value);
    }
    catch {
        // Ignore storage failures in restricted or private browsing contexts.
    }
}
function parsePreviewOverride(raw) {
    if (raw === null)
        return null;
    const trimmed = raw.trim();
    if (trimmed === 'off' || trimmed === 'false' || trimmed === '0') {
        return { active: false, year: null, preview: false };
    }
    if (PREVIEW_YEAR_PATTERN.test(trimmed)) {
        const year = Number(trimmed);
        if (year >= MIN_PREVIEW_YEAR && year <= MAX_PREVIEW_YEAR) {
            return { active: true, year, preview: true };
        }
    }
    return null;
}
/**
 * Determine whether the annual report entry should be displayed for the given
 * local date and optional storage override.
 */
export function resolveAnnualWindow(now = new Date(), storage) {
    const override = parsePreviewOverride(safeGetItem(ANNUAL_PREVIEW_STORAGE_KEY, storage));
    if (override !== null) {
        return override;
    }
    const year = now.getFullYear();
    const month = now.getMonth();
    const day = now.getDate();
    if (month === 11) {
        return { active: true, year, preview: false };
    }
    if (month === 0 && day >= 1 && day <= 10) {
        return { active: true, year: year - 1, preview: false };
    }
    return { active: false, year: null, preview: false };
}
/**
 * Return whether the annual report for `year` has already been marked seen.
 */
export function isAnnualReportSeen(year, storage) {
    return safeGetItem(`${ANNUAL_SEEN_STORAGE_PREFIX}${year}`, storage) === '1';
}
/**
 * Persist that the user has opened the annual report for `year`.
 */
export function markAnnualReportSeen(year, storage) {
    safeSetItem(`${ANNUAL_SEEN_STORAGE_PREFIX}${year}`, '1', storage);
}
//# sourceMappingURL=annual-window.js.map