import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * The runtime-overhead card's row shape (browser half): one collapsed-by-
 * default row per auxiliary kind — the row carries the kind's aggregate
 * (calls · cost · tokens) and discloses its per-model lines on toggle — plus
 * one collapsed-by-default web-tools row that carries the total call count and
 * discloses its per-tool lines (`web_search`, `web_fetch`) on toggle. The
 * total line beneath the list covers the auxiliary kinds only: web tools
 * never join it, and any tokens a search reported are billed with the
 * ordinary request totals.
 *
 * @module token-usage/client/OverheadRows
 */
import { useState } from 'react';
import { costsAvailable } from "./PricingStatus.js";
import { totalTokens } from "./day.js";
import { auxCallCount, formatCost, formatTokens } from "./format.js";
import list from './UsageRows.module.css';
import styles from './OverheadRows.module.css';
/**
 * Render the overhead rows: one disclosure row per auxiliary kind, the
 * web-search row, then the auxiliary total line. A summary without auxiliary
 * requests — including an older host payload with no `aux` field at all —
 * renders the empty hint instead, unless the web-search layer has calls.
 * A web row renders one line: its call count.
 * @param props - the aux layer (possibly absent), the web-search layer
 *   (absent on legacy payloads), the cost state, the display currency view,
 *   and the locale translator.
 */
export function OverheadRows({ aux, web, costState, view, t }) {
    // Every kind and the web-tools row default to collapsed so the card stays
    // compact when several auxiliary categories or models are active; clicking a
    // row discloses its per-model / per-tool breakdown independently.
    const [expandedKinds, setExpandedKinds] = useState(() => new Set());
    const [webExpanded, setWebExpanded] = useState(false);
    const toggleKind = (auxKind) => {
        setExpandedKinds(previous => {
            const next = new Set(previous);
            if (next.has(auxKind))
                next.delete(auxKind);
            else
                next.add(auxKind);
            return next;
        });
    };
    const hasAux = aux !== undefined && auxCallCount(aux.total) > 0;
    const hasWeb = web !== undefined && web.calls > 0;
    if (!hasAux && !hasWeb) {
        return _jsx("p", { className: styles['muted'], children: t('aux.empty') });
    }
    const costText = (cost) => costsAvailable(costState) ? formatCost(cost, view) : '—';
    /** One drill-in line: model name ↔ calls · cost · tokens. */
    const modelLine = (model, requests, cost, tokens) => (_jsxs("span", { className: styles['dline'], children: [_jsx("span", { className: styles['dmodelName'], children: model }), _jsxs("span", { children: [t('aux.requestCount', { count: requests.toLocaleString() }), ' · ', costText(cost), ' · ', formatTokens(tokens)] })] }));
    return (_jsxs(_Fragment, { children: [_jsxs("div", { className: list['rows'], role: "list", "aria-label": t('aux.tab'), children: [(aux?.byKind ?? []).map(kindRow => {
                        const expanded = expandedKinds.has(kindRow.auxKind);
                        return (_jsxs("div", { className: styles['orow'], role: "listitem", children: [_jsxs("div", { className: styles['orowTop'], children: [_jsxs("button", { type: "button", className: styles['kindToggle'], "aria-expanded": expanded, onClick: () => toggleKind(kindRow.auxKind), children: [_jsx("span", { className: styles['chevron'], "aria-hidden": "true", children: "\u25B8" }), t(`aux.kind.${kindRow.auxKind}`)] }), _jsxs("span", { className: styles['onums'], children: [t('aux.requestCount', { count: auxCallCount(kindRow.totals).toLocaleString() }), ' · ', _jsx("span", { className: styles['onumsCost'], children: costText(kindRow.cost) }), ' · ', formatTokens(totalTokens(kindRow.totals))] })] }), expanded
                                    ? (_jsx("div", { className: styles['adetail'], children: (kindRow.byModel ?? []).map(modelRow => (_jsx("span", { children: modelLine(modelRow.model, auxCallCount(modelRow.totals), modelRow.cost, totalTokens(modelRow.totals)) }, `${kindRow.auxKind}:${modelRow.model}`))) }))
                                    : null] }, kindRow.auxKind));
                    }), hasWeb
                        ? (_jsxs("div", { className: styles['orow'], role: "listitem", children: [_jsxs("div", { className: styles['orowTop'], children: [_jsxs("button", { type: "button", className: styles['kindToggle'], "aria-expanded": webExpanded, onClick: () => setWebExpanded(previous => !previous), children: [_jsx("span", { className: styles['chevron'], "aria-hidden": "true", children: "\u25B8" }), t('web.title')] }), _jsx("span", { className: styles['onums'], children: t('web.calls', { count: web.calls.toLocaleString() }) })] }), webExpanded && (web.byTool?.length ?? 0) > 0
                                    ? (_jsx("div", { className: styles['adetail'], children: (web.byTool ?? []).map(toolRow => (_jsxs("span", { className: styles['dline'], children: [_jsx("span", { className: styles['dmodelName'], children: t(`web.tool.${toolRow.tool}`) }), _jsx("span", { children: t('web.calls', { count: toolRow.calls.toLocaleString() }) })] }, `web:${toolRow.tool}`))) }))
                                    : null] }, "web-tools"))
                        : null] }), hasAux
                ? (_jsxs("div", { className: styles['asum'], children: [_jsx("span", { children: t('aux.totalCount', { count: auxCallCount(aux.total).toLocaleString() }) }), _jsxs("span", { children: [_jsx("span", { className: styles['onumsCost'], children: costText(aux.cost) }), ' · ', formatTokens(totalTokens(aux.total))] })] }))
                : null] }));
}
//# sourceMappingURL=OverheadRows.js.map