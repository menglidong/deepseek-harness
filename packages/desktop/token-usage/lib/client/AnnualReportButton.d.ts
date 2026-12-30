/**
 * Capsule trigger button for the seasonal Annual Usage Report modal/drawer.
 *
 * Uses the DSH neutral container vocabulary with a miniature gauge emblem,
 * subtle hover lift, and an optional emerald unseen indicator dot.
 *
 * @module token-usage/client/AnnualReportButton
 */
export interface AnnualReportButtonProps {
    year: number;
    label: string;
    tooltip?: string | undefined;
    unseen?: boolean | undefined;
    loading?: boolean | undefined;
    onClick: () => void;
}
/**
 * Render the annual report launcher button matching DSH's neutral toolbar style.
 */
export declare function AnnualReportButton({ year, label, tooltip, unseen, loading, onClick, }: AnnualReportButtonProps): import("react").JSX.Element;
//# sourceMappingURL=AnnualReportButton.d.ts.map