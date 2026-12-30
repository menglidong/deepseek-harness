/**
 * Two-step self-update header badge for `@laoyuehanni/dsh-token-usage`.
 *
 * State machine:
 * - hidden: no strictly newer candidate version (or check still pending / failed silently)
 * - fallback: newer version exists, but host lacks pluginManager APIs or bundle is not
 *   installed from a registry (renders static `vX · Update in Plugins` hint, no update button)
 * - idle: `vX available` compact badge button
 * - confirm: first click switches to `Confirm update to vX` with cancel button, blur & Escape dismiss
 * - updating: second click calls host `updateBundle(name, targetVersion)` with a 3-minute
 *   no-response timeout guard so a host reload/restart never leaves an infinite spinner
 * - success: persistent reload/restart notice
 * - error: persistent readable failure reason with one-click retry
 *
 * @module token-usage/client/UpdateBadge
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { UpdateCheckPayload } from '../wire.ts';
import { type PluginUpdater } from './update-client.ts';
/** Default 3-minute timeout guard for `updateBundle` calls. */
export declare const UPDATE_TIMEOUT_MS = 180000;
export interface UpdateBadgeProps {
    /** Locale translator bound to the `token-usage` namespace. */
    t: TranslateNS<'token-usage'>;
    /** Host plugin manager updater bridge; when omitted, degrades to Plugins-page hint. */
    updater?: PluginUpdater | undefined;
    /** Optional update-check loader override (defaults to `fetchUpdateCheck`). */
    checkUpdate?: ((signal?: AbortSignal, options?: {
        readonly refresh?: boolean;
    }) => Promise<UpdateCheckPayload | null>) | undefined;
    /** Timeout guard (ms) while awaiting `updateBundle`; defaults to 3 minutes. */
    timeoutMs?: number | undefined;
}
/**
 * Compact header badge displaying available updates with two-step confirmation
 * and graceful degradation when the host cannot self-update the bundle.
 */
export declare function UpdateBadge({ t, updater, checkUpdate, timeoutMs, }: UpdateBadgeProps): ReactNode;
//# sourceMappingURL=UpdateBadge.d.ts.map