/**
 * Browser-safe wire vocabulary of the token-usage plugin: the stats endpoint
 * path and the JSON shapes the web settings page consumes. No runtime imports
 * and no I/O, so the host half (route handler) and the browser half (settings
 * page) share one vocabulary, and the client bundle can inline this module.
 *
 * @module token-usage/wire
 */
/**
 * Normalize a list of excluded-cost provider route keys: drop non-strings and
 * empty strings (`''`), deduplicate, and sort lexicographically while preserving
 * exact route-key characters (whitespace is not trimmed).
 * @param list - optional raw provider route-key list.
 * @returns normalized, deduplicated, lexicographically sorted route keys.
 */
export function normalizeExcludedCostProviders(list) {
    if (!Array.isArray(list) || list.length === 0)
        return [];
    const seen = new Set();
    for (const item of list) {
        if (typeof item === 'string' && item !== '') {
            seen.add(item);
        }
    }
    return [...seen].sort();
}
/**
 * Construct a read-only set of excluded-cost provider route keys from a raw list.
 * @param list - optional raw provider route-key list.
 * @returns normalized set of non-empty provider route keys.
 */
export function excludedCostProviderSet(list) {
    return new Set(normalizeExcludedCostProviders(list));
}
/**
 * Check whether a record/row's provider route key is excluded from cost calculation.
 * Missing or empty (`''`) provider keys always return `false`.
 * @param provider - route key on the record or aggregate cell.
 * @param excluded - normalized set of excluded provider route keys.
 * @returns `true` only when `provider` is non-empty and present in `excluded`.
 */
export function isProviderCostExcluded(provider, excluded) {
    if (provider === undefined || provider === '' || excluded === undefined || excluded.size === 0) {
        return false;
    }
    return excluded.has(provider);
}
/**
 * Compare two excluded-cost provider configurations by their effective normalized
 * sets (deduplicated, sorted, ignoring empty/non-string entries). Treats `undefined`
 * and `[]` as equivalent (no excluded providers), suitable for runtime change
 * detection such as volatile config update checks.
 *
 * Use {@link excludedCostProvidersExactEqual} when persistence read-after-write
 * verification must distinguish `undefined` (unset) from an explicit `[]` override.
 */
export function excludedCostProvidersEqual(a, b) {
    const na = Array.isArray(a) ? normalizeExcludedCostProviders(a) : [];
    const nb = Array.isArray(b) ? normalizeExcludedCostProviders(b) : [];
    if (na.length !== nb.length)
        return false;
    for (let i = 0; i < na.length; i += 1) {
        if (na[i] !== nb[i])
            return false;
    }
    return true;
}
/**
 * Compare two excluded-cost provider values strictly for settings persistence
 * read-after-write verification: `undefined` matches only `undefined` (never `[]`),
 * and arrays must contain only non-empty strings with identical normalized contents.
 */
export function excludedCostProvidersExactEqual(a, b) {
    if (a === undefined || b === undefined)
        return a === b;
    if (!Array.isArray(a) || !Array.isArray(b))
        return false;
    if (a.some(item => typeof item !== 'string' || item === ''))
        return false;
    if (b.some(item => typeof item !== 'string' || item === ''))
        return false;
    return excludedCostProvidersEqual(a, b);
}
/** Inclusive minimum value allowed for a custom provider cost multiplier. */
export const PROVIDER_COST_MULTIPLIER_MIN = 0.001;
/** Inclusive maximum value allowed for a custom provider cost multiplier. */
export const PROVIDER_COST_MULTIPLIER_MAX = 100;
/** Floating-point tolerance when treating a multiplier as equivalent to `1` or equal to another. */
const PROVIDER_COST_MULTIPLIER_EPS = 1e-9;
/** Quick preset multipliers offered in the provider cost settings dialog. */
export const PROVIDER_COST_MULTIPLIER_PRESETS = [0.3, 0.5, 0.8, 1];
/** Return true when `value` is a finite number inside `[0.001, 100]`. */
export function isValidProviderCostMultiplier(value) {
    return typeof value === 'number'
        && Number.isFinite(value)
        && value >= PROVIDER_COST_MULTIPLIER_MIN
        && value <= PROVIDER_COST_MULTIPLIER_MAX;
}
/**
 * Validate a raw `providerCostMultipliers` config field. Rejects non-objects,
 * blank/whitespace-only keys, non-numbers, `NaN`/`Infinity`, and values outside
 * `[0.001, 100]`.
 */
export function validateProviderCostMultipliers(raw) {
    if (raw === undefined)
        return;
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
        throw new Error('TokenUsageConfig: "providerCostMultipliers" must be an object mapping provider route keys to numbers');
    }
    for (const [rawKey, value] of Object.entries(raw)) {
        const key = rawKey.trim();
        if (key === '') {
            throw new Error('TokenUsageConfig: "providerCostMultipliers" keys must be non-empty strings');
        }
        if (!isValidProviderCostMultiplier(value)) {
            throw new Error(`TokenUsageConfig: "providerCostMultipliers[${rawKey}]" must be a finite number within ${String(PROVIDER_COST_MULTIPLIER_MIN)}–${String(PROVIDER_COST_MULTIPLIER_MAX)}`);
        }
    }
}
/**
 * Normalize a provider-cost multiplier record: trim keys, drop blank/invalid
 * entries, omit redundant `1` entries (`|v - 1| < 1e-9`), and sort keys stably.
 */
