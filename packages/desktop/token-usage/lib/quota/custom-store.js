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
import { credentialKey } from '@deepseek-ai/dsh-credentials';
import { CUSTOM_QUOTA_CREDENTIAL_SCOPE, customQuotaCredentialId, customQuotaTemplateDescriptors, invalidateCustomQuotaTokenCache, isSupportedBuiltinCustomQuotaProvider, normalizeCustomQuotaConfigMap, resolveCustomQuotaTemplate, suggestCustomQuotaTemplate, } from "./custom-templates.js";
import { QuotaQueryError } from "./types.js";
/** Default deadline for a live test probe from the settings dialog (ms). */
const TEST_QUERY_TIMEOUT_MS = 10_000;
function parseSecretPayload(record) {
    if (record === undefined || record.kind !== 'grant')
        return undefined;
    const raw = record.payload;
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
        return undefined;
    const obj = raw;
    const template = typeof obj.template === 'string' ? obj.template.trim() : '';
    const rawSecrets = obj.secrets;
    if (typeof rawSecrets !== 'object' || rawSecrets === null || Array.isArray(rawSecrets))
        return undefined;
    const secrets = {};
    for (const [key, value] of Object.entries(rawSecrets)) {
        if (typeof value === 'string' && value.trim() !== '') {
            secrets[key] = value.trim();
        }
    }
    return { template, secrets };
}
/**
 * Wrap the host's `ctx.credentials` service in a per-provider secret record store.
 * Falls back cleanly to a read-only / unavailable store when older hosts omit
 * `modifyRecord` or `deleteRecord` — secrets are NEVER downgraded to plaintext settings.
 */
export function createCustomQuotaCredentialStore(getService) {
    const keyOf = (provider) => credentialKey(CUSTOM_QUOTA_CREDENTIAL_SCOPE, customQuotaCredentialId(provider));
    return {
        get writable() {
            const svc = getService();
            return svc !== undefined
                && typeof svc.modifyRecord === 'function'
                && typeof svc.deleteRecord === 'function';
        },
        async read(provider) {
            const svc = getService();
            if (svc === undefined || typeof svc.readRecord !== 'function')
                return undefined;
            try {
                const record = await svc.readRecord(keyOf(provider));
                return parseSecretPayload(record);
            }
            catch {
                return undefined;
            }
        },
        async write(provider, payload) {
            const svc = getService();
            if (svc === undefined || typeof svc.modifyRecord !== 'function') {
                throw new CustomQuotaConfigError(503, 'credentials-unwritable', 'Host credentials store does not support secure record writes');
            }
            await svc.modifyRecord(keyOf(provider), async () => ({
                kind: 'grant',
                payload: {
                    template: payload.template,
                    secrets: { ...payload.secrets },
                },
            }));
        },
        async remove(provider) {
            const svc = getService();
            if (svc === undefined || typeof svc.deleteRecord !== 'function')
                return;
            await svc.deleteRecord(keyOf(provider));
        },
    };
}
/** Structured validation/operation error returned by {@link CustomQuotaManager}. */
export class CustomQuotaConfigError extends Error {
    status;
    code;
    constructor(status, code, message) {
        super(message);
        this.name = 'CustomQuotaConfigError';
        this.status = status;
        this.code = code;
    }
}
function toQuotaError(error) {
    if (error instanceof QuotaQueryError) {
        const reason = error.reason ?? (error.kind === 'parse' ? 'unexpected-shape' : undefined);
        return {
            kind: error.kind,
            message: error.message,
            ...(reason !== undefined ? { reason } : {}),
            ...(error.httpStatus !== undefined ? { httpStatus: error.httpStatus } : {}),
            ...(error.providerCode !== undefined ? { providerCode: error.providerCode } : {}),
            ...(error.credentialEnv !== undefined ? { credentialEnv: error.credentialEnv } : {}),
        };
    }
    return {
        kind: 'parse',
        message: error instanceof Error ? error.message : String(error),
        reason: 'internal',
    };
}
function sanitizeStringRecord(raw) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
        return {};
    const out = {};
    for (const [key, value] of Object.entries(raw)) {
        if (typeof value === 'string')
            out[key] = value;
    }
    return out;
}
function validateAndNormalizeInput(rawProvider, rawTemplate, rawParams) {
    const provider = typeof rawProvider === 'string' ? rawProvider.trim() : '';
    if (provider === '' || provider.length > 160) {
        throw new CustomQuotaConfigError(400, 'invalid-provider', 'Provider route key must be a non-empty string');
    }
    const templateId = typeof rawTemplate === 'string' ? rawTemplate.trim() : '';
    const template = resolveCustomQuotaTemplate(templateId);
    if (template === undefined) {
        throw new CustomQuotaConfigError(400, 'unknown-template', `Unknown custom quota template "${templateId}"`);
    }
    let params;
    try {
        params = template.normalizeParams(sanitizeStringRecord(rawParams));
    }
    catch (error) {
        throw new CustomQuotaConfigError(400, 'invalid-params', error instanceof Error ? error.message : 'Invalid template parameters');
    }
    return { provider, template, params };
}
/**
 * Coordinates custom per-provider quota rules (non-secret settings) and their
 * host-stored secrets (`ctx.credentials`), plus live connectivity testing.
 */
