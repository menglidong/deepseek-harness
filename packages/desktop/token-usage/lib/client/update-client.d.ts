/**
 * Browser client for host-side update checks (`GET /token-usage/update-check`)
 * and DSH host `pluginManager` self-update adapter.
 *
 * @module token-usage/client/update-client
 */
import { type UpdateCheckPayload } from '../wire.ts';
/** Package name managed by the DSH host plugin manager. */
export declare const PLUGIN_BUNDLE_NAME = "@laoyuehanni/dsh-token-usage";
/** Capability verdict from probing the DSH host plugin manager. */
export type PluginUpdateCapability = {
    readonly canSelfUpdate: true;
} | {
    readonly canSelfUpdate: false;
    readonly reason: 'unsupported-host' | 'non-registry-source';
};
/** Normalized outcome of one `updateBundle` invocation. */
export type PluginUpdateOutcome = {
    readonly ok: true;
    readonly restartRequired: boolean;
} | {
    readonly ok: false;
    readonly error: string;
};
/** Minimal self-update bridge injected into the header badge component. */
export interface PluginUpdater {
    /** Probe whether the running host + install source supports in-plugin updates. */
    probe(): Promise<PluginUpdateCapability>;
    /** Invoke the host plugin manager to update to an exact target version. */
    update(targetVersion: string): Promise<PluginUpdateOutcome>;
    /** Optional subscription fired when host pluginManager availability changes asynchronously. */
    subscribe?(listener: () => void): () => void;
}
interface RemoteErrorLike {
    readonly code?: unknown;
    readonly message?: unknown;
}
type RemoteResultLike<T> = {
    readonly ok: true;
    readonly value: T;
} | {
    readonly ok: false;
    readonly error?: RemoteErrorLike | undefined;
};
interface BundleInfoLike {
    readonly name?: unknown;
    readonly installed?: unknown;
    readonly source?: unknown;
    readonly update?: unknown;
    readonly readOnlyReason?: unknown;
}
interface ChangeResultLike {
    readonly application?: unknown;
    readonly error?: {
        readonly code?: unknown;
        readonly diagnostic?: unknown;
    } | undefined;
    readonly packageResult?: {
        readonly kind?: unknown;
        readonly timedOut?: unknown;
    } | undefined;
}
interface PluginUpdateResultLike {
    readonly result?: ChangeResultLike | undefined;
}
export interface PluginManagerRemoteLike {
    listBundles?: (options?: {
        readonly names?: readonly string[];
    }) => Promise<RemoteResultLike<readonly BundleInfoLike[]>>;
    updateBundle?: (name: string, version: string, options?: Record<string, unknown>) => Promise<RemoteResultLike<PluginUpdateResultLike>>;
}
/**
 * Decode an `UpdateCheckPayload` from unknown JSON. Returns `null` on malformed input.
 */
export declare function decodeUpdateCheckPayload(raw: unknown): UpdateCheckPayload | null;
/**
 * Fetch the cached update-check snapshot from the Host route.
 * Never throws: older hosts (404), network failures, or malformed responses
 * silently resolve to `null` so the main dashboard is unaffected.
 */
export declare function fetchUpdateCheck(signal?: AbortSignal, options?: {
    readonly refresh?: boolean;
}): Promise<UpdateCheckPayload | null>;
/**
 * Detect whether a `BundleInfo.source` string points to a local path / dev link
 * rather than a registry spec.
 */
export declare function isLocalInstallSource(source: unknown): boolean;
export interface HostPluginUpdaterOptions {
    /** Bundle package name; defaults to `@laoyuehanni/dsh-token-usage`. */
    bundleName?: string | undefined;
    /** Optional getter for a `remote.pluginManager` service acquired via `ctx.inject(['remote.pluginManager'])`. */
    getPluginManager?: (() => PluginManagerRemoteLike | undefined) | undefined;
    /** Optional subscription notified when `remote.pluginManager` attaches/detaches. */
    subscribe?: ((listener: () => void) => () => void) | undefined;
}
/**
 * Create a DSH host `pluginManager` adapter from a client context.
 * Probes `listBundles` / `updateBundle` availability and install source, and
 * passes all 3 positional arguments (`name`, exact `version`, `{}`) required by
 * DSH's `typert` client proxy for `pluginManager/updateBundle`.
 */
export declare function createHostPluginUpdater(ctx: unknown, optionsOrBundleName?: string | HostPluginUpdaterOptions): PluginUpdater;
export {};
//# sourceMappingURL=update-client.d.ts.map