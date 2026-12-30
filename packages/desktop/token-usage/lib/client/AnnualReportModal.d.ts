/**
 * Fullscreen immersive Annual Report modal featuring a 4-card circular fanned
 * deck stage with pointer-drag, side-card click, and keyboard navigation,
 * real-time privacy redaction, and 2x Retina PNG share controls.
 *
 * @module token-usage/client/AnnualReportModal
 */
import { type ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import { type AnnualReportPayload } from '../wire.ts';
export interface AnnualReportModalProps {
    year: number;
    payload: AnnualReportPayload | null;
    loading: boolean;
    refreshing?: boolean | undefined;
    includeExcluded?: boolean | undefined;
    onToggleIncludeExcluded?: (checked: boolean) => void;
    error: string | null;
    onRetry: () => void;
    onClose: () => void;
    onNotice?: (message: string) => void;
    onError?: (message: string) => void;
    t: TranslateNS<'token-usage'>;
}
export declare function AnnualReportModal({ year, payload, loading, refreshing, includeExcluded, onToggleIncludeExcluded, error, onRetry, onClose, onNotice, onError, t, }: AnnualReportModalProps): ReactNode;
//# sourceMappingURL=AnnualReportModal.d.ts.map