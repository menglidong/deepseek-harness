import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useRef, useState } from 'react';
import { PRICING_SYNC_PATH } from "../wire.js";
import { CloudCoveredCustomPricingNotice } from "./CustomPricing.js";
import { useOptionalPricingUi } from "./PricingAssociations.js";
import { pricingTableChanged } from "./pricing-associations.js";
import styles from './PricingStatus.module.css';
export function costsAvailable(state) {
    return state === undefined || state === 'ready';
}
/** Shared failure reasons and cloud-covered custom-price prompts; matching and prices remain on the host. */
export function PricingStatus({ costState, pricingUnavailableReason, associationStorageError, customPricingStorageError, cloudCoveredCustomPrices, t, }) {
    const ui = useOptionalPricingUi();
    const [syncing, setSyncing] = useState(false);
    const [syncError, setSyncError] = useState(null);
    const mounted = useRef(true);
    const running = useRef(false);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    useEffect(() => {
        if (costState !== 'pricing-unavailable')
            setSyncError(null);
    }, [costState]);
    const triggerSync = async () => {
        if (running.current)
            return;
        running.current = true;
        setSyncing(true);
        setSyncError(null);
        try {
            const response = await fetch(PRICING_SYNC_PATH, { method: 'POST', cache: 'no-store' });
            if (!response.ok) {
                let code;
                try {
                    const body = await response.json();
                    code = body.error;
                }
                catch {
                    code = undefined;
                }
                if (mounted.current) {
                    setSyncError(code === 'migration-in-progress'
                        ? 'migrating'
                        : code === 'directory-conflict' || code === 'pricing-source-changed'
                            ? 'changed'
                            : 'failed');
                }
                return;
            }
            const body = await response.json();
            if (body === null || typeof body !== 'object'
                || ![body.version, body.updatedAt, body.models, body.aliasPatterns, body.usdExchangeRate]
                    .every(value => typeof value === 'number' && Number.isFinite(value))) {
                throw new Error('unexpected pricing sync response');
            }
            pricingTableChanged();
        }
        catch {
            if (mounted.current)
                setSyncError('failed');
        }
        finally {
            running.current = false;
            if (mounted.current)
                setSyncing(false);
        }
    };
    const storageWarning = associationStorageError !== undefined
        ? _jsx("p", { role: "status", children: t('pricing.associationStorageUnavailable') }) : null;
    const customStorageWarning = customPricingStorageError !== undefined
        ? _jsx("p", { role: "status", children: t('customPricing.storageUnavailable') }) : null;
    const costWarning = !costsAvailable(costState)
        ? costState === 'pricing-unavailable'
            ? (_jsxs("div", { className: styles['unavailableBanner'], "data-pricing-unavailable": "true", children: [_jsxs("p", { role: "status", className: styles['unavailableText'], children: [t('pricing.unavailable'), pricingUnavailableReason !== undefined ? ` ${t(`pricing.reason.${pricingUnavailableReason}`)}` : ''] }), _jsx("span", { className: styles['unavailableActions'], children: _jsx("button", { type: "button", className: styles['syncBtn'], disabled: syncing, onClick: () => { void triggerSync(); }, children: t(syncing ? 'card.pricingSync.running' : 'card.pricingSync.button') }) }), syncError !== null && (_jsx("p", { role: "alert", className: styles['syncError'], children: t(`card.pricingSync.${syncError}`) }))] }))
            : _jsx("p", { role: "status", children: t('pricing.historyIncomplete') })
        : null;
    const cloudNotice = cloudCoveredCustomPrices !== undefined && cloudCoveredCustomPrices.length > 0
        ? (_jsx(CloudCoveredCustomPricingNotice, { items: cloudCoveredCustomPrices, ...(ui !== null ? { onManage: () => ui.openCustomPricing() } : {}), t: t }))
        : null;
    return _jsxs(_Fragment, { children: [storageWarning, customStorageWarning, costWarning, cloudNotice] });
}
//# sourceMappingURL=PricingStatus.js.map