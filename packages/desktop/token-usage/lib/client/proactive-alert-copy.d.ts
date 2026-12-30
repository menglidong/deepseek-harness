/**
 * Bilingual 2-line copy formatter for proactive peak/off-peak and spending
 * budget alerts, shared between in-app Toast cards and background Web
 * Notifications.
 *
 * @module token-usage/client/proactive-alert-copy
 */
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import { type ProactiveAlertCandidate } from '../alerts.ts';
/** Formatted minimal 2-line alert copy ready for UI or OS notification. */
export interface FormattedProactiveAlert {
    readonly title: string;
    readonly meta: string;
    readonly actionLabel?: string;
}
/**
 * Format one structured alert candidate using the active plugin locale.
 * Keeps copy strictly minimal (one-line factual title + short numeric/window
 * metric + optional actionable budget link).
 */
export declare function formatProactiveAlertCopy(alert: ProactiveAlertCandidate, t: TranslateNS<'token-usage'>): FormattedProactiveAlert;
//# sourceMappingURL=proactive-alert-copy.d.ts.map