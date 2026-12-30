/**
 * The bill-share panel's three rolling presets plus the custom range, all
 * resolved from one local `YYYY-MM-DD` "today" key so the tabs, the fetch
 * URL and the card label agree without reading the clock in several places.
 *
 * @module token-usage/client/bill-share-ranges
 */
/** The share panel's range choices, in display order. */
export declare const BILL_SHARE_RANGE_IDS: readonly ["today", "7d", "30d", "custom"];
/** One of {@link BILL_SHARE_RANGE_IDS}. */
export type BillShareRangeId = typeof BILL_SHARE_RANGE_IDS[number];
/** Resolved custom-range input plus the initially selected tab. */
export interface BillShareRangeSelection {
    rangeId: BillShareRangeId;
    customFrom: string;
    customTo: string;
}
/** Shift a `YYYY-MM-DD` day key by whole days (UTC arithmetic avoids DST). */
export declare function shiftBillShareDay(day: string, deltaDays: number): string;
/** Whether a string is a real Gregorian `YYYY-MM-DD` day key. */
export declare function isBillShareDay(value: string): boolean;
/** Inclusive day count of a valid, ordered range; 0 when inverted or invalid. */
export declare function billShareDays(from: string, to: string): number;
/** Concrete bounds for one of the three rolling presets. */
export declare function billSharePresetRange(id: Exclude<BillShareRangeId, 'custom'>, today: string): {
    from: string;
    to: string;
};
/**
 * Pick the opening tab from the exporter's current date filter: a matching
 * rolling preset wins, any other concrete range opens as custom, and an
 * unbounded page filter falls back to the demo's seven-day default.
 */
export declare function initialBillShareSelection(from: string, to: string, today: string): BillShareRangeSelection;
/** `12.01 — 12.15`; keeps both years only when the range crosses a year boundary. */
export declare function compactBillShareRange(from: string, to: string): string;
/** The compact date pair shown inside a range tab: `12.01 — 12.15` (no year). */
export declare function shortBillShareRange(from: string, to: string): string;
//# sourceMappingURL=bill-share-ranges.d.ts.map