export class CustomQuotaManager {
    #deps;
    constructor(deps) {
        this.#deps = deps;
    }
    /** Current client-safe view of templates, active DSH providers, and saved rules. */
    async getConfig() {
        const rules = normalizeCustomQuotaConfigMap(this.#deps.readRules());
        const activeProviders = await this.#deps.listActiveProviders();
        const providers = activeProviders
            .filter((item) => {
            if (item.provider in rules)
                return true;
            if (item.declared !== false)
                return true;
            return isSupportedBuiltinCustomQuotaProvider(item.provider, item.baseUrl);
        })
            .map((item) => {
            const suggestion = suggestCustomQuotaTemplate(item.baseUrl, item.provider);
            return {
                provider: item.provider,
                ...(item.displayName !== undefined && item.displayName !== '' ? { displayName: item.displayName } : {}),
                ...(item.baseUrl !== undefined && item.baseUrl !== '' ? { baseUrl: item.baseUrl } : {}),
                ...(suggestion !== undefined ? { suggestedTemplate: suggestion.template } : {}),
                ...(suggestion?.params !== undefined ? { suggestedParams: suggestion.params } : {}),
            };
        })
            .sort((a, b) => (a.displayName ?? a.provider).localeCompare(b.displayName ?? b.provider) || a.provider.localeCompare(b.provider));
        const entries = await Promise.all(Object.entries(rules)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(async ([provider, rule]) => {
            const template = resolveCustomQuotaTemplate(rule.template);
            const secretsConfigured = {};
            // Only inspect credential presence when the entry is enabled OR
            // explicitly in the configuration dialog (dialog shows configured
            // state without ever reading/sending values to upstream).
            const stored = await this.#deps.credentialStore.read(provider);
            const matchesTemplate = stored !== undefined && (stored.template === '' || stored.template === rule.template);
            for (const field of template?.secretFields ?? []) {
                secretsConfigured[field.key] = matchesTemplate
                    && typeof stored.secrets[field.key] === 'string'
                    && stored.secrets[field.key] !== '';
            }
            return {
                provider,
                template: rule.template,
                enabled: rule.enabled,
                params: { ...(rule.params ?? {}) },
                secretsConfigured,
            };
        }));
        return {
            status: 'ok',
            settingsWritable: this.#deps.isSettingsWritable(),
            credentialsWritable: this.#deps.credentialStore.writable,
            templates: customQuotaTemplateDescriptors(),
            providers,
            entries,
        };
    }
    /**
     * Save or update one provider's custom quota rule and (optionally) its
     * secrets. Secrets write solely to `ctx.credentials`; non-secret settings
     * persist to `token-usage-quota`.
     */
    async saveRule(request) {
        if (!this.#deps.isSettingsWritable()) {
            throw new CustomQuotaConfigError(403, 'settings-read-only', 'Plugin settings are read-only');
        }
        const { provider, template, params } = validateAndNormalizeInput(request.provider, request.template, request.params);
        const enabled = request.enabled !== false;
        const allowedSecretKeys = new Set(template.secretFields.map(field => field.key));
        const incomingSecrets = sanitizeStringRecord(request.secrets);
        const nonEmptyIncoming = {};
        for (const [key, value] of Object.entries(incomingSecrets)) {
            if (!allowedSecretKeys.has(key))
                continue;
            const trimmed = value.trim();
            if (trimmed !== '')
                nonEmptyIncoming[key] = trimmed;
        }
        if (request.clearSecrets === true) {
            await this.#deps.credentialStore.remove(provider);
        }
        else if (Object.keys(nonEmptyIncoming).length > 0) {
            if (!this.#deps.credentialStore.writable) {
                throw new CustomQuotaConfigError(503, 'credentials-unwritable', 'Current DSH host does not support secure credential record writes');
            }
            const existing = await this.#deps.credentialStore.read(provider);
            const merged = {};
            if (existing !== undefined && (existing.template === '' || existing.template === template.id)) {
                for (const key of allowedSecretKeys) {
                    const prev = existing.secrets[key];
                    if (typeof prev === 'string' && prev !== '')
                        merged[key] = prev;
                }
            }
            Object.assign(merged, nonEmptyIncoming);
            await this.#deps.credentialStore.write(provider, {
                template: template.id,
                secrets: merged,
            });
        }
        else if (this.#deps.credentialStore.writable) {
            const existing = await this.#deps.credentialStore.read(provider);
            if (existing !== undefined && existing.template !== '' && existing.template !== template.id) {
                await this.#deps.credentialStore.remove(provider);
            }
        }
        const nextRules = {
            ...normalizeCustomQuotaConfigMap(this.#deps.readRules()),
            [provider]: {
                template: template.id,
                enabled,
                params,
            },
        };
        await this.#deps.writeRules(nextRules);
        invalidateCustomQuotaTokenCache(provider);
        this.#deps.onRulesChanged?.();
        return this.getConfig();
    }
    /**
     * Thoroughly delete a provider's custom quota rule AND permanently remove
     * its stored credential record from `ctx.credentials`.
     */
    async deleteRule(rawProvider) {
        if (!this.#deps.isSettingsWritable()) {
            throw new CustomQuotaConfigError(403, 'settings-read-only', 'Plugin settings are read-only');
        }
        const provider = rawProvider.trim();
        if (provider === '') {
            throw new CustomQuotaConfigError(400, 'invalid-provider', 'Provider route key is required');
        }
        // Always delete the credential record first so no orphan secret remains.
        await this.#deps.credentialStore.remove(provider);
        invalidateCustomQuotaTokenCache(provider);
        const current = normalizeCustomQuotaConfigMap(this.#deps.readRules());
        if (provider in current) {
            const nextRules = { ...current };
            delete nextRules[provider];
            await this.#deps.writeRules(nextRules);
        }
        this.#deps.onRulesChanged?.();
        return this.getConfig();
    }
    /**
     * Execute a one-shot connectivity test using draft form values (falling back
     * to stored secrets for any omitted field) without persisting secrets or
     * writing to the quota cache.
     */
    async testRule(request) {
        const { provider, template, params } = validateAndNormalizeInput(request.provider, request.template, request.params);
        const allowedSecretKeys = new Set(template.secretFields.map(field => field.key));
        const draftSecrets = sanitizeStringRecord(request.secrets);
        const resolvedSecrets = {};
        for (const key of allowedSecretKeys) {
            const val = draftSecrets[key]?.trim();
            if (val !== undefined && val !== '')
                resolvedSecrets[key] = val;
        }
        // Fill any missing required secret field from the provider's stored record.
        const needsStored = template.secretFields.some(field => resolvedSecrets[field.key] === undefined);
        if (needsStored) {
            const stored = await this.#deps.credentialStore.read(provider);
            if (stored !== undefined && (stored.template === '' || stored.template === template.id)) {
                for (const key of allowedSecretKeys) {
                    if (resolvedSecrets[key] === undefined && stored.secrets[key] !== undefined) {
                        resolvedSecrets[key] = stored.secrets[key];
                    }
                }
            }
        }
        try {
            const result = await template.query({
                provider,
                params,
                secrets: resolvedSecrets,
                signal: AbortSignal.timeout(template.queryTimeoutMs ?? TEST_QUERY_TIMEOUT_MS),
                fetchFn: this.#deps.fetchFn ?? globalThis.fetch,
                ephemeral: true,
                ...(this.#deps.now !== undefined ? { now: this.#deps.now } : {}),
            });
            return {
                status: 'ok',
                provider,
                adapterId: template.adapterId,
                ...(result.planTier !== undefined ? { planTier: result.planTier } : {}),
                windows: result.windows,
            };
        }
        catch (error) {
            return {
                status: 'error',
                provider,
                adapterId: template.adapterId,
                error: toQuotaError(error),
            };
        }
    }
}
//# sourceMappingURL=custom-store.js.map