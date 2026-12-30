/**
 * Alibaba Cloud OpenAPI V3 (`ACS3-HMAC-SHA256`) request signer (node half,
 * zero external dependencies — built solely on `node:crypto`).
 *
 * Verified against Alibaba Cloud Model Studio CLI (`modelstudioai/cli`,
 * `packages/core/src/client/acs.ts` and `packages/core/src/auth/refresh-token.ts`):
 * - `x-acs-date` uses UTC ISO-8601 seconds (`YYYY-MM-DDTHH:mm:ssZ`).
 * - Signed headers include `content-type`, `host`, and every `x-acs-*` header
 *   sorted in ASCII order.
 * - `stringToSign` is `ACS3-HMAC-SHA256\n<sha256Hex(canonicalRequest)>`,
 *   signed directly with `HMAC-SHA256(accessKeySecret, stringToSign)`.
 *
 * @module token-usage/quota/aliyun-acs3
 */
/** Algorithm identifier for Alibaba Cloud OpenAPI V3 HMAC-SHA256 signing. */
export declare const ALIYUN_ACS3_ALGORITHM = "ACS3-HMAC-SHA256";
/** Default Alibaba Cloud Model Studio control-plane region (China mainland). */
export declare const ALIYUN_DEFAULT_REGION = "cn-beijing";
/** OpenAPI action for exchanging RAM AK/SK into a short-lived CLI access token. */
export declare const ALIYUN_MODELSTUDIO_CLI_ACTION = "GenerateCLIAccessToken";
/** Verified OpenAPI version for `GenerateCLIAccessToken` (`modelstudioai/cli`). */
export declare const ALIYUN_MODELSTUDIO_CLI_VERSION = "2026-02-10";
/** Verified OpenAPI request path for `GenerateCLIAccessToken`. */
export declare const ALIYUN_MODELSTUDIO_CLI_PATH = "/modelstudio/cli/generateAccessToken";
/** Default Content-Type signed on Alibaba Cloud V3 JSON API calls. */
export declare const ALIYUN_CONTENT_TYPE = "application/json";
/** Bailian console gateway product identifier used on `/cli/api.json`. */
export declare const ALIYUN_BAILIAN_PRODUCT = "sfm_bailian";
/** Bailian console gateway host for China mainland regions. */
export declare const ALIYUN_BAILIAN_CONSOLE_HOST_CN = "bailian-cs.console.aliyun.com";
/** Bailian console gateway host for international regions (Singapore). */
export declare const ALIYUN_BAILIAN_CONSOLE_HOST_INTL = "bailian-singapore-cs.alibabacloud.com";
/** Validate and normalize an Alibaba Cloud region string (defaults to `cn-beijing`). */
export declare function normalizeAliyunRegion(raw: string | undefined): string;
/** Resolve the Model Studio OpenAPI control-plane host for a normalized region. */
export declare function aliyunModelStudioHostForRegion(region: string): string;
/** Resolve the Bailian console CLI gateway host and action for a normalized region. */
export declare function aliyunBailianConsoleGatewayForRegion(region: string): {
    host: string;
    action: 'BroadScopeAspnGateway' | 'IntlBroadScopeAspnGateway';
};
/** Lowercase hex SHA-256 digest of a UTF-8 string. */
export declare function sha256Hex(data: string): string;
/** RFC 3986 percent-encoding required for ACS3 canonical query strings. */
export declare function rfc3986Encode(value: string): string;
/** Build the sorted ACS3 canonical query string (no leading `?`). */
export declare function buildAliyunCanonicalQuery(params: Readonly<Record<string, string>>): string;
/** Format a UTC timestamp as ACS3 `x-acs-date` (`YYYY-MM-DDTHH:mm:ssZ`). */
export declare function formatAliyunAcsDate(now: Date): string;
/** Inputs for signing one Alibaba Cloud OpenAPI V3 request. */
export interface AliyunAcs3SignInput {
    accessKeyId: string;
    secretAccessKey: string;
    action: string;
    version: string;
    host: string;
    path?: string;
    method?: string;
    canonicalQuery?: string;
    body?: string;
    contentType?: string;
    securityToken?: string;
    now?: Date;
    nonce?: string;
}
/** Signed headers ready to attach to the outbound `fetch` call. */
export interface AliyunAcs3SignedHeaders {
    authorization: string;
    xAcsAction: string;
    xAcsVersion: string;
    xAcsDate: string;
    xAcsSignatureNonce: string;
    xAcsContentSha256: string;
    contentType: string;
    xAcsSecurityToken?: string;
}
/**
 * Sign an Alibaba Cloud OpenAPI V3 request with `ACS3-HMAC-SHA256`.
 * Secrets stay in memory for the duration of this synchronous call and are
 * never embedded in the returned headers beyond the non-reversible signature.
 */
export declare function signAliyunAcs3Request(input: AliyunAcs3SignInput): AliyunAcs3SignedHeaders;
//# sourceMappingURL=aliyun-acs3.d.ts.map