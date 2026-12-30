/**
 * Host admission for this plugin's own HTTP routes.
 *
 * From DSH 0.3.0+ onward, `webServer` defaults all routes to `auth: 'required'`,
 * authorizes every request through `webserver/authorize`, and passes the
 * admitted `PeerScope` as the 3rd handler argument `peer`. Routes still restrict
 * access to the owner principal and fail closed with 503 if `peer` is missing,
 * malformed, or aborted.
 *
 * The routes are registered on a fiber that injects BOTH `webServer` and
 * `connection` so a composition without `connection` (headless runs, custom
 * hosts) serves no route instead of mounting unauthenticated routes.
 *
 * @module token-usage/route-admission
 */
import type { IncomingMessage } from 'node:http';
import type { Context } from '@deepseek-ai/cordis';
/** Status a route answers with instead of running its handler, or `undefined` to proceed. */
export type RouteAdmission = (req: IncomingMessage, peer?: unknown) => number | undefined;
/**
 * Validate the host-admitted `peer` handed to a `webServer` route handler.
 * @param peer - the 3rd handler argument supplied by `webServer` (`PeerScope`).
 * @returns `undefined` for an admitted live owner Peer, 401 for an aborted
 * Peer, 403 for a non-owner principal, or 503 when `peer` is missing/malformed.
 */
export declare function peerStatusOf(peer: unknown): number | undefined;
/**
 * Build the per-request admission check consuming the host-admitted `peer`
 * passed as the 3rd argument to `webServer` route handlers.
 * @param _ctx - the route fiber context (retained for symmetry at inject sites).
 * @returns the admission check for those routes.
 */
export declare function connectionAdmissionOf(_ctx: Context): RouteAdmission;
//# sourceMappingURL=route-admission.d.ts.map