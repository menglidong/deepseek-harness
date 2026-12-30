/**
 * Minimalist 2-line bottom-right Toast portal (`document.body`) for proactive
 * DeepSeek peak/off-peak transitions and spending budget crossing alerts.
 *
 * Mounts via `shell.overlay` so alerts surface across conversation, home,
 * usage dashboard, and settings views, while using `createPortal(..., body)`
 * to escape `will-change` / overflow clipping and dynamically clear the
 * bottom composer card when present.
 *
 * @module token-usage/client/ProactiveAlertToast
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { ActiveProactiveToast, ProactiveAlertsController } from './proactive-alerts-controller.ts';
/** Pure presentational Toast stack rendered into `document.body`. */
export declare function ProactiveAlertToastStack({ toasts, onClose, onMuteToday, onAction, onPause, onResume, t, }: {
    readonly toasts: readonly ActiveProactiveToast[];
    readonly onClose: (uid: number) => void;
    readonly onMuteToday: (item: ActiveProactiveToast) => void;
    readonly onAction: (uid: number) => void;
    readonly onPause: (uid: number) => void;
    readonly onResume: (uid: number) => void;
    readonly t: TranslateNS<'token-usage'>;
}): ReactNode;
/**
 * Shell overlay host registered into `shell.overlay`: starts proactive alert
 * monitoring while mounted and renders active toasts into `document.body`.
 */
export declare function ProactiveAlertHost({ controller, t, }: {
    readonly controller: ProactiveAlertsController;
    readonly t: TranslateNS<'token-usage'>;
}): ReactNode;
//# sourceMappingURL=ProactiveAlertToast.d.ts.map