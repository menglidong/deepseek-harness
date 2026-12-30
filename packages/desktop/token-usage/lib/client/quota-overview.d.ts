import { type QuotaOverviewPayload } from '../wire.ts';
import type { AsyncResource } from './async-resource.ts';
import { type QuotaIntervalSec } from './ui-prefs.ts';
type EnabledOverview = Extract<QuotaOverviewPayload, {
    status: 'ok';
}>;
/** When in manual-only mode (`intervalSec === 0`), treat cached data older
 * than this threshold as stale so the UI highlights the timestamp and manual
 * refresh button without auto-fetching. */
export declare const STALE_MANUAL_MS: number;
export declare const REFRESH_INTERVAL_OPTIONS: readonly [{
    readonly value: "0";
    readonly sec: 0;
    readonly labelKey: "globalQuota.interval.off";
}, {
    readonly value: "30";
    readonly sec: 30;
    readonly labelKey: "globalQuota.interval.30s";
}, {
    readonly value: "60";
    readonly sec: 60;
    readonly labelKey: "globalQuota.interval.1m";
}, {
    readonly value: "300";
    readonly sec: 300;
    readonly labelKey: "globalQuota.interval.5m";
}, {
    readonly value: "900";
    readonly sec: 900;
    readonly labelKey: "globalQuota.interval.15m";
}];
export declare function clearGlobalQuotaCache(): void;
export declare function mergeProvider(previous: EnabledOverview, result: EnabledOverview, provider: string): EnabledOverview;
export declare function useQuotaOverview(): {
    resource: AsyncResource<QuotaOverviewPayload>;
    intervalSec: QuotaIntervalSec;
    changeInterval: (value: string) => void;
    refreshingAll: boolean;
    refreshingProviders: ReadonlySet<string>;
    refreshError: string | null;
    cardErrors: ReadonlyMap<string, string>;
    isStaleManual: boolean;
    refreshAll: (forceRefresh?: boolean) => Promise<void>;
    refreshOne: (provider: string) => Promise<void>;
};
export {};
//# sourceMappingURL=quota-overview.d.ts.map