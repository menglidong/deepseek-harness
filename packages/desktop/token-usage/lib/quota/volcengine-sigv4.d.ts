/**
 * Volcengine OpenAPI V4 HMAC-SHA256 request signer (node half, zero external
 * dependencies — built solely on `node:crypto`).
 *
 * Differs from AWS SigV4 in two Volcengine-specific requirements verified
 * against `volc-sdk-golang` and live Ark OpenAPI implementations:
 * 1. Algorithm is `HMAC-SHA256` with credential scope `<YYYYMMDD>/<region>/<service>/request`.
 * 2. The date key derives directly from the bare secret key (`HMAC(sk, YYYYMMDD)`)
 *    without an `AWS4` prefix.
 *
 * @module token-usage/quota/volcengine-sigv4
 */
/** Public Volcengine OpenAPI control-plane gateway host (China mainland). */
export declare const VOLCENGINE_OPENAPI_HOST = "open.volcengineapi.com";
/** Public BytePlus OpenAPI control-plane gateway host (international regions). */
export declare const BYTEPLUS_OPENAPI_HOST = "open.byteplusapi.com";
/** Resolve the control-plane OpenAPI gateway host for a normalized Ark region. */
export declare function volcengineOpenApiHostForRegion(region: string): string;
/** Ark OpenAPI version for Coding Plan & Agent Plan usage queries. */
export declare const VOLCENGINE_ARK_API_VERSION = "2024-01-01";
/** Ark OpenAPI service name used in the V4 credential scope. */
export declare const VOLCENGINE_ARK_SERVICE = "ark";
/** Default Volcengine Ark control-plane region. */
export declare const VOLCENGINE_DEFAULT_REGION = "cn-beijing";
/** Content-Type signed and sent on Volcengine OpenAPI POST calls. */
export declare const VOLCENGINE_CONTENT_TYPE = "application/json; charset=utf-8";
/** Validate and normalize a Volcengine region string. */
export declare function normalizeVolcengineRegion(raw: string | undefined): string;
/** Lowercase hex SHA-256 digest of a UTF-8 string. */
export declare function sha256Hex(data: string): string;
/** RFC 3986 percent-encoding required for canonical query strings. */
export declare function rfc3986Encode(value: string): string;
/**
 * Build the sorted canonical query string shared by the request URL and the
 * V4 signature canonical request.
 */
export declare function buildVolcengineCanonicalQuery(params: Readonly<Record<string, string>>): string;
/** Format a UTC timestamp as Volcengine `X-Date` (`YYYYMMDDTHHMMSSZ`) and `shortDate` (`YYYYMMDD`). */
export declare function formatVolcengineDate(now: Date): {
    xDate: string;
    shortDate: string;
};
/** Inputs for signing one Volcengine OpenAPI POST request. */
export interface VolcengineSignInput {
    accessKeyId: string;
    secretAccessKey: string;
    region: string;
    canonicalQuery: string;
    body?: string;
    host?: string;
    service?: string;
    method?: string;
    path?: string;
    contentType?: string;
    now?: Date;
}
/** Signed headers ready to attach to the outbound `fetch` call. */
export interface VolcengineSignedHeaders {
    authorization: string;
    xDate: string;
    xContentSha256: string;
    contentType: string;
}
/**
 * Sign a Volcengine OpenAPI request with V4 HMAC-SHA256.
 * Secrets stay in memory for the duration of this synchronous call and are
 * never embedded in the returned headers beyond the non-reversible signature.
 */
export declare function signVolcengineOpenApiRequest(input: VolcengineSignInput): VolcengineSignedHeaders;
//# sourceMappingURL=volcengine-sigv4.d.ts.map