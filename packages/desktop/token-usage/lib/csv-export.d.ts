/**
 * Pure RFC 4180 + OWASP formula-injection-safe CSV serializers for the six
 * token-usage export views. Zero Node I/O.
 *
 * @module token-usage/csv-export
 */
import { type ProviderNameIndex } from './provider-label.ts';
import type { UsageRecord } from './usage-record.ts';
import { type CostedModelRow, type CostedProviderRow, type DisplayCurrency, type ExportKind, type ExportLang, type ProjectUsageRow, type SessionUsageRow, type UsageDayRow } from './wire.ts';
/** UTF-8 BOM prefix so Excel opens exported CSVs without mojibake. */
export declare const UTF8_BOM = "\uFEFF";
/** Maximum row count included in a single `records` CSV export. */
export declare const MAX_EXPORT_RECORDS = 50000;
/** Shared currency, readiness, and language context for CSV exporters. */
export interface CsvExportContext {
    lang: ExportLang;
    currency: DisplayCurrency;
    usdExchangeRate: number;
    costReady: boolean;
}
/** One resolved record entry handed to {@link exportRecordsCsv}. */
export interface ExportRecordEntry {
    record: UsageRecord;
    project: string;
    sessionTitle: string;
    model: string;
    providerName: string;
    /** `true` = peak, `false` = off-peak, `undefined` = unpriced or flat-rate. */
    isPeak: boolean | undefined;
    /** Billed cost in RMB (`undefined` when pricing is not ready). */
    costRmb: number | undefined;
    /** True when the record's provider is excluded from cost billing. */
    costExcluded?: boolean;
}
/**
 * Neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r` at
 * start, or `=`, `+`, `-`, `@` after leading whitespace) and apply RFC 4180
 * quoting when the cell contains commas, double quotes, CR, or LF.
 * @param raw - raw text value.
 * @returns RFC 4180 CSV cell text.
 */
export declare function escapeCsvTextCell(raw: string): string;
/**
 * Format a numeric CSV cell as plain ASCII digits (no thousands separator, no
 * currency symbol, no formula prefix). Absent or non-finite values yield `''`.
 * @param value - numeric value, or `undefined`.
 * @param decimals - optional fixed decimal places.
 * @returns plain numeric string or empty string.
 */
export declare function formatCsvNumberCell(value: number | undefined, decimals?: number): string;
/**
 * Format epoch milliseconds in host local time as `YYYY-MM-DD HH:mm:ss`
 * without relying on `toLocaleString`.
 * @param ms - epoch milliseconds.
 * @returns local timestamp string, or `''` for non-finite input.
 */
export declare function formatLocalTimestamp(ms: number): string;
/**
 * Build a safe ASCII download filename for one CSV export.
 * @param kind - export dimension.
 * @param from - optional inclusive start date (`YYYY-MM-DD`).
 * @param to - optional inclusive end date (`YYYY-MM-DD`).
 * @returns ASCII filename ending in `.csv`.
 */
export declare function buildExportFilename(kind: ExportKind, from?: string, to?: string): string;
/**
 * Serialize per-day usage rows to a UTF-8 BOM CSV document.
 * @param rows - costed day rows.
 * @param ctx - export language, currency, FX rate, and cost readiness.
 * @returns complete CSV document string.
 */
export declare function exportDailyCsv(rows: readonly UsageDayRow[], ctx: CsvExportContext): string;
/**
 * Serialize per-project usage rows to a UTF-8 BOM CSV document.
 * @param rows - aggregated project rows.
 * @param ctx - export language, currency, FX rate, and cost readiness.
 * @returns complete CSV document string.
 */
export declare function exportProjectCsv(rows: readonly ProjectUsageRow[], ctx: CsvExportContext): string;
/**
 * Serialize per-model usage rows to a UTF-8 BOM CSV document.
 * @param rows - costed model rows.
 * @param ctx - export language, currency, FX rate, and cost readiness.
 * @returns complete CSV document string.
 */
export declare function exportModelCsv(rows: readonly CostedModelRow[], ctx: CsvExportContext): string;
/**
 * Serialize full subtree-folded session rows (without Top-N truncation) to a
 * UTF-8 BOM CSV document.
 * @param rows - complete session rows.
 * @param ctx - export language, currency, FX rate, and cost readiness.
 * @returns complete CSV document string.
 */
export declare function exportSessionCsv(rows: readonly SessionUsageRow[], ctx: CsvExportContext): string;
/**
 * Serialize per-provider usage rows to a UTF-8 BOM CSV document.
 * @param rows - costed provider rows.
 * @param ctx - export options plus optional display-name map.
 * @returns complete CSV document string.
 */
export declare function exportProviderCsv(rows: readonly CostedProviderRow[], ctx: CsvExportContext & {
    providerNames?: Readonly<ProviderNameIndex>;
}): string;
/**
 * Serialize raw usage records to a UTF-8 BOM CSV document, sorted ascending by
 * event time and capped to the latest {@link MAX_EXPORT_RECORDS} rows.
 * @param entries - resolved record entries.
 * @param ctx - export language, currency, FX rate, and cost readiness.
 * @returns CSV document string and truncation flag.
 */
export declare function exportRecordsCsv(entries: readonly ExportRecordEntry[], ctx: CsvExportContext): {
    csv: string;
    truncated: boolean;
};
//# sourceMappingURL=csv-export.d.ts.map