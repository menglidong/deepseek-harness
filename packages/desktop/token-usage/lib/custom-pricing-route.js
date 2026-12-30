import { AssociationError } from "./pricing-associations.js";
import { refusalCode, routeRejection } from "./stats-route.js";
import { CUSTOM_PRICING_PATH } from "./wire.js";
import { consoleLogger } from "./log.js";
function reply(res, status, body) {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
}
async function readBody(req) {
    if (!/^application\/json(?:\s*;|\s*$)/i.test(req.headers['content-type'] ?? ''))
        throw new AssociationError('json-required', 415);
    const chunks = [];
    let size = 0;
    try {
        for await (const chunk of req) {
            const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            size += bytes.length;
            if (size > 65_536)
                throw new AssociationError('body-too-large', 413);
            chunks.push(bytes);
        }
        return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    }
    catch (error) {
        if (error instanceof AssociationError)
            throw error;
        throw new AssociationError('invalid-json', 400);
    }
}
/** One local endpoint: list/inspect, save/update, delete custom model prices. No GET mutations. */
export function createCustomPricingRoute(service, logger = consoleLogger, options = {}) {
    return {
        kind: 'exact',
        path: CUSTOM_PRICING_PATH,
        handler: async (req, res, peer) => {
            const rejection = routeRejection(req, options.admission, peer);
            if (rejection !== undefined) {
                reply(res, rejection, { error: refusalCode(rejection) });
                return;
            }
            if (!['GET', 'POST', 'DELETE'].includes(req.method ?? '')) {
                reply(res, 405, { error: 'method-not-allowed' });
                return;
            }
            let modelId;
            try {
                if (req.method === 'GET') {
                    modelId = new URL(req.url ?? '/', 'http://localhost').searchParams.get('modelId') ?? undefined;
                    reply(res, 200, await service.read(modelId));
                }
                else {
                    const body = await readBody(req);
                    if (typeof body === 'object' && body !== null && 'modelId' in body && typeof body.modelId === 'string') {
                        modelId = body.modelId;
                    }
                    reply(res, 200, await service.mutate(req.method === 'POST' ? 'save' : 'delete', body));
                }
            }
            catch (error) {
                if (error instanceof AssociationError) {
                    const current = error.statusCode >= 409 ? await service.read(modelId).catch(() => undefined) : undefined;
                    reply(res, error.statusCode, { error: error.code, ...(current !== undefined ? { current } : {}) });
                }
                else {
                    logger.error('[token-usage] custom pricing operation failed:', error);
                    reply(res, 500, { error: 'custom-pricing-operation-failed' });
                }
            }
        },
    };
}
//# sourceMappingURL=custom-pricing-route.js.map