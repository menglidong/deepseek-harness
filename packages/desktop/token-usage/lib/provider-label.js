/**
 * The provider display-label rule, shared by the host side and the browser
 * side. It is a pure function with no IO, so both halves can import it
 * without dragging a registry along.
 *
 * @module token-usage/provider-label
 */
/** Normalize the built-in DeepSeek names while preserving custom route names. */
export function normalizeProviderName(id, name) {
    const missingOrLegacy = name === undefined || name === '' || name === 'DeepSeek';
    if (id === 'deepseek-official' && (missingOrLegacy || name === 'DeepSeek ApiKey')) {
        return 'DeepSeek API';
    }
    if (id === 'deepseek-account' && missingOrLegacy) {
        return 'DeepSeek Account';
    }
    return name;
}
/**
 * Label for a route key, with the built-in names or the route key as fallbacks.
 * @param id - the route key.
 * @param names - the name registry, when the caller has one.
 * @returns the display name, or the route key itself.
 */
export function providerLabel(id, names) {
    return normalizeProviderName(id, names?.[id]) || id;
}
//# sourceMappingURL=provider-label.js.map