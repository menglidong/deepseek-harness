/**
 * Browser half of the token-usage plugin. Two registrations share one
 * dictionary pair: the Token Usage stats page on the settings surface (data
 * from the host half's stats route, `/token-usage/stats`), and the plugin
 * configuration card on the Plugins tab (the `token-usage` settings
 * namespace — the data directory and the pricing region — edited through
 * the settings scope, with the relocation progress polled from
 * `/token-usage/migration`). The card's browse button rides the shell's
 * workspace navigation service (`ctx.uiWorkspace.pickDirectory`), the same
 * native directory picker the workspace flows use. Export discipline: the
 * /client entry exposes only what cordis loading needs.
 *
 * @module token-usage/client
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type { UseSidebarRightTabInfoLike } from './usage-dock.ts';
declare module '@deepseek-ai/dsh-client-ui-slots' {
    interface SlotMap {
        /**
         * A bundle's own configuration on the Plugins page, keyed by package name.
         */
        'plugins.bundle.config': {
            kind: 'keyed';
            scope: 'root';
            owner: {
                readonly view: 'summary' | 'page';
            };
        };
        /**
         * Per-tool Chat conversation row view, keyed by wire tool name (`ui-tool`).
         */
        'tool.call.toolview': {
            kind: 'keyed';
            scope: 'session';
            owner: Record<string, unknown>;
        };
        /**
         * Keyed Chat conversation node renderer (`ui-chat`).
         */
        'conversation.chat.node': {
            kind: 'keyed';
            scope: 'session';
            owner: Record<string, unknown>;
        };
        /**
         * Right-sidebar tab body, keyed by tab definition id (`ui-sidebar-right`).
         */
        'sidebar.right.pane.tab': {
            kind: 'keyed';
            scope: 'session';
            hookContext: unknown;
            inject: {
                hooks: {
                    tabInfo: (...args: never[]) => UseSidebarRightTabInfoLike;
                };
            };
        };
        /**
         * Right-sidebar tab title, keyed by tab definition id (`ui-sidebar-right`).
         */
        'sidebar.right.pane.tab.title': {
            kind: 'keyed';
            scope: 'session';
            hookContext: unknown;
            inject: {
                hooks: {
                    tabInfo: (...args: never[]) => UseSidebarRightTabInfoLike;
                };
            };
        };
    }
}
import { type ContextHealthFeatureSource } from './card-form.ts';
export type { ContextHealthFeatureSource };
import type { AlertsConfig, BudgetConfig } from '../wire.ts';
/** Minimal SyncedConfig reference face (DSH 0.2.2+ @deepseek-ai/dsh-client-config). */
export interface SyncedConfigRefLike<T = unknown> {
    get(): T;
    subscribe(listener: () => void): () => void;
}
/**
 * Minimal SyncedConfig map passed as the second argument of `apply(ctx, config)`
 * on DSH 0.3.0+ hosts that project Host `.volatile()` fields to the browser.
 */
export interface SyncedConfigLike {
    readonly sidebarPinned?: SyncedConfigRefLike<boolean | undefined>;
    readonly sidebarSummaryEnabled?: SyncedConfigRefLike<boolean | undefined>;
    readonly settingsSectionEnabled?: SyncedConfigRefLike<boolean | undefined>;
    readonly contextHealthEnabled?: SyncedConfigRefLike<boolean | undefined>;
    readonly pricingRegion?: SyncedConfigRefLike<'domestic' | 'overseas' | undefined>;
    readonly budget?: SyncedConfigRefLike<BudgetConfig | undefined>;
    readonly excludedCostProviders?: SyncedConfigRefLike<readonly string[] | undefined>;
    readonly providerCostMultipliers?: SyncedConfigRefLike<Readonly<Record<string, number>> | undefined>;
    readonly peakRules?: SyncedConfigRefLike<readonly import('../wire.ts').PeakRuleOverride[] | undefined>;
    readonly alerts?: SyncedConfigRefLike<AlertsConfig | undefined>;
}
/** Required services: the slot registry, the locale dictionaries, the
 * workspace navigation service (its native directory picker backs the card's
 * browse button), and the session controller (the stats page's Ctrl+click
 * session jump reads the list and opens the target). The configuration
 * source (`configForms`) attaches dynamically. */
export declare const inject: string[];
/**
 * Register the dictionary pair, then the settings page and the plugin
 * configuration card once the shell's declarations are on the ledger.
 * @param ctx - client root context.
 * @param config - optional SyncedConfig map projected from Host `.volatile()` fields.
 */
export declare function apply(ctx: ClientContext, config?: SyncedConfigLike): void;
//# sourceMappingURL=index.d.ts.map