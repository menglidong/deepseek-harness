import type { ModelResolution, ProviderPricingMeta } from './wire.ts';
export interface ModelIdentity {
    modelId: string;
    aliasPatterns?: readonly string[];
    providerOnly?: boolean;
    providers?: readonly {
        providerId: string;
    }[];
}
/** Full-name comparison only: spelling remains intact in records and displays. */
export declare const modelKey: (name: string) => string;
export declare function providerSuffix(name: string): string | undefined;
/** Build ASCII case-folded lookup mapping every canonical provider ID and alias to its canonical ID. */
export declare function buildProviderIndex(providers?: Readonly<Record<string, Pick<ProviderPricingMeta, 'aliases'>>>): Map<string, string>;
/** Normalize a raw provider key against the cloud registry and optional runtime URL-inferred aliases. */
export declare function normalizeProviderKey(providerIndex: ReadonlyMap<string, string>, rawProvider?: string, runtimeProviderAliases?: Readonly<Record<string, string>>): string | undefined;
/** Parse the upstream portable subset rather than accepting arbitrary JS regex. */
export declare function compileAliasPattern(pattern: string): RegExp;
/** `$` also accepts a trailing newline in JS; require a full-span match. */
export declare function matchesAliasPattern(regex: RegExp, name: string): boolean;
export declare function validateModelIdentities(models: readonly ModelIdentity[]): void;
export declare function createModelResolver(models: readonly ModelIdentity[], providers?: Readonly<Record<string, Pick<ProviderPricingMeta, 'aliases'>>>, runtimeProviderAliases?: Readonly<Record<string, string>>): (name: string, provider?: string) => ModelResolution;
//# sourceMappingURL=model-resolution.d.ts.map