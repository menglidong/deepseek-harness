/**
 * Unidirectional service contract between the read-only `token-usage` main
 * component and the `token-usage-context-health` sub-component.
 *
 * The main component registers `ctx.tokenUsageCore` independently on startup
 * with zero dependency on context health. When `token-usage-context-health` is
 * enabled, it injects `tokenUsageCore` one-way and registers its provider via
 * `ctx.effect()`, avoiding any Cordis circular-dependency deadlock and ensuring
 * clean fallback to pure billing mode when the sub-component is disabled.
 *
 * @module token-usage/context-health/contract
 */
/** Settings namespace and Cordis entry id of the context-health sub-component. */
export const TOKEN_USAGE_CONTEXT_HEALTH_NS = 'token-usage-context-health';
//# sourceMappingURL=contract.js.map