export function normalizeProviderCostMultipliers(raw) {
    if (raw === undefined || typeof raw !== 'object' || raw === null || Array.isArray(raw))
        return {};
    const deduped = new Map();
    for (const [rawKey, value] of Object.entries(raw)) {
        const key = rawKey.trim();
        if (key === '' || !isValidProviderCostMultiplier(value))
            continue;
        if (Math.abs(value - 1) < PROVIDER_COST_MULTIPLIER_EPS) {
            deduped.delete(key);
            continue;
        }
        deduped.set(key, value);
    }
    const sortedKeys = [...deduped.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const out = {};
    for (const key of sortedKeys) {
        out[key] = deduped.get(key);
    }
    return out;
}
/** Build a read-only lookup map from a raw `providerCostMultipliers` object. */
export function providerCostMultiplierMap(raw) {
    const normalized = normalizeProviderCostMultipliers(raw);
    return new Map(Object.entries(normalized));
}
/**
 * Serialize a multiplier map or record to a sorted plain object, returning
 * `undefined` when empty so wire payloads stay lean when unused.
 */
export function serializeProviderCostMultipliers(source) {
    if (source === undefined)
        return undefined;
    const entries = source instanceof Map ? [...source.entries()] : Object.entries(source);
    const raw = {};
    for (const [k, v] of entries)
        raw[k] = v;
    const normalized = normalizeProviderCostMultipliers(raw);
    return Object.keys(normalized).length > 0 ? normalized : undefined;
}
/**
 * Compare two `providerCostMultipliers` values by their effective normalized
 * maps (omitting redundant `1` entries, sorting keys). Treats `undefined` and
 * `{}` as equivalent.
 */
export function providerCostMultipliersEqual(a, b) {
    const na = normalizeProviderCostMultipliers(a);
    const nb = normalizeProviderCostMultipliers(b);
    const ka = Object.keys(na);
    const kb = Object.keys(nb);
    if (ka.length !== kb.length)
        return false;
    for (let i = 0; i < ka.length; i += 1) {
        const key = ka[i];
        if (key !== kb[i])
            return false;
        if (Math.abs(na[key] - nb[key]) >= PROVIDER_COST_MULTIPLIER_EPS)
            return false;
    }
    return true;
}
/**
 * Strict comparison for persistence read-after-write verification:
 * `undefined` matches only `undefined`, and every entry must be valid.
 */
export function providerCostMultipliersExactEqual(a, b) {
    if (a === undefined || b === undefined)
        return a === b;
    if (typeof a !== 'object' || a === null || Array.isArray(a))
        return false;
    if (typeof b !== 'object' || b === null || Array.isArray(b))
        return false;
    for (const [k, v] of Object.entries(a)) {
        if (k.trim() === '' || !isValidProviderCostMultiplier(v))
            return false;
    }
    for (const [k, v] of Object.entries(b)) {
        if (k.trim() === '' || !isValidProviderCostMultiplier(v))
            return false;
    }
    return providerCostMultipliersEqual(a, b);
}
/**
 * Resolve the effective billing multiplier for one provider route key.
 * Exclusion always takes precedence (`0`), then a valid custom multiplier,
 * otherwise `1`.
 */
export function resolveProviderCostMultiplier(provider, excluded, multipliers) {
    if (isProviderCostExcluded(provider, excluded))
        return 0;
    if (provider === undefined || provider === '' || multipliers === undefined || multipliers.size === 0) {
        return 1;
    }
    const value = multipliers.get(provider);
    if (value !== undefined && isValidProviderCostMultiplier(value)) {
        return value;
    }
    return 1;
}
/** Format a cost multiplier without trailing zeroes (e.g. `0.5`, `1.25`, `0.333`). */
export function formatCostMultiplier(value) {
    if (!Number.isFinite(value))
        return '1';
    return Number(value.toFixed(3)).toString();
}
/** The stats endpoint path, served by the host half's webServer route. */
export const STATS_PATH = '/token-usage/stats';
/** The CSV export endpoint path, served by the host half's webServer route. */
export const EXPORT_PATH = '/token-usage/export';
/** The annual report JSON endpoint path, served by the host half's webServer route. */
export const ANNUAL_REPORT_PATH = '/token-usage/annual-report';
/** The range bill-share snapshot endpoint path, served by the host half's webServer route. */
export const BILL_SHARE_PATH = '/token-usage/bill-share';
/** Maximum inclusive day span accepted by {@link BILL_SHARE_PATH}. */
export const BILL_SHARE_MAX_DAYS = 366;
/** Export dimensions accepted by {@link EXPORT_PATH}. */
export const EXPORT_KINDS = ['daily', 'project', 'model', 'session', 'provider', 'records'];
/** Whether a value is one of {@link EXPORT_KINDS}. */
export function isExportKind(value) {
    return EXPORT_KINDS.includes(value);
}
/** The pricing-overview endpoint path: the full cloud-mirror model list,
 * filter-free by design — the overview is not a filtered usage view. */
export const PRICING_PATH = '/token-usage/pricing';
export const PRICING_SYNC_PATH = '/token-usage/pricing-sync';
export const ASSOCIATIONS_PATH = '/token-usage/pricing-associations';
export const CUSTOM_PRICING_PATH = '/token-usage/custom-pricing';
/** Query key carrying the scope's root session id. */
export const ROOT_PARAM = 'root';
/** Query key carrying the scope kind; omitted means `self`. */
export const SCOPE_PARAM = 'scope';
/** Lifecycle modes the host's `subagent/catalog` (v0–v3) and
 * `subagent/descriptor` state for a child. `external` only ever comes from a
 * catalog entry: an external child runs elsewhere and has no local session,
 * hence no descriptor of its own. */
export const SUBAGENT_MODES = ['one-shot', 'continuable', 'external'];
/** Whether a value is one of {@link SUBAGENT_MODES} (the tolerant read every
 * duck-typed catalog / descriptor field goes through). */
export function isSubagentMode(value) {
    return SUBAGENT_MODES.includes(value);
}
/** Encode one repeated query key (`sessionId=a&sessionId=b`). Empty list yields ''. */
export function encodeRepeatedParam(key, values) {
    return values.map(value => `${key}=${encodeURIComponent(value)}`).join('&');
}
/**
 * Parse every occurrence of `key` off a URL or `URLSearchParams`, dropping
 * blanks and duplicates, preserving first-seen order.
 */
export function decodeRepeatedParam(source, key) {
    const params = source instanceof URL ? source.searchParams : source;
    const seen = new Set();
    const out = [];
    for (const value of params.getAll(key)) {
        if (value === '' || seen.has(value))
            continue;
        seen.add(value);
        out.push(value);
    }
    return out;
}
/** Encode child groups as repeated `childId=<id>[,member…]` parameters. */
export function encodeChildGroups(groups) {
    return groups
        .filter(group => group.length > 0 && group[0] !== '')
        .map(group => `childId=${encodeURIComponent(group.join(','))}`)
        .join('&');
}
/** Parse `childId=` groups; the first comma-separated token is the row id. */
export function decodeChildGroups(source) {
    const params = source instanceof URL ? source.searchParams : source;
    const seen = new Set();
    const out = [];
    for (const value of params.getAll('childId')) {
        if (value === '')
            continue;
        const sessionIds = value.split(',').filter(id => id !== '');
        const id = sessionIds[0];
        if (id === undefined || seen.has(id))
            continue;
        seen.add(id);
        out.push({ id, sessionIds });
    }
    return out;
}
/**
 * Build the stats query string (including the leading `?`, or '' when
 * unconstrained). A `root` request describes a RANGE RULE: the host expands
 * `scope` from its session-metadata lineage index, so the URL never grows
 * with the number of subagents — a subtree of 150+ sessions used to push the
 * request line past Node's 16 KiB header limit (HTTP 431). `scope=self` is
 * the default and is omitted from the wire.
 *
 * The explicit `sessionIds` / `childGroups` form is retained for legacy
 * callers (older browser bundles, hand-written URLs and tests); new client
 * code must use `root`, and the two forms are mutually exclusive.
 * `fields: 'full'` is omitted — that is the default the settings page hits.
 */
export function encodeStatsQuery(options) {
    const parts = [];
    if (options.root !== undefined && options.root !== '') {
        parts.push(`${ROOT_PARAM}=${encodeURIComponent(options.root)}`);
        if (options.scope === 'subtree')
            parts.push(`${SCOPE_PARAM}=subtree`);
    }
    else {
        // Legacy explicit-id form. Never produced by the browser half.
        if (options.sessionIds !== undefined && options.sessionIds.length > 0) {
            parts.push(encodeRepeatedParam('sessionId', options.sessionIds));
        }
        const children = options.childGroups !== undefined ? encodeChildGroups(options.childGroups) : '';
        if (children !== '')
            parts.push(children);
    }
    if (options.fields !== undefined && options.fields !== 'full') {
        parts.push(`fields=${options.fields}`);
    }
    if (options.model !== undefined && options.model !== '') {
        parts.push(`model=${encodeURIComponent(options.model)}`);
    }
    if (options.provider !== undefined && options.provider !== '') {
        parts.push(`provider=${encodeURIComponent(options.provider)}`);
    }
    return parts.length === 0 ? '' : `?${parts.join('&')}`;
}
/**
 * Encode a session-scope id list as a `sessionId=` query fragment pair:
 * every id becomes its own `sessionId=<encoded>` parameter (RFC-style
 * `?a=1&a=2`), so a parent-and-children fetch aggregates the whole subtree
 * in one request. The empty list yields '' (no query string at all).
 * @param ids - the session ids to filter by.
 */
export function encodeSessionScope(ids) {
    return encodeStatsQuery({ sessionIds: ids });
}
/**
 * Parse the `sessionId=` parameters off a URL or a parsed `URLSearchParams`:
 * every occurrence of the key becomes one entry, in URL order (so a parent
 * + children fetch preserves the caller-supplied order). Empty values are
 * dropped (defensive: a `?sessionId=` blank yields no entry) and duplicates
 * are deduped.
 * @param source - the URL or its parsed params.
 * @returns the deduplicated id list.
 */
export function decodeSessionScope(source) {
    return decodeRepeatedParam(source, 'sessionId');
}
/**
 * Parse a scope-rule read off a URL or its parsed params. Returns undefined
 * when no `root` is present — a whole-log read, or a legacy explicit-id read
 * that still carries `sessionId` / `childId` parameters. A missing or
 * unrecognized `scope` means `self`.
 */
export function decodeStatsScope(source) {
    const params = source instanceof URL ? source.searchParams : source;
    const root = params.get(ROOT_PARAM);
    if (root === null || root === '')
        return undefined;
    return { root, scope: params.get(SCOPE_PARAM) === 'subtree' ? 'subtree' : 'self' };
}
/**
 * The quota endpoint path: the input-bar quota button polls this for the
 * current provider's rate-limit / balance snapshot. Served by the host
 * half's quota route; the query carries `?session=<id>` so the host can
 * resolve the provider the ACTIVE session is using.
 */
export const QUOTA_PATH = '/token-usage/quota';
/**
 * The aggregated quota overview endpoint path: serves every configured,
 * adapter-backed provider's quota snapshot in one response for the global
 * Subscriptions tab. Unconfigured and unsupported providers are omitted.
 */
export const QUOTAS_PATH = '/token-usage/quotas';
/**
 * Custom per-provider quota configuration endpoint path (`GET`/`PUT`/`DELETE`).
 * Served by `token-usage-quota`: returns active DSH providers, declarative
 * template metadata, and saved rules (with boolean secret presence flags only —
 * never raw secret values), and persists non-secret rules into settings while
 * routing secrets exclusively to the host's `credentials` service.
 */
export const QUOTA_CUSTOM_CONFIG_PATH = '/token-usage/quota/custom';
/**
 * Custom per-provider quota live connectivity test endpoint (`POST`).
 * Evaluates draft or stored credentials on the host without persisting secrets
 * or polluting the quota cache, returning normalized windows or a friendly error.
 */
export const QUOTA_CUSTOM_TEST_PATH = '/token-usage/quota/custom/test';
/**
 * Zhipu GLM Coding Plan reset-card auto-redeem configuration endpoint (`GET`/`PUT`).
 * Served by `token-usage-quota`: reads and persists the non-secret `{ enabled, before }`
 * knobs under the quota sub-component settings namespace.
 */
export const QUOTA_GLM_AUTO_REDEEM_PATH = '/token-usage/quota/glm-auto-redeem';
/** The migration-progress endpoint path, polled by the browser card. */
export const MIGRATION_PATH = '/token-usage/migration';
/**
 * The directory-guard endpoint path, consulted by the browser card before a
 * staged directory save commits. The settings wire swallows a refused write
 * (the bound scope recovers silently and never rejects), so this route is the
 * one channel that can tell the card WHY a save would not land.
 */
export const DIR_GUARD_PATH = '/token-usage/dir-guard';
/**
 * The full-sync endpoint path: the card's manual "scan again" affordance.
 * `POST` starts one full scan over every session log (the same scan the
 * one-shot startup sync ran on first install — list + read + dedupe), and
 * `GET` returns the live progress. The scan is fire-and-forget on the host
 * side, so the card polls while it runs.
 */
export const FULL_SYNC_PATH = '/token-usage/full-sync';
/** Smallest streaming sample count a performance figures cell trusts; below
 * it the row still shows its mean speed but annotated 「样本不足」. */
export const MIN_PERF_SAMPLES = 5;
/** True when any rule dimension exists beyond the flat base rates. */
export function hasRateRules(rates) {
    return rates.contextTiers.length > 0 || rates.dailySlots.length > 0 || rates.timeRules.length > 0;
}
/** True when any node of the model (root, context tier, or time rule) defines
 * at least one peak/off-peak daily slot. */
export function hasDailySlots(rates) {
    if (rates.dailySlots.length > 0)
        return true;
    if (rates.contextTiers.some(tier => (tier.dailySlots?.length ?? 0) > 0))
        return true;
    return rates.timeRules.some(rule => (rule.dailySlots?.length ?? 0) > 0
        || (rule.contextTiers?.some(tier => (tier.dailySlots?.length ?? 0) > 0) ?? false));
}
/**
 * Default timezone offset (hours from UTC) for daily peak/off-peak windows:
 * UTC+8 (Asia/Shanghai / Beijing time). This plugin consumes RMB cloud feeds
 * whose daily slot schedules (e.g. DeepSeek V4 weekday peak hours) are
 * defined in Beijing time rather than the host machine's local clock.
 */
export const SLOT_TZ_OFFSET_HOURS = 8;
/** The minute-of-day (0..1439) of a Unix-seconds timestamp under a fixed UTC
 * offset in hours. */
export function localMinuteOfDay(epochSeconds, tzOffsetHours = SLOT_TZ_OFFSET_HOURS) {
    const local = epochSeconds + tzOffsetHours * 3600;
    const secondOfDay = ((local % 86400) + 86400) % 86400;
    return Math.floor(secondOfDay / 60);
}
/** The ISO weekday (1=Monday … 7=Sunday) of a Unix-seconds timestamp under a
 * fixed UTC offset in hours: 1970-01-01 was a Thursday, so local day 0 maps to 4. */
export function localWeekday(epochSeconds, tzOffsetHours = SLOT_TZ_OFFSET_HOURS) {
    const localDay = Math.floor((epochSeconds + tzOffsetHours * 3600) / 86400);
    return (((localDay + 3) % 7) + 7) % 7 + 1;
}
/** Format a UTC-offset integer day number (days since 1970-01-01) as `YYYY-MM-DD`. */
export function dayKeyFromLocalDayNumber(localDay) {
    const dt = new Date(localDay * 86_400_000);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    return `${String(y).padStart(4, '0')}-${m}-${d}`;
}
/** The `YYYY-MM-DD` calendar date of a Unix-seconds timestamp under a fixed UTC
 * offset in hours (defaults to {@link SLOT_TZ_OFFSET_HOURS}, UTC+8). */
export function localDayKey(epochSeconds, tzOffsetHours = SLOT_TZ_OFFSET_HOURS) {
    const localDay = Math.floor((epochSeconds + tzOffsetHours * 3600) / 86400);
    return dayKeyFromLocalDayNumber(localDay);
}
/** Whether a daily peak slot applies on a calendar date (`offDays` > `workDays` > `daysOfWeek`). */
export function slotAppliesOnDay(slot, dayKey, weekday) {
    if (slot.offDays !== undefined && slot.offDays.length > 0 && slot.offDays.includes(dayKey))
        return false;
    if (slot.workDays !== undefined && slot.workDays.length > 0 && slot.workDays.includes(dayKey))
        return true;
    const days = slot.daysOfWeek;
    return days === undefined || days.length === 0 || days.includes(weekday);
}
/** Resolve the effective UTC offset (hours) of one slot, falling back to `fallback`. */
export function slotTzOffsetHours(slot, fallback = SLOT_TZ_OFFSET_HOURS) {
    const value = slot?.tzOffsetHours;
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}
/** Format a UTC offset in hours as `UTC+8`, `UTC+0`, `UTC-5`, `UTC+5:30`. */
export function formatUtcOffset(tzOffsetHours = SLOT_TZ_OFFSET_HOURS) {
    const safe = Number.isFinite(tzOffsetHours) ? tzOffsetHours : SLOT_TZ_OFFSET_HOURS;
    const sign = safe >= 0 ? '+' : '-';
    const totalMinutes = Math.round(Math.abs(safe) * 60);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return minutes === 0
        ? `UTC${sign}${String(hours)}`
        : `UTC${sign}${String(hours)}:${String(minutes).padStart(2, '0')}`;
}
/** Whether any slot in `slots` applies on the UTC+offset calendar day containing `epochSeconds`. */
export function scheduleAppliesOnEpochDay(slots, epochSeconds, tzOffsetHours = SLOT_TZ_OFFSET_HOURS) {
    if (slots.length === 0)
        return false;
    for (const slot of slots) {
        const tz = slotTzOffsetHours(slot, tzOffsetHours);
        const dayKey = localDayKey(epochSeconds, tz);
        const weekday = localWeekday(epochSeconds, tz);
        if (slot.windows.some(w => w.inheritedFromPreviousDay !== true) && slotAppliesOnDay(slot, dayKey, weekday)) {
            return true;
        }
        if (slot.windows.some(w => w.inheritedFromPreviousDay === true)) {
            const prevEpoch = epochSeconds - 86400;
            if (slotAppliesOnDay(slot, localDayKey(prevEpoch, tz), localWeekday(prevEpoch, tz))) {
                return true;
            }
        }
    }
    return false;
}
/**
 * The first peak slot that applies to the timestamp — its windows contain the
 * offset-adjusted minute and its date filter (`offDays` > `workDays` > `daysOfWeek`,
 * absent = every day) allows the matching calendar day; -1 when off-peak. Slots
 * skipped on the date check do not stop the search, so a weekend or public holiday
 * inside a weekday-only window still bills off-peak. Each slot honors its own
 * `tzOffsetHours` when set, falling back to `tzOffsetHours` (UTC+8).
 * @param slots - candidate peak slots on the resolved rate node.
 * @param epochSeconds - request or wall-clock Unix seconds.
 * @param tzOffsetHours - default UTC offset in hours (defaults to {@link SLOT_TZ_OFFSET_HOURS}).
 * @returns matching slot index, or -1 when off-peak.
 */
export function matchingDailySlot(slots, epochSeconds, tzOffsetHours = SLOT_TZ_OFFSET_HOURS) {
    if (slots === undefined || slots.length === 0)
        return -1;
    let cachedTz;
    let minute = 0;
    let weekday = 1;
    let dayKey = '';
    let prevWeekday = 1;
    let prevDayKey = '';
    for (let index = 0; index < slots.length; index++) {
        const slot = slots[index];
        const tz = slotTzOffsetHours(slot, tzOffsetHours);
        if (cachedTz !== tz) {
            cachedTz = tz;
            minute = localMinuteOfDay(epochSeconds, tz);
            weekday = localWeekday(epochSeconds, tz);
            dayKey = localDayKey(epochSeconds, tz);
            const prevEpoch = epochSeconds - 86400;
            prevWeekday = localWeekday(prevEpoch, tz);
            prevDayKey = localDayKey(prevEpoch, tz);
        }
        let todayAllowed;
        let prevDayAllowed;
        for (const window of slot.windows) {
            if (window.startMinute > minute || minute >= window.endMinute)
                continue;
            if (window.inheritedFromPreviousDay === true) {
                if (prevDayAllowed === undefined)
                    prevDayAllowed = slotAppliesOnDay(slot, prevDayKey, prevWeekday);
                if (prevDayAllowed)
                    return index;
            }
            else {
                if (todayAllowed === undefined)
                    todayAllowed = slotAppliesOnDay(slot, dayKey, weekday);
                if (todayAllowed)
                    return index;
            }
        }
    }
    return -1;
}
/**
 * Derive the peak-to-off-peak price multiplier (e.g. `2` for 2× peak) from
 * one peak slot's rates relative to its node's off-peak base rates. Returns
 * `undefined` when rates are equal, discounted, or incomparable.
 */
export function peakMultiplierOf(slotRates, baseRates) {
    const ratios = [];
    if (baseRates.inputPerMillion > 0 && slotRates.inputPerMillion > 0) {
        ratios.push(slotRates.inputPerMillion / baseRates.inputPerMillion);
    }
    if (baseRates.outputPerMillion > 0 && slotRates.outputPerMillion > 0) {
        ratios.push(slotRates.outputPerMillion / baseRates.outputPerMillion);
    }
    if (ratios.length === 0)
        return undefined;
    const first = Math.round(ratios[0] * 10) / 10;
    if (first <= 1)
        return undefined;
    const aligned = ratios.every(r => Math.abs(r - ratios[0]) < 0.05);
    const chosen = aligned ? first : Math.round(Math.max(...ratios) * 10) / 10;
    return chosen > 1 ? chosen : undefined;
}
/**
 * Extract the active peak-pricing schedule of `rules` at `nowMs`. Follows the
 * same time-rule containment check as the pricing resolver and returns
 * `undefined` when no daily peak slots exist on the active node.
 */
export function activePeakScheduleOf(model, rules, nowMs, provider) {
    if (rules.base === undefined)
        return undefined;
    const sec = Math.floor(nowMs / 1000);
    let base = rules.base;
    let slots = rules.dailySlots ?? [];
    let tiers = rules.contextTiers ?? [];
    for (const rule of rules.timeRules ?? []) {
        if (rule.startTime <= sec && sec <= rule.endTime) {
            base = rule.rates;
            slots = rule.dailySlots ?? [];
            tiers = rule.contextTiers ?? [];
            break;
        }
    }
    if (slots.length === 0) {
        const tierWithSlots = tiers.find(tier => (tier.dailySlots?.length ?? 0) > 0);
        if (tierWithSlots !== undefined && tierWithSlots.dailySlots !== undefined) {
            base = tierWithSlots.rates;
            slots = tierWithSlots.dailySlots;
        }
    }
    if (slots.length === 0)
        return undefined;
    const tzOffsetHours = slots[0]?.tzOffsetHours;
    return {
        model,
        ...(provider !== undefined && provider !== '' ? { provider } : {}),
        ...(tzOffsetHours !== undefined ? { tzOffsetHours } : {}),
        base,
        slots: [...slots],
    };
}
/**
 * Expand `slots` into sorted, merged epoch-ms spans intersecting `[startMs, endMs)`.
 * Each slot uses its own `tzOffsetHours` (falling back to `tzOffsetHours`, default UTC+8),
 * so callers in any host timezone and charts mixing different rule timezones merge cleanly.
 */
export function peakWindowsInEpochSpan(slots, startMs, endMs, tzOffsetHours = SLOT_TZ_OFFSET_HOURS) {
    if (slots.length === 0 || !Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
        return [];
    }
    const raw = [];
    for (const slot of slots) {
        const tz = slotTzOffsetHours(slot, tzOffsetHours);
        const offsetSec = tz * 3600;
        const startDay = Math.floor((Math.floor(startMs / 1000) + offsetSec) / 86400);
        const endDay = Math.floor((Math.ceil(endMs / 1000) + offsetSec) / 86400);
        for (let day = startDay; day <= endDay; day++) {
            const weekday = (((day + 3) % 7) + 7) % 7 + 1;
            const dayKey = dayKeyFromLocalDayNumber(day);
            const prevDay = day - 1;
            const prevWeekday = (((prevDay + 3) % 7) + 7) % 7 + 1;
            const prevDayKey = dayKeyFromLocalDayNumber(prevDay);
            let todayAllowed;
            let prevDayAllowed;
            for (const win of slot.windows) {
                if (win.endMinute <= win.startMinute)
                    continue;
                if (win.inheritedFromPreviousDay === true) {
                    if (prevDayAllowed === undefined)
                        prevDayAllowed = slotAppliesOnDay(slot, prevDayKey, prevWeekday);
                    if (!prevDayAllowed)
                        continue;
                }
                else {
                    if (todayAllowed === undefined)
                        todayAllowed = slotAppliesOnDay(slot, dayKey, weekday);
                    if (!todayAllowed)
                        continue;
                }
                const winStartMs = (day * 86400 + win.startMinute * 60 - offsetSec) * 1000;
                const winEndMs = (day * 86400 + win.endMinute * 60 - offsetSec) * 1000;
                const s = Math.max(startMs, winStartMs);
                const e = Math.min(endMs, winEndMs);
                if (e > s)
                    raw.push({ startMs: s, endMs: e });
            }
        }
    }
    if (raw.length <= 1)
        return raw;
    raw.sort((left, right) => left.startMs - right.startMs || left.endMs - right.endMs);
    const merged = [raw[0]];
    for (let i = 1; i < raw.length; i++) {
        const next = raw[i];
        const prev = merged[merged.length - 1];
        if (next.startMs <= prev.endMs) {
            if (next.endMs > prev.endMs)
                prev.endMs = next.endMs;
        }
        else {
            merged.push({ ...next });
        }
    }
    return merged;
}
/**
 * Project peak slots onto one host-local calendar day (`YYYY-MM-DD`) as
 * fractional minute intervals in `[0, 1440]`. Aligns 24-hour trend chart peak
 * bands across all host timezones (and DST).
 */
export function peakWindowsOnLocalDay(slots, localDayKey, tzOffsetHours = SLOT_TZ_OFFSET_HOURS) {
    if (slots.length === 0)
        return [];
    const parts = localDayKey.split('-').map(Number);
    if (parts.length !== 3 || parts.some(n => !Number.isFinite(n)))
        return [];
    const dayStartMs = new Date(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0).getTime();
    const dayEndMs = new Date(parts[0], parts[1] - 1, parts[2] + 1, 0, 0, 0, 0).getTime();
    const span = dayEndMs - dayStartMs;
    if (!Number.isFinite(span) || span <= 0)
        return [];
    return peakWindowsInEpochSpan(slots, dayStartMs, dayEndMs, tzOffsetHours).map(item => ({
        startMinute: Math.max(0, Math.min(1440, ((item.startMs - dayStartMs) / span) * 1440)),
        endMinute: Math.max(0, Math.min(1440, ((item.endMs - dayStartMs) / span) * 1440)),
    })).filter(win => win.endMinute > win.startMinute);
}
/**
 * Evaluate the live peak/off-peak state and next transition of `schedule` at
 * `nowMs`. Scans up to 15 days ahead so weekend and extended holiday breaks
 * (e.g. 9-day Spring Festival) resolve cleanly to the next peak start.
 */
export function peakScheduleStatus(schedule, nowMs, tzOffsetHours) {
    const defaultTz = tzOffsetHours ?? schedule.tzOffsetHours ?? slotTzOffsetHours(schedule.slots[0], SLOT_TZ_OFFSET_HOURS);
    const horizonEnd = nowMs + 15 * 86_400_000;
    const spans = peakWindowsInEpochSpan(schedule.slots, nowMs - 86_400_000, horizonEnd, defaultTz);
    const activeSpan = spans.find(span => span.startMs <= nowMs && nowMs < span.endMs);
    const slotIndex = matchingDailySlot(schedule.slots, Math.floor(nowMs / 1000), defaultTz);
    if (activeSpan !== undefined) {
        const slot = slotIndex >= 0 ? schedule.slots[slotIndex] : schedule.slots[0];
        const activeTz = slotTzOffsetHours(slot, defaultTz);
        const multiplier = slot !== undefined ? peakMultiplierOf(slot.rates, schedule.base) : undefined;
        const transition = activeSpan.endMs < horizonEnd
            ? {
                atMs: activeSpan.endMs,
                toPeak: false,
                minuteOfDay: localMinuteOfDay(Math.floor(activeSpan.endMs / 1000), activeTz),
                weekday: localWeekday(Math.floor(activeSpan.endMs / 1000), activeTz),
                deltaMs: Math.max(0, activeSpan.endMs - nowMs),
            }
            : undefined;
        return {
            isPeak: true,
            slotIndex,
            ...(multiplier !== undefined ? { multiplier } : {}),
            ...(transition !== undefined ? { nextTransition: transition } : {}),
        };
    }
    const nextSpan = spans.find(span => span.startMs > nowMs);
    const nextSlotIdx = nextSpan !== undefined
        ? matchingDailySlot(schedule.slots, Math.floor(nextSpan.startMs / 1000), defaultTz)
        : -1;
    const nextSlot = nextSlotIdx >= 0 ? schedule.slots[nextSlotIdx] : schedule.slots[0];
    const nextTz = slotTzOffsetHours(nextSlot, defaultTz);
    const multiplier = nextSlot !== undefined ? peakMultiplierOf(nextSlot.rates, schedule.base) : undefined;
    const transition = nextSpan !== undefined
        ? {
            atMs: nextSpan.startMs,
            toPeak: true,
            minuteOfDay: localMinuteOfDay(Math.floor(nextSpan.startMs / 1000), nextTz),
            weekday: localWeekday(Math.floor(nextSpan.startMs / 1000), nextTz),
            deltaMs: Math.max(0, nextSpan.startMs - nowMs),
        }
        : undefined;
    return {
        isPeak: false,
        slotIndex: -1,
        ...(multiplier !== undefined ? { multiplier } : {}),
        ...(transition !== undefined ? { nextTransition: transition } : {}),
    };
}
/** The neutral key of an unpriced model's rows. */
export const UNPRICED_KEY = { ruleStart: 0, ruleEnd: 0, tier: 0, slot: -1 };
/** Whether a key is the neutral unpriced one. */
export function isUnpricedKey(key) {
    return key.ruleStart === 0 && key.ruleEnd === 0 && key.tier === 0 && key.slot === -1;
}
/**
 * The RMB-per-USD rate used for display conversion when the cloud feed's
 * envelope does not carry a usable `usdExchangeRate` (older mirrors). The
 * feed owns the number; this is only the stand-in until it lands.
 */
export const DEFAULT_USD_EXCHANGE_RATE = 7;
/** Default ratio (`spent / limit`) at which a budget period enters `warn`. */
export const BUDGET_WARN_RATIO_DEFAULT = 0.8;
/** Lower bound (inclusive) of configurable budget warning ratios. */
export const BUDGET_WARN_RATIO_MIN = 0.5;
/** Upper bound (inclusive) of configurable budget warning ratios. */
export const BUDGET_WARN_RATIO_MAX = 0.99;
/** Machine-routable LlmFailure code emitted when the budget hard block trips. */
export const BUDGET_EXCEEDED_CODE = 'BUDGET_EXCEEDED';
/** Supported advance notice options (minutes) before a peak window opens. */
export const PEAK_ALERT_LEAD_OPTIONS = [5, 10, 15];
/** Default advance notice lead time (minutes) before entering peak pricing. */
export const PEAK_ALERT_LEAD_DEFAULT = 10;
/** Default resolved proactive alert configuration (non-intrusive by default). */
export const DEFAULT_ALERTS_CONFIG = {
    enabled: true,
    inAppToast: true,
    osNotification: false,
    peak: {
        enabled: true,
        leadMinutes: PEAK_ALERT_LEAD_DEFAULT,
        notifyOffPeak: true,
    },
    budget: {
        enabled: true,
    },
    contextAnomaly: {
        enabled: true,
    },
};
/**
 * The display currency a mirror region implies: `overseas` (GitHub) shows
 * USD, `domestic` (Gitee) and the unset default show CNY. Only the region
 * pick decides — an explicit `pricingUrl` never changes the display.
 * @param region - the effective `pricingRegion` (undefined when unset).
 * @returns the display currency of the stats page.
 */
export function currencyOfRegion(region) {
    return region === 'overseas' ? 'USD' : 'CNY';
}
/** Sentinel query value representing records without a provider route key. */
export const MISSING_PROVIDER_KEY = '__missing__';
/** Token cutoffs partitioning tool result outputs into the four attribution histogram buckets. */
export const TOOL_ATTRIBUTION_BUCKET_LIMITS = [2_000, 8_000, 20_000];
/** Upper bound of distinct tools persisted per session inside {@link PersistedSessionToolAttribution.tools}. */
export const MAX_PERSISTED_TOOL_ATTRIBUTIONS = 30;
/** Upper bound of distinct local calendar days persisted inside {@link PersistedSessionToolAttribution.byDay}. */
export const MAX_PERSISTED_TOOL_ATTRIBUTION_DAYS = 90;
/** Upper bound of high-cost calls or associated sessions kept per tool/source attribution entry. */
export const MAX_TOOL_ATTRIBUTION_TOP_REFS = 3;
/** Upper bound on contiguous `(model, provider)` segments persisted per session. */
export const MAX_PERSISTED_MODEL_TRAIL_SEGMENTS = 16;
/** Whether a persisted session context health summary carries a reliable
 * monetary avoidable-waste figure in a known currency (or legacy Step 1 scalar). */
export function hasReliableContextLoss(ch) {
    return ch !== undefined
        && ch.pricingReliable !== false
        && ch.currency !== null
        && ch.avoidableWaste !== null;
}
/**
 * Deterministic 4-tier sort for session rows under `sort === 'loss'`:
 * 1. Scanned priced sessions with positive extra overhead (`avoidableWaste > 0`),
 *    grouped with `displayCurrency` first when multiple currencies coexist,
 *    descending by `avoidableWaste`.
 * 2. Scanned unpriced (or zero-amount) abnormal (`warn` / `critical`) sessions,
 *    descending by severity (`critical > warn`), then `oldToolRatio`, then
 *    `effectivePressure`.
 * 3. Remaining scanned healthy sessions (descending by `lastTime`).
 * 4. Unscanned sessions pinned at the bottom (descending by `lastTime`).
 */
export function sortSessionRowsByLoss(rows, displayCurrency) {
    const tierOf = (row) => {
        const ch = row.contextHealth;
        if (ch === undefined)
            return 3;
        if (hasReliableContextLoss(ch) && (ch.avoidableWaste ?? 0) > 0)
            return 0;
        if (ch.healthLevel !== 'ok')
            return 1;
        return 2;
    };
    const severityOf = (ch) => ch?.healthLevel === 'critical' ? 2 : ch?.healthLevel === 'warn' ? 1 : 0;
    return [...rows].sort((left, right) => {
        const tierDiff = tierOf(left) - tierOf(right);
        if (tierDiff !== 0)
            return tierDiff;
        const tier = tierOf(left);
        const lch = left.contextHealth;
        const rch = right.contextHealth;
        if (tier === 0 && lch !== undefined && rch !== undefined) {
            const lCur = lch.currency ?? displayCurrency;
            const rCur = rch.currency ?? displayCurrency;
            if (lCur !== rCur) {
                if (lCur === displayCurrency)
                    return -1;
                if (rCur === displayCurrency)
                    return 1;
            }
            const lossDiff = (rch.avoidableWaste ?? 0) - (lch.avoidableWaste ?? 0);
            if (lossDiff !== 0)
                return lossDiff;
        }
        if (tier === 1 && lch !== undefined && rch !== undefined) {
            const sevDiff = severityOf(rch) - severityOf(lch);
            if (sevDiff !== 0)
                return sevDiff;
            const rotDiff = (rch.oldToolRatio ?? -1) - (lch.oldToolRatio ?? -1);
            if (rotDiff !== 0)
                return rotDiff;
            const pressureDiff = rch.effectivePressure - lch.effectivePressure;
            if (pressureDiff !== 0)
                return pressureDiff;
        }
        return right.lastTime - left.lastTime || (left.sessionId < right.sessionId ? -1 : 1);
    });
}
/**
 * 会话用量页「最新请求 / 实时请求」区的请求池默认上限。池包含顶部最新一条
 * 与下方最多 19 条历史；上限只约束展示，从不截断日志、汇总或趋势。
 */
export const REQUEST_POOL_LIMIT = 20;
/** 插件配置允许设置的请求池上限下界与上界（闭区间）。 */
export const REQUEST_POOL_LIMIT_MIN = 1;
export const REQUEST_POOL_LIMIT_MAX = 1000;
/**
 * 将请求池上限解析为合法整数，缺失或越界时回退到默认值 {@link REQUEST_POOL_LIMIT}。
 * @param value - 来自配置或参数的可选数值。
 * @returns 落在 `[1, 1000]` 内的整数上限。
 */
export function resolveRequestPoolLimit(value) {
    if (typeof value !== 'number' || !Number.isInteger(value))
        return REQUEST_POOL_LIMIT;
    if (value < REQUEST_POOL_LIMIT_MIN || value > REQUEST_POOL_LIMIT_MAX)
        return REQUEST_POOL_LIMIT;
    return value;
}
// ---------------------------------------------------------------------------
// Zhipu GLM Coding Plan reset cards & expiring auto-redeem
// ---------------------------------------------------------------------------
/** Allowed lead-time keys for GLM reset-card auto-redeem. */
export const GLM_AUTO_REDEEM_BEFORE_KEYS = ['5m', '1h', '6h', '24h', '72h'];
/** Default lead-time key for GLM reset-card auto-redeem (`5m`). */
export const GLM_AUTO_REDEEM_DEFAULT_BEFORE = '5m';
/** Lead-time durations (ms) indexed by {@link GlmAutoRedeemBefore}. */
export const GLM_AUTO_REDEEM_BEFORE_MS = {
    '5m': 5 * 60_000,
    '1h': 60 * 60_000,
    '6h': 6 * 60 * 60_000,
    '24h': 24 * 60 * 60_000,
    '72h': 72 * 60 * 60_000,
};
/** Default GLM reset-card auto-redeem settings (disabled by default). */
export const DEFAULT_GLM_AUTO_REDEEM_CONFIG = {
    enabled: false,
    before: GLM_AUTO_REDEEM_DEFAULT_BEFORE,
};
/** Whether a value is one of {@link GLM_AUTO_REDEEM_BEFORE_KEYS}. */
export function isGlmAutoRedeemBefore(value) {
    return typeof value === 'string' && GLM_AUTO_REDEEM_BEFORE_KEYS.includes(value);
}
/** Normalize raw GLM auto-redeem settings onto safe defaults (`enabled: false, before: '5m'`). */
export function normalizeGlmAutoRedeemConfig(raw) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
        return { ...DEFAULT_GLM_AUTO_REDEEM_CONFIG };
    }
    const obj = raw;
    return {
        enabled: obj['enabled'] === true,
        before: isGlmAutoRedeemBefore(obj['before']) ? obj['before'] : GLM_AUTO_REDEEM_DEFAULT_BEFORE,
    };
}
/** The windows of a payload, empty for every non-ok variant — the helper
 * the panel reuses for the trigger icon's color. */
