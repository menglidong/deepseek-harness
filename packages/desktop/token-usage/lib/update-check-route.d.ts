/**
 * Read-only HTTP route for host-side plugin update checks:
 * `GET /token-usage/update-check`.
 *
 * Returns minimal version/channel metadata computed from cached npm dist-tags.
 * Any network/registry error degrades silently in the checker so this route
 * never disrupts the main usage dashboard.
 *
 * @module token-usage/update-check-route
 */
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver';
import { type LoggerLike } from './log.ts';
import type { RouteAdmission } from './route-admission.ts';
import type { UpdateChecker } from './update-check.ts';
export { UPDATE_CHECK_PATH } from './wire.ts';
/** Options for {@link createUpdateCheckRoute}. */
export interface UpdateCheckRouteOptions {
    /** Host admission check; omitted leaves the same-origin guard alone. */
    admission?: RouteAdmission;
    /** Diagnostic logger; defaults to console. */
    logger?: LoggerLike;
}
/**
 * Build the read-only update-check route at {@link UPDATE_CHECK_PATH}.
 */
export declare function createUpdateCheckRoute(check: UpdateChecker, options?: UpdateCheckRouteOptions): WebRoute;
//# sourceMappingURL=update-check-route.d.ts.map