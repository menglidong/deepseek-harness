/**
 * The quota HTTP route of the token-usage plugin: a webServer exact route
 * serving the current provider's quota payload at `/token-usage/quota`.
 * The browser half's input-bar button polls it (`?session=<id>`); the
 * same-origin guard mirrors the stats route's.
 *
 * @module token-usage/quota/quota-route
 */
import { isGlmAutoRedeemBefore, QUOTA_CUSTOM_CONFIG_PATH, QUOTA_CUSTOM_TEST_PATH, QUOTA_GLM_AUTO_REDEEM_PATH, QUOTA_PATH, QUOTAS_PATH, } from "../wire.js";
import { REFUSAL_HEADERS, refusalText, routeRejection } from "../stats-route.js";
import { CustomQuotaConfigError } from "./custom-store.js";
/** The quota endpoint paths, exported for tests and the client half. */
export { QUOTA_CUSTOM_CONFIG_PATH, QUOTA_CUSTOM_TEST_PATH, QUOTA_GLM_AUTO_REDEEM_PATH, QUOTA_PATH, QUOTAS_PATH, } from "../wire.js";
/** Maximum JSON request body accepted by custom quota write/test routes (32 KiB). */
const MAX_CUSTOM_QUOTA_BODY_BYTES = 32 * 1024;
class BodyReadError extends Error {
    status;
    code;
    constructor(status, code, message) {
        super(message);
        this.status = status;
        this.code = code;
    }
}
async function readJsonBody(req) {
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
        const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : Buffer.from(chunk);
        total += buf.byteLength;
        if (total > MAX_CUSTOM_QUOTA_BODY_BYTES) {
            throw new BodyReadError(413, 'payload-too-large', 'Request body exceeds limit');
        }
        chunks.push(buf);
    }
    const text = Buffer.concat(chunks).toString('utf8').trim();
    if (text === '') {
        throw new BodyReadError(400, 'empty-body', 'Request body is required');
    }
    try {
        return JSON.parse(text);
    }
    catch {
        throw new BodyReadError(400, 'invalid-json', 'Request body must be valid JSON');
    }
}
function sendJson(res, status, body) {
    res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
    });
    res.end(JSON.stringify(body));
}
/**
 * Build the quota route over the orchestration service.
 * @param snapshot - resolves the payload for one asking session (the
 * `session` query parameter, undefined when absent) and its model chip's
 * current selection (`provider` + `model`, undefined when the browser
 * could not read them).
 * @param options - the host admission check; omitted leaves the same-origin guard alone.
 * @returns the exact GET route answering the quota JSON.
 */
export function createQuotaRoute(snapshot, options = {}) {
    return {
        kind: 'exact',
        path: QUOTA_PATH,
        handler: async (req, res, peer) => {
            const rejection = routeRejection(req, options.admission, peer);
            if (rejection !== undefined) {
                res.writeHead(rejection, REFUSAL_HEADERS);
                res.end(refusalText(rejection));
                return;
            }
            if (req.method !== 'GET') {
                res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
                res.end('method not allowed');
                return;
            }
            const params = new URL(req.url ?? '/', 'http://localhost').searchParams;
            const pick = (key) => {
                const value = params.get(key);
                return value === null || value === '' ? undefined : value;
            };
            try {
                const payload = await snapshot(pick('session'), pick('provider'), pick('model'));
                res.writeHead(200, {
                    'content-type': 'application/json; charset=utf-8',
                    // The payload changes with the provider's own meters; never cache.
                    'cache-control': 'no-store',
                });
                res.end(JSON.stringify(payload));
            }
            catch (error) {
                res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
            }
        },
    };
}
/**
 * Build the aggregated global quota overview route (`/token-usage/quotas`).
 * Supports `?refresh=1` to bypass the per-provider TTL cache and `?provider=<id>`
 * to refresh a single provider card.
 */
export function createQuotaOverviewRoute(snapshotAll, options = {}) {
    return {
        kind: 'exact',
        path: QUOTAS_PATH,
        handler: async (req, res, peer) => {
            const rejection = routeRejection(req, options.admission, peer);
            if (rejection !== undefined) {
                res.writeHead(rejection, REFUSAL_HEADERS);
                res.end(refusalText(rejection));
                return;
            }
            if (req.method !== 'GET') {
                res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
                res.end('method not allowed');
                return;
            }
            const params = new URL(req.url ?? '/', 'http://localhost').searchParams;
            const refreshParam = params.get('refresh');
            const forceRefresh = refreshParam === '1' || refreshParam === 'true';
            const rawProvider = params.get('provider');
            const provider = rawProvider !== null && rawProvider !== '' ? rawProvider : undefined;
            try {
                const payload = await snapshotAll({
                    ...(forceRefresh ? { forceRefresh: true } : {}),
                    ...(provider !== undefined ? { provider } : {}),
                });
                res.writeHead(200, {
                    'content-type': 'application/json; charset=utf-8',
                    'cache-control': 'no-store',
                });
                res.end(JSON.stringify(payload));
            }
            catch (error) {
                res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
            }
        },
    };
}
/**
 * Build the custom quota configuration route (`/token-usage/quota/custom`):
 * - `GET` returns templates, active DSH providers, and saved rules (boolean secret flags only);
 * - `PUT` validates and persists one rule (secrets → host `credentials`, non-secrets → settings);
 * - `DELETE ?provider=<id>` removes the rule and deletes its stored credential record.
 */