export function quotaWindowsOf(payload) {
    return payload.status === 'ok' ? payload.windows : [];
}
/**
 * Apply privacy redaction flags (`anonProject`, `hideCost`) deterministically
 * without mutating the source {@link AnnualReportPayload}.
 */
export function applyAnnualReportPrivacy(payload, privacy) {
    const { anonProject, hideCost } = privacy;
    if (!anonProject && !hideCost && !payload.privacy.anonProject && !payload.privacy.hideCost) {
        return payload;
    }
    const projectMap = new Map();
    const anonymizeProject = (name) => {
        if (!anonProject || name === '')
            return name;
        let mapped = projectMap.get(name);
        if (mapped === undefined) {
            mapped = `Project #${String(projectMap.size + 1)}`;
            projectMap.set(name, mapped);
        }
        return mapped;
    };
    // Reserve Project #1 for the annual top project so it stays stable across cards.
    const topProjectName = payload.workflow.topProject?.name ?? '';
    if (anonProject && topProjectName !== '')
        anonymizeProject(topProjectName);
    const redactPeak = (peak) => {
        if (peak === null)
            return null;
        return hideCost ? { ...peak, cost: 0 } : peak;
    };
    return {
        ...payload,
        privacy: { anonProject, hideCost },
        overview: {
            ...payload.overview,
            billedCost: hideCost ? 0 : payload.overview.billedCost,
            referenceCost: hideCost ? 0 : payload.overview.referenceCost,
            heatmap: hideCost
                ? payload.overview.heatmap.map(day => ({ ...day, cost: 0 }))
                : payload.overview.heatmap,
        },
        habits: {
            ...payload.habits,
            topModels: hideCost
                ? payload.habits.topModels.map(row => ({ ...row, cost: 0 }))
                : payload.habits.topModels,
        },
        spend: {
            ...payload.spend,
            peakSpendDay: redactPeak(payload.spend.peakSpendDay),
            cacheSavedCost: hideCost ? 0 : payload.spend.cacheSavedCost,
            offPeakSavedCost: hideCost ? 0 : payload.spend.offPeakSavedCost,
        },
        workflow: {
            ...payload.workflow,
            peakUsageDay: redactPeak(payload.workflow.peakUsageDay),
            peakSwarmSession: payload.workflow.peakSwarmSession === null
                ? null
                : {
                    ...payload.workflow.peakSwarmSession,
                    rootSessionId: anonProject ? 'session-redacted' : payload.workflow.peakSwarmSession.rootSessionId,
                    project: anonymizeProject(payload.workflow.peakSwarmSession.project),
                },
            topProject: payload.workflow.topProject === null
                ? null
                : {
                    ...payload.workflow.topProject,
                    name: anonymizeProject(payload.workflow.topProject.name),
                },
        },
    };
}
/**
 * Apply the bill-share privacy switches without mutating the source snapshot:
 * `anonProject` maps the top project to `Project #1`; `hideCost` zeroes every
 * money field while keeping ratios and token counts intact.
 */
