/**
 * The bill-share panel's three rolling presets plus the custom range, all
 * resolved from one local `YYYY-MM-DD` "today" key so the tabs, the fetch
 * URL and the card label agree without reading the clock in several places.
 *
 * @module token-usage/client/bill-share-ranges
 */
/** The share panel's range choices, in display order. */
export const BILL_SHARE_RANGE_IDS = ['today', '7d', '30d', 'custom'];
function pad2(value) {
    return String(value).padStart(2, '0');
}
/** Shift a `YYYY-MM-DD` day key by whole days (UTC arithmetic avoids DST). */
export function shiftBillShareDay(day, deltaDays) {
    const [year, month, date] = day.split('-').map(Number);
    const dt = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, (date ?? 1) + deltaDays));
    return `${String(dt.getUTCFullYear()).padStart(4, '0')}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}
/** Whether a string is a real Gregorian `YYYY-MM-DD` day key. */
export function isBillShareDay(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(value))
        return false;
    const [year, month, date] = value.split('-').map(Number);
    if (year === undefined || month === undefined || date === undefined)
        return false;
    const dt = new Date(Date.UTC(year, month - 1, date));
    return dt.getUTCFullYear() === year && dt.getUTCMonth() + 1 === month && dt.getUTCDate() === date;
}
/** Inclusive day count of a valid, ordered range; 0 when inverted or invalid. */
export function billShareDays(from, to) {
    if (!isBillShareDay(from) || !isBillShareDay(to) || from > to)
        return 0;
    const [fy, fm, fd] = from.split('-').map(Number);
    const [ty, tm, td] = to.split('-').map(Number);
    return Math.round((Date.UTC(ty ?? 0, (tm ?? 1) - 1, td ?? 1) - Date.UTC(fy ?? 0, (fm ?? 1) - 1, fd ?? 1)) / 86_400_000) + 1;
}
/** Concrete bounds for one of the three rolling presets. */
export function billSharePresetRange(id, today) {
    const days = id === 'today' ? 1 : id === '7d' ? 7 : 30;
    return { from: shiftBillShareDay(today, -(days - 1)), to: today };
}
/**
 * Pick the opening tab from the exporter's current date filter: a matching
 * rolling preset wins, any other concrete range opens as custom, and an
 * unbounded page filter falls back to the demo's seven-day default.
 */
export function initialBillShareSelection(from, to, today) {
    for (const id of ['today', '7d', '30d']) {
        const range = billSharePresetRange(id, today);
        if (from === range.from && to === range.to) {
            return { rangeId: id, customFrom: from, customTo: to };
        }
    }
    if (billShareDays(from, to) > 0) {
        return { rangeId: 'custom', customFrom: from, customTo: to };
    }
    const fallback = billSharePresetRange('7d', today);
    return { rangeId: '7d', customFrom: fallback.from, customTo: fallback.to };
}
/** `12.01 — 12.15`; keeps both years only when the range crosses a year boundary. */
export function compactBillShareRange(from, to) {
    if (from === to)
        return from.replaceAll('-', '.');
    const left = from.replaceAll('-', '.');
    const right = from.slice(0, 4) === to.slice(0, 4)
        ? to.slice(5).replaceAll('-', '.')
        : to.replaceAll('-', '.');
    return `${left} — ${right}`;
}
/** The compact date pair shown inside a range tab: `12.01 — 12.15` (no year). */
export function shortBillShareRange(from, to) {
    const fmt = (day) => day.slice(5).replace('-', '.');
    return from === to ? fmt(from) : `${fmt(from)} — ${fmt(to)}`;
}
//# sourceMappingURL=bill-share-ranges.js.map