/**
 * Custom per-provider quota configuration manager & host credential storage seam.
 *
 * Non-secret rules (`template`, `enabled`, `params`) live in the
 * `token-usage-quota` settings namespace; sensitive credentials (such as
 * Volcengine AK/SK) are stored exclusively via DSH's `ctx.credentials` record
 * API under `token-usage-quota/<hashed-provider-id>` and are NEVER echoed back
 * to the browser or written into settings.
 *
 * @module token-usage/quota/custom-store
 */
import { type CredentialKey, type CredentialRecord } from '@deepseek-ai/dsh-credentials';
import type { CustomQuotaConfigMap, CustomQuotaConfigPayload, CustomQuotaSaveRequest, CustomQuotaTestPayload, CustomQuotaTestRequest } from '../wire.ts';
/** Secret payload stored inside a `GrantRecord` owned by `token-usage-quota`. */
export interface CustomQuotaSecretPayload {
    template: string;
    secrets: Record<string, string>;
}
/** Narrow structural interface for the host `credentials` record store. */
export interface HostCredentialRecordsLike {
    readRecord?: (key: CredentialKey) => Promise<CredentialRecord | undefined>;
    modifyRecord?: (key: CredentialKey, mutate: (current: CredentialRecord | undefined) => Promise<CredentialRecord | undefined>) => Promise<CredentialRecord | undefined>;
    deleteRecord?: (key: CredentialKey) => Promise<void>;
}
/** Abstracted per-provider secret storage seam for custom quota templates. */
export interface CustomQuotaCredentialStore {
    /** Whether the active host supports durable encrypted/protected secret record writes. */
    readonly writable: boolean;
    /** Read stored secrets for `provider`, or undefined when absent/malformed. */
    read(provider: string): Promise<CustomQuotaSecretPayload | undefined>;
    /** Durably write secrets for `provider`. Throws when `!writable`. */
    write(provider: string, payload: CustomQuotaSecretPayload): Promise<void>;
    /** Thoroughly delete stored secrets for `provider` (no-op if absent). */
    remove(provider: string): Promise<void>;
}
/**
 * Wrap the host's `ctx.credentials` service in a per-provider secret record store.
 * Falls back cleanly to a read-only / unavailable store when older hosts omit
 * `modifyRecord` or `deleteRecord` — secrets are NEVER downgraded to plaintext settings.
 */
export declare function createCustomQuotaCredentialStore(getService: () => HostCredentialRecordsLike | undefined): CustomQuotaCredentialStore;
/** Structured validation/operation error returned by {@link CustomQuotaManager}. */
export declare class CustomQuotaConfigError extends Error {
    readonly status: number;
    readonly code: string;
    constructor(status: number, code: string, message: string);
}
/** One active provider discovered from DSH's model configuration. */
export interface ActiveModelProviderInfo {
    provider: string;
    displayName?: string;
    baseUrl?: string;
    /**
     * True when the route is user-declared / custom-configured (`declared: true`
     * in `llm.listConfigurableProviders()`); `false` for built-in DSH catalog
     * providers, which are shown only when adapted by a registered custom quota
     * template (or already carrying a saved rule).
     */
    declared?: boolean;
}
/** Dependencies injected into {@link CustomQuotaManager}. */
export interface CustomQuotaManagerDeps {
    readRules: () => CustomQuotaConfigMap;
    writeRules: (next: CustomQuotaConfigMap) => Promise<void>;
    isSettingsWritable: () => boolean;
    credentialStore: CustomQuotaCredentialStore;
    listActiveProviders: () => Promise<readonly ActiveModelProviderInfo[]>;
    onRulesChanged?: () => void;
    fetchFn?: typeof fetch;
    now?: () => Date;
}
/**
 * Coordinates custom per-provider quota rules (non-secret settings) and their
 * host-stored secrets (`ctx.credentials`), plus live connectivity testing.
 */
export declare class CustomQuotaManager {
    #private;
    constructor(deps: CustomQuotaManagerDeps);
    /** Current client-safe view of templates, active DSH providers, and saved rules. */
    getConfig(): Promise<CustomQuotaConfigPayload>;
    /**
     * Save or update one provider's custom quota rule and (optionally) its
     * secrets. Secrets write solely to `ctx.credentials`; non-secret settings
     * persist to `token-usage-quota`.
     */
    saveRule(request: CustomQuotaSaveRequest): Promise<CustomQuotaConfigPayload>;
    /**
     * Thoroughly delete a provider's custom quota rule AND permanently remove
     * its stored credential record from `ctx.credentials`.
     */
    deleteRule(rawProvider: string): Promise<CustomQuotaConfigPayload>;
    /**
     * Execute a one-shot connectivity test using draft form values (falling back
     * to stored secrets for any omitted field) without persisting secrets or
     * writing to the quota cache.
     */
    testRule(request: CustomQuotaTestRequest): Promise<CustomQuotaTestPayload>;
}
//# sourceMappingURL=custom-store.d.ts.map