export function applyBillSharePrivacy(summary, privacy) {
    const { anonProject, hideCost } = privacy;
    if (!anonProject
        && !hideCost
        && !summary.privacy.anonProject
        && !summary.privacy.hideCost) {
        return summary;
    }
    const zero = (value) => (hideCost ? 0 : value);
    const topProject = summary.topProject === null
        ? null
        : {
            ...summary.topProject,
            name: anonProject && summary.topProject.name !== '' ? 'Project #1' : summary.topProject.name,
        };
    return {
        ...summary,
        privacy: { anonProject, hideCost },
        totalCost: zero(summary.totalCost),
        previousCost: summary.previousCost === null ? null : zero(summary.previousCost),
        cacheSavedCost: zero(summary.cacheSavedCost),
        offPeakSavedCost: zero(summary.offPeakSavedCost),
        models: summary.models.map(row => ({ ...row, cost: zero(row.cost) })),
        topModels: summary.topModels.map(row => ({ ...row, cost: zero(row.cost) })),
        otherModels: { ...summary.otherModels, cost: zero(summary.otherModels.cost) },
        topProject,
        daily: summary.daily.map(row => ({ ...row, cost: zero(row.cost) })),
        peakDay: summary.peakDay === null ? null : { ...summary.peakDay, cost: zero(summary.peakDay.cost) },
    };
}
/** HTTP path serving the host-side plugin update check snapshot. */
export const UPDATE_CHECK_PATH = '/token-usage/update-check';
//# sourceMappingURL=wire.js.map