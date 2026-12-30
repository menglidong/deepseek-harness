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
export const UI_PREFS_STORAGE_KEY = 'dsh-token-usage:ui-prefs:v1';
export const DEFAULT_UI_PREFS = {
    datePreset: '1d',
    detailMode: 'project',
    pageView: 'usage',
    projectSort: 'tokens',
    modelSort: 'tokens',
    modelPerfView: false,
    modelPerfSpeedMode: 'total',
    providerSort: 'tokens',
    sessionSort: 'cost',
    trendMode: 'interval',
    quotaIntervalSec: 60,
};
const DATE_PRESETS = new Set(['1d', 'yesterday', 'thisWeek', '7d', 'lastWeek', '30d', 'thisMonth', 'lastMonth', 'all', 'custom']);
const DETAIL_MODES = new Set(['project', 'model', 'session', 'provider', 'aux']);
const PAGE_VIEWS = new Set(['usage', 'context', 'quota']);
const TOKEN_COST_SORTS = new Set(['tokens', 'cost']);
const MODEL_PERF_SPEED_MODES = new Set(['total', 'decode']);
const SESSION_SORTS = new Set(['tokens', 'cost', 'recent', 'loss']);
const TREND_MODES = new Set(['interval', 'cumulative', 'heatmap']);
const QUOTA_INTERVALS = new Set([0, 30, 60, 300, 900]);
const DAY_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
let memoryPrefs = null;
function isDayKeyOrEmpty(value) {
    return typeof value === 'string' && (value === '' || DAY_KEY_PATTERN.test(value));
}
function sanitizeCustomRange(raw) {
    if (typeof raw !== 'object' || raw === null)
        return undefined;
    const record = raw;
    if (!isDayKeyOrEmpty(record['from']) || !isDayKeyOrEmpty(record['to']))
        return undefined;
    if (record['from'] === '' && record['to'] === '')
        return undefined;
    if (record['from'] !== '' && record['to'] !== '' && record['from'] > record['to'])
        return undefined;
    return { from: record['from'], to: record['to'] };
}
function pickFromSet(value, allowed, fallback) {
    return typeof value === typeof fallback && allowed.has(value) ? value : fallback;
}
/** Validate and normalise an untrusted preference payload into a safe {@link UiPrefs}. */
export function sanitizeUiPrefs(raw) {
    if (typeof raw !== 'object' || raw === null) {
        return { ...DEFAULT_UI_PREFS };
    }
    const record = raw;
    let datePreset = pickFromSet(record['datePreset'], DATE_PRESETS, DEFAULT_UI_PREFS.datePreset);
    let customRange;
    if (datePreset === 'custom') {
        customRange = sanitizeCustomRange(record['customRange']);
        if (customRange === undefined) {
            datePreset = DEFAULT_UI_PREFS.datePreset;
        }
    }
    return {
        datePreset,
        ...(customRange !== undefined ? { customRange } : {}),
        detailMode: pickFromSet(record['detailMode'], DETAIL_MODES, DEFAULT_UI_PREFS.detailMode),
        pageView: pickFromSet(record['pageView'], PAGE_VIEWS, DEFAULT_UI_PREFS.pageView),
        projectSort: pickFromSet(record['projectSort'], TOKEN_COST_SORTS, DEFAULT_UI_PREFS.projectSort),
        modelSort: pickFromSet(record['modelSort'], TOKEN_COST_SORTS, DEFAULT_UI_PREFS.modelSort),
        modelPerfView: typeof record['modelPerfView'] === 'boolean' ? record['modelPerfView'] : DEFAULT_UI_PREFS.modelPerfView,
        modelPerfSpeedMode: pickFromSet(record['modelPerfSpeedMode'], MODEL_PERF_SPEED_MODES, DEFAULT_UI_PREFS.modelPerfSpeedMode),
        providerSort: pickFromSet(record['providerSort'], TOKEN_COST_SORTS, DEFAULT_UI_PREFS.providerSort),
        sessionSort: pickFromSet(record['sessionSort'], SESSION_SORTS, DEFAULT_UI_PREFS.sessionSort),
        trendMode: pickFromSet(record['trendMode'], TREND_MODES, DEFAULT_UI_PREFS.trendMode),
        quotaIntervalSec: pickFromSet(record['quotaIntervalSec'], QUOTA_INTERVALS, DEFAULT_UI_PREFS.quotaIntervalSec),
    };
}
function readStorage() {
    if (typeof window === 'undefined')
        return undefined;
    try {
        const raw = window.localStorage.getItem(UI_PREFS_STORAGE_KEY);
        if (raw === null)
            return undefined;
        return JSON.parse(raw);
    }
    catch {
        return undefined;
    }
}
function writeStorage(prefs) {
    if (typeof window === 'undefined')
        return;
    try {
        window.localStorage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(prefs));
    }
    catch {
        // Ignore storage errors (private mode / disabled localStorage / quota full);
        // the module-level memory cache still keeps preferences for this session.
    }
}
function clonePrefs(prefs) {
    return prefs.customRange !== undefined
        ? { ...prefs, customRange: { ...prefs.customRange } }
        : { ...prefs };
}
/** Load persisted UI preferences, falling back to memory cache or defaults. */
export function loadUiPrefs() {
    if (memoryPrefs === null) {
        memoryPrefs = sanitizeUiPrefs(readStorage());
    }
    return clonePrefs(memoryPrefs);
}
/** Merge a partial preference update into both the memory cache and `localStorage`. */
export function updateUiPrefs(patch) {
    const current = loadUiPrefs();
    const next = sanitizeUiPrefs({ ...current, ...patch });
    memoryPrefs = next;
    writeStorage(next);
    return clonePrefs(next);
}
/**
 * Reset the in-memory preference cache (and optionally `localStorage`).
 * Intended for unit tests to isolate runs or simulate a fresh WebView launch.
 */
export function clearUiPrefsCache(clearStorage = true) {
    memoryPrefs = null;
    if (clearStorage && typeof window !== 'undefined') {
        try {
            window.localStorage.removeItem(UI_PREFS_STORAGE_KEY);
        }
        catch {
            // Ignore storage errors in restricted environments.
        }
    }
}
//# sourceMappingURL=ui-prefs.js.map