export function createCustomQuotaConfigRoute(handlers, options = {}) {
    return {
        kind: 'exact',
        path: QUOTA_CUSTOM_CONFIG_PATH,
        handler: async (req, res, peer) => {
            const rejection = routeRejection(req, options.admission, peer);
            if (rejection !== undefined) {
                res.writeHead(rejection, REFUSAL_HEADERS);
                res.end(refusalText(rejection));
                return;
            }
            const method = req.method ?? 'GET';
            try {
                if (method === 'GET') {
                    sendJson(res, 200, await handlers.getConfig());
                    return;
                }
                if (method === 'PUT') {
                    if (handlers.saveRule === undefined) {
                        sendJson(res, 503, { code: 'disabled', error: 'Quota sub-component is disabled' });
                        return;
                    }
                    const raw = await readJsonBody(req);
                    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
                        sendJson(res, 400, { code: 'invalid-body', error: 'Request body must be a JSON object' });
                        return;
                    }
                    const payload = await handlers.saveRule(raw);
                    sendJson(res, 200, payload);
                    return;
                }
                if (method === 'DELETE') {
                    if (handlers.deleteRule === undefined) {
                        sendJson(res, 503, { code: 'disabled', error: 'Quota sub-component is disabled' });
                        return;
                    }
                    const params = new URL(req.url ?? '/', 'http://localhost').searchParams;
                    const provider = params.get('provider') ?? '';
                    const payload = await handlers.deleteRule(provider);
                    sendJson(res, 200, payload);
                    return;
                }
                res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
                res.end('method not allowed');
            }
            catch (error) {
                if (error instanceof BodyReadError) {
                    sendJson(res, error.status, { code: error.code, error: error.message });
                    return;
                }
                if (error instanceof CustomQuotaConfigError) {
                    sendJson(res, error.status, { code: error.code, error: error.message });
                    return;
                }
                sendJson(res, 500, {
                    code: 'internal',
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        },
    };
}
/**
 * Build the custom quota live test route (`POST /token-usage/quota/custom/test`).
 * Runs a one-shot upstream probe on the host without persisting secrets or
 * mutating the quota cache.
 */
export function createCustomQuotaTestRoute(testRule, options = {}) {
    return {
        kind: 'exact',
        path: QUOTA_CUSTOM_TEST_PATH,
        handler: async (req, res, peer) => {
            const rejection = routeRejection(req, options.admission, peer);
            if (rejection !== undefined) {
                res.writeHead(rejection, REFUSAL_HEADERS);
                res.end(refusalText(rejection));
                return;
            }
            if (req.method !== 'POST') {
                res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
                res.end('method not allowed');
                return;
            }
            try {
                const raw = await readJsonBody(req);
                if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
                    sendJson(res, 400, { code: 'invalid-body', error: 'Request body must be a JSON object' });
                    return;
                }
                const payload = await testRule(raw);
                sendJson(res, 200, payload);
            }
            catch (error) {
                if (error instanceof BodyReadError) {
                    sendJson(res, error.status, { code: error.code, error: error.message });
                    return;
                }
                if (error instanceof CustomQuotaConfigError) {
                    sendJson(res, error.status, { code: error.code, error: error.message });
                    return;
                }
                sendJson(res, 500, {
                    code: 'internal',
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        },
    };
}
/**
 * Build the GLM reset-card auto-redeem configuration route
 * (`/token-usage/quota/glm-auto-redeem`):
 * - `GET` returns `{ status: 'ok', settingsWritable, config }` (or `{ status: 'disabled' }`);
 * - `PUT` validates `{ enabled, before }` and persists it to settings.
 */
export function createGlmAutoRedeemConfigRoute(handlers, options = {}) {
    return {
        kind: 'exact',
        path: QUOTA_GLM_AUTO_REDEEM_PATH,
        handler: async (req, res, peer) => {
            const rejection = routeRejection(req, options.admission, peer);
            if (rejection !== undefined) {
                res.writeHead(rejection, REFUSAL_HEADERS);
                res.end(refusalText(rejection));
                return;
            }
            const method = req.method ?? 'GET';
            try {
                if (method === 'GET') {
                    sendJson(res, 200, await handlers.getConfig());
                    return;
                }
                if (method === 'PUT') {
                    if (handlers.saveConfig === undefined) {
                        sendJson(res, 503, { code: 'disabled', error: 'Quota sub-component is disabled' });
                        return;
                    }
                    const raw = await readJsonBody(req);
                    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
                        sendJson(res, 400, { code: 'invalid-body', error: 'Request body must be a JSON object' });
                        return;
                    }
                    const obj = raw;
                    if (typeof obj['enabled'] !== 'boolean') {
                        sendJson(res, 400, { code: 'invalid-enabled', error: '"enabled" must be a boolean' });
                        return;
                    }
                    if (!isGlmAutoRedeemBefore(obj['before'])) {
                        sendJson(res, 400, { code: 'invalid-before', error: '"before" must be one of 5m, 1h, 6h, 24h, 72h' });
                        return;
                    }
                    const payload = await handlers.saveConfig({
                        enabled: obj['enabled'],
                        before: obj['before'],
                    });
                    sendJson(res, 200, payload);
                    return;
                }
                res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
                res.end('method not allowed');
            }
            catch (error) {
                if (error instanceof BodyReadError) {
                    sendJson(res, error.status, { code: error.code, error: error.message });
                    return;
                }
                if (error instanceof CustomQuotaConfigError) {
                    sendJson(res, error.status, { code: error.code, error: error.message });
                    return;
                }
                sendJson(res, 500, {
                    code: 'internal',
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        },
    };
}
//# sourceMappingURL=quota-route.js.map