/**
 * Host-side dual-track npm update checker for `@laoyuehanni/dsh-token-usage`.
 *
 * Follows the repository's single-trunk linear release model:
 * - Stable (`latest`) installs compare ONLY against `dist-tags.latest` and
 *   never surface prerelease (`alpha` / `next`) candidates.
 * - `alpha` installs compare both `dist-tags.alpha` and `dist-tags.latest` and
 *   pick the strictly higher semver candidate, protecting alpha users from
 *   tag inversion after an alpha line graduates to stable.
 * - `next` (e.g. `-rc.N` / `-beta.N`) installs similarly compare `dist-tags.next`
 *   and `dist-tags.latest` and pick the strictly higher semver candidate.
 * - Downgrades are never suggested (`candidate <= current` yields `null`).
 *
 * Network lookups run in the Host process with in-memory TTL caching, failure
 * backoff throttling, in-flight deduplication, and silent offline fallback.
 *
 * @module token-usage/update-check
 */
import { type LoggerLike } from './log.ts';
import type { ReleaseChannel, UpdateChannelPreference, UpdateCheckPayload } from './wire.ts';
/** Default package name checked against the npm registry. */
export declare const DEFAULT_PACKAGE_NAME = "@laoyuehanni/dsh-token-usage";
/** Default npm registry origin for dist-tags lookup. */
export declare const DEFAULT_NPM_REGISTRY = "https://registry.npmjs.org";
/** Successful check cache TTL (30 minutes). */
export declare const UPDATE_CHECK_CACHE_TTL_MS: number;
/** Failed/offline check throttle window (5 minutes). */
export declare const UPDATE_CHECK_FAILURE_TTL_MS: number;
/** Network timeout for one npm registry dist-tags request (8 seconds). */
export declare const UPDATE_CHECK_FETCH_TIMEOUT_MS = 8000;
/** Parsed SemVer 2.0.0 representation (build metadata ignored in precedence). */
export interface ParsedSemver {
    readonly raw: string;
    readonly major: number;
    readonly minor: number;
    readonly patch: number;
    readonly prerelease: readonly (number | string)[];
}
/**
 * Parse a strict SemVer 2.0.0 version string.
 * Rejects leading `v`, non-numeric core parts, leading zeros on numeric
 * prerelease identifiers, and empty identifiers.
 */
export declare function parseSemver(raw: string): ParsedSemver | null;
/**
 * Compare two parsed SemVer values according to SemVer 2.0.0 precedence rules.
 * Returns `-1` when `a < b`, `0` when `a == b`, and `1` when `a > b`.
 */
export declare function compareSemver(a: ParsedSemver, b: ParsedSemver): -1 | 0 | 1;
/**
 * Infer the release track of an installed package version:
 * - prerelease starting with `alpha` (e.g. `0.5.0-alpha.1`) → `'alpha'`
 * - any other prerelease (e.g. `0.5.0-rc.1`, `0.5.0-beta.2`) → `'next'`
 * - stable release (no prerelease) → `'latest'`
 */
export declare function detectReleaseChannel(version: string): ReleaseChannel;
/** Result of evaluating registry dist-tags against the current installed version. */
export interface CandidateResolution {
    readonly currentChannel: ReleaseChannel;
    readonly candidateVersion: string | null;
    readonly targetChannel: ReleaseChannel | null;
}
/**
 * Resolve the upgrade candidate from npm `dist-tags` for the current version
 * and optional user channel preference:
 * - `'auto'` (default): follow the installed version's track (`latest` compares only
 *   `dist-tags.latest`; `alpha`/`next` compare their track tag against `latest` and
 *   pick the higher semver, with `latest` winning ties).
 * - `'latest'`: compare ONLY `dist-tags.latest` regardless of installed track.
 * - `'alpha'`: compare `dist-tags.alpha` and `dist-tags.latest` and pick the higher
 *   semver regardless of installed track (`latest` wins ties).
 *
 * Returns `candidateVersion: null` whenever no strictly newer candidate exists
 * (downgrades are never suggested under any preference).
 */
export declare function resolveUpdateCandidate(currentVersion: string, distTags: Readonly<Record<string, unknown>>, preference?: UpdateChannelPreference): CandidateResolution;
/** Read this package's own `name` and `version` from the sibling `package.json`. */
export declare function readCurrentPackageIdentity(): {
    readonly name: string;
    readonly version: string;
};
/** Options for {@link createUpdateChecker}. */
export interface UpdateCheckerOptions {
    /** Package name to query; defaults to this package's `package.json` name. */
    packageName?: string;
    /** Currently installed version; defaults to this package's `package.json` version. */
    currentVersion?: string;
    /** npm registry origin; defaults to `https://registry.npmjs.org`. */
    registryOrigin?: string;
    /** In-memory cache TTL for successful lookups (ms). Defaults to 30 minutes. */
    cacheTtlMs?: number;
    /** Throttle window after a failed/offline lookup (ms). Defaults to 5 minutes. */
    failureTtlMs?: number;
    /** Per-request timeout (ms). Defaults to 8 seconds. */
    timeoutMs?: number;
    /** Custom fetch implementation for tests. Defaults to `globalThis.fetch`. */
    fetchFn?: typeof fetch;
    /** Clock function (ms). Defaults to `Date.now`. */
    now?: () => number;
    /** Reads the live user update-channel preference (defaults to `'auto'`). */
    updateChannel?: () => UpdateChannelPreference;
    /** Diagnostic logger; failures are logged at debug/warn level and never thrown. */
    logger?: LoggerLike;
}
/** Optional flags for a single update-check invocation. */
export interface UpdateCheckCallOptions {
    /** When true, bypass an active offline/failure backoff cache entry and probe immediately. */
    forceOnFailure?: boolean;
}
/** Host-side cached update checker function. */
export type UpdateChecker = (options?: UpdateCheckCallOptions) => Promise<UpdateCheckPayload>;
/**
 * Create a cached, throttled, silent-fallback update checker for the Host process.
 */
export declare function createUpdateChecker(options?: UpdateCheckerOptions): UpdateChecker;
//# sourceMappingURL=update-check.d.ts.map