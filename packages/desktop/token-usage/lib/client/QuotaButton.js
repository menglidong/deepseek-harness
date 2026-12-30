import { jsxs as _jsxs, jsx as _jsx, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Input-bar quota button (browser half): a 28×28 round trigger registered
 * into the `conversation.input.right` slot (it renders left of the model
 * chip — the host's fixed tool-row order). The glyph is a remaining-share
 * ring (ContextMeter family) colored by the finest window's POOL level —
 * a gateway's several keys of one vendor share one budget, so the ring
 * reads that pool's mean share and its availability. Clicking opens a
 * width-tiered popup (amount-only 200px / one progress bar 232px / two
 * bars 320px) centered on the button with the current provider's quota
 * windows: progress columns (5 小时 / 每周) for coding-plan providers, an
 * amount row for balance providers.
 *
 * The provider follows the model CHIP's live selection (the shell's
 * model-selection service reports the host's next selection before any
 * request is sent); without that service the host falls back to the last
 * request's provider, else the default selection.
 *
 * The button SELF-GATES: it renders nothing while the host cannot
 * determine a provider (`no-provider`), the provider has no quota adapter
 * (`unsupported`), or the feature is off (`disabled`) — switching
 * providers makes it appear again. A supported provider whose query fails
 * KEEPS the button and shows the error with a retry inside the panel.
 *
 * The hover hint reads provider name + the finest window's exact
 * remaining figure (percent, or the amount when no ratio exists). It MUST
 * ride the shared HoverHint's body portal: the composer seat is a
 * `position: sticky` box carrying `will-change: transform` while the
 * conversation is active, which makes it the containing block of the
 * (otherwise viewport-positioned) fixed bubble. Rendered in place, the
 * bubble lands inside `[data-conversation-scroll]`, grows that scroller's
 * scrollWidth (its `overflow-y: auto` computes `overflow-x: auto` too) and
 * a horizontal scrollbar shrinks the content box — the sticky composer
 * jumps up, the button slides out from under the pointer, the bubble
 * unmounts, everything falls back, and the hover re-arms the same cycle.
 * The portal puts the bubble under `<body>` (viewport containing block,
 * fixed, pointer-events: none, viewport-clamped), where it can no longer
 * contribute to the transcript's scroll extents.
 *
 * The interaction copies ContextMeter verbatim (click toggles, document
 * pointerdown outside closes, Escape closes); mutual exclusion with the
 * ContextMeter panel falls out of both components' outside-close
 * handlers — opening one closes the other on its next pointerdown.
 *
 * @module token-usage/client/QuotaButton
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { QUOTA_PATH } from "../wire.js";
import { localizedProviderLabel } from "./format.js";
import { HoverHint } from "./HoverHint.js";
import { useAsyncResource } from "./async-resource.js";
import { errorText, finestQuotaWindow, formatQuotaClock, groupQuotaWindows, poolQuotaWindows, quotaIconFillShare, quotaPoolSeverityOf, quotaRemainingPercent, quotaTriggerFigure, quotaUsedPercent, } from "./quota-format.js";
export { errorText } from "./quota-format.js";
import { QuotaWindowColumn } from "./QuotaWindowColumn.js";
import { GlmResetCardsRow } from "./GlmResetCardsRow.js";
import { useColorSchemeMirror } from "./use-color-scheme.js";
import { useComposerPortalPanel } from "./use-composer-portal-panel.js";
import styles from './QuotaButton.module.css';
/** The poll cadence fallback (seconds) while no payload has named one. */
const DEFAULT_POLL_SEC = 60;
/** Panel width tiers (px), by how much the windows paint: a lone amount
 * reads at a glance, one progress bar needs breathing room, two bars (the
 * 5-hour + weekly coding plans, or a long error body) the full plate. Kept
 * in sync with the CSS max-width clamp. */
const PANEL_WIDTH_BALANCE = 200;
const PANEL_WIDTH_SINGLE = 232;
const PANEL_WIDTH_FULL = 320;
const PANEL_VIEWPORT_MARGIN = 16;
/**
 * Render the input-bar quota button for the active session's provider.
 * @param props - the framework session id, the locale seat, and the
 * optional model-directory holder (the chip's live selection).
 * @returns the trigger + panel, or null while hidden (see the module note).
 */
export function QuotaButton({ sessionId, t, modelDirectory }) {
    const rootRef = useRef(null);
    const panelRef = useRef(null);
    useColorSchemeMirror(rootRef);
    const [open, setOpen] = useState(false);
    // The provider + model the chip currently selects — the host-reported NEXT
    // selection, live before any request is sent. Seeded synchronously (the
    // chip's directory has usually loaded by the time this button mounts),
    // then kept live through the store subscription; absent when the shell's
    // model-selection service is unavailable or has not loaded yet, in which
    // case the host falls back to its own resolution (last request, else
    // the default provider).
    const modelService = modelDirectory?.service;
    const readChipSelection = () => {
        if (sessionId === '' || modelService === undefined)
            return undefined;
        try {
            return modelService.directoryFor(sessionId).store.getSnapshot().current ?? undefined;
        }
        catch {
            // An unresolvable session scope (e.g. a transient subagent address)
            // simply contributes no hint.
            return undefined;
        }
    };
    const [chipSelection, setChipSelection] = useState(readChipSelection);
    useEffect(() => {
        // Re-seed on session/service change, then subscribe for chip switches.
        setChipSelection(readChipSelection());
        if (sessionId === '' || modelService === undefined)
            return;
        let directory;
        try {
            directory = modelService.directoryFor(sessionId);
        }
        catch {
            return;
        }
        return directory.store.subscribe(() => { setChipSelection(readChipSelection()); });
        // The synchronous reader is intentionally not a dep: it closes over the
        // two deps below and would re-run the effect on every render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sessionId, modelService]);
    const scopeKey = `${sessionId}\t${chipSelection?.provider ?? ''}\t${chipSelection?.model ?? ''}`;
    const [resource, retry] = useAsyncResource(signal => fetchQuotaPayload(sessionId, chipSelection?.provider, chipSelection?.model, signal), [sessionId, chipSelection?.provider, chipSelection?.model],
    // Clear the previous provider/model snapshot immediately on scope switches
    // so an old ring/percent never lingers while the new target resolves (or
    // turns out to be unsupported).
    { silentAfterFirst: true, resetOnScopeChange: true, retryToken: 0, scopeKey });
    const payload = resource.status === 'ready' ? resource.value : null;
    // The width tier follows what the windows paint (amount-only / one bar /
    // two bars — see {@link panelWidthOf}); errors read the full plate.
    const panelWidth = panelWidthOf(payload);
    // The cadence follows the host's config (stamped on every payload); the
    // fallback only covers the very first polls. Stop background polling when
    // the feature (or optional `token-usage-quota` sub-component) is disabled
    // or the active provider has no adapter; switching session or model still
    // probes once, allowing hot re-enable.
    const stopPolling = payload === null
        || payload.status === 'disabled'
        || payload.status === 'no-provider'
        || payload.status === 'unsupported';
    const pollMs = (payload?.intervalSec ?? DEFAULT_POLL_SEC) * 1000;
    useEffect(() => {
        if (stopPolling)
            return;
        const timer = setInterval(retry, pollMs);
        return () => { clearInterval(timer); };
    }, [stopPolling, pollMs, retry]);
    // Visible only for a determinable, adapter-backed provider; errors keep
    // the button (the panel carries them).
    const visible = payload !== null && (payload.status === 'ok' || payload.status === 'error');
    // A provider switch (or a turn to unsupported) mid-panel closes it.
    useEffect(() => {
        if (!visible && open)
            setOpen(false);
    }, [visible, open]);
    // Body-portaled fixed placement (escapes composerSeat's `will-change: transform`
    // and `z-index: 9` stacking context so wide panels never extend
    // `[data-conversation-scroll]` horizontally), outside-pointer/Escape
    // dismissal, and dark-mode color-scheme mirroring.
    const panelStyle = useComposerPortalPanel({
        open,
        anchorRef: rootRef,
        panelRef,
        width: panelWidth,
        onClose: () => { setOpen(false); },
        margin: PANEL_VIEWPORT_MARGIN,
    });
    if (!visible || payload === null)
        return null;
    const windows = payload.status === 'ok' ? payload.windows : [];
    // The trigger reads the POOLED level of the finest tier. A gateway
    // holding several keys of ONE vendor family serves them
    // interchangeably (it routes to whichever key still has room), so the
    // pool's mean remaining share is the level the traffic actually
    // feels — one exhausted key no longer paints the whole vendor red.
    // Cross-vendor pools stay apart (each keeps its own level), and a
    // payload without pools reads exactly as before.
    const pooled = poolQuotaWindows(windows);
    const finest = finestQuotaWindow(pooled);
    const severity = finest === undefined ? 'ok' : quotaPoolSeverityOf(finest);
    const isError = payload.status === 'error';
    const isSetupError = isError && (payload.error.kind === 'no-credential'
        || payload.error.kind === 'signed-out'
        || payload.error.reason === 'missing-credential'
        || payload.error.reason === 'signed-out');
    const triggerClass = [styles.trigger];
    if (isError) {
        triggerClass.push(isSetupError ? styles['icon-warn'] : styles['icon-error']);
    }
    else if (severity === 'warn') {
        triggerClass.push(styles['icon-warn']);
    }
    else if (severity === 'exhausted') {
        triggerClass.push(styles['icon-exhausted']);
    }
    else if (finest !== undefined && quotaRemainingPercent(finest) !== undefined) {
        // A healthy ratio window (or an amount WITH a total, ratio-colored the
        // same way) reads green, completing the traffic light; an absolute
        // amount without a total stays neutral — it colors only at ≤ 0 (red).
        triggerClass.push(styles['icon-ok']);
    }
    const triggerClassName = triggerClass.join(' ').trim();
    const triggerTone = isError
        ? (isSetupError ? 'amber' : 'error')
        : (severity === 'warn' || severity === 'exhausted' ? 'amber' : 'neutral');
    // The hover tooltip carries the exact figure the ring approximates:
    // provider name + the finest window's remaining share (its amount when
    // no ratio exists); error payloads keep provider name + clear status cue.
    const providerLabel = localizedProviderLabel(payload.provider, payload.providerName, t);
    const figure = quotaTriggerFigure(finest);
    let triggerTip;
    if (isError) {
        if (payload.error.kind === 'no-credential' || payload.error.reason === 'missing-credential') {
            triggerTip = t('quota.triggerErrorNoCredential', { name: providerLabel });
        }
        else if (payload.error.kind === 'signed-out' || payload.error.reason === 'signed-out') {
            triggerTip = t('quota.triggerErrorSignedOut', { name: providerLabel });
        }
        else {
            triggerTip = t('quota.triggerErrorFailed', { name: providerLabel });
        }
    }
    else {
        triggerTip = figure === undefined
            ? t('quota.trigger')
            : finest !== undefined && finest.peerCount > 1
                ? t('quota.triggerSummaryPooled', {
                    name: providerLabel,
                    figure,
                    count: finest.peerCount,
                })
                : t('quota.triggerSummary', { name: providerLabel, figure });
    }
    const panel = open
        ? (_jsxs("div", { ref: panelRef, className: styles.panel, role: "dialog", "aria-label": t('quota.panel'), style: panelStyle, children: [_jsxs("div", { className: styles.header, children: [_jsxs("span", { className: styles.title, children: [providerLabel, payload.status === 'ok' && payload.planTier !== undefined
                                    ? _jsxs("span", { className: styles.plan, children: [" \u00B7 ", payload.planTier] })
                                    : null] }), !isSetupError
                            ? (_jsx("span", { className: styles.updated, children: t('quota.updatedAt', { time: formatQuotaClock(payload.fetchedAt) }) }))
                            : null] }), payload.status === 'error'
                    ? (_jsxs("div", { className: styles.error, children: [_jsx("span", { className: styles.errorText, children: errorText(payload.error, t) }), _jsx("button", { type: "button", className: styles.retry, onClick: retry, children: t('quota.retry') })] }))
                    : (_jsxs(_Fragment, { children: [_jsx(QuotaCardGroups, { windows: payload.windows, t: t }), _jsx(GlmResetCardsRow, { resetCards: payload.resetCards, t: t, compact: true })] }))] }))
        : null;
    return (_jsxs("span", { ref: rootRef, className: styles.root, children: [_jsx(HoverHint, { label: triggerTip, side: "top", tone: triggerTone, disabled: open, children: _jsx("button", { type: "button", className: triggerClassName, "aria-haspopup": "dialog", "aria-expanded": open, "aria-label": t('quota.trigger'),
                    // Opening refreshes (the host's TTL cache keeps it cheap);
                    // closing does not — the poll cadence covers the data.
                    onClick: () => { if (!open)
                        retry(); setOpen(!open); }, children: _jsx(QuotaGlyph, { share: quotaIconFillShare(finest) }) }) }), panel !== null && (typeof document !== 'undefined' ? createPortal(panel, document.body) : panel)] }));
}
/**
 * The panel's window body: one group per quota CARD (a gateway payload
 * aggregates several upstream accounts — each window carries its card's
 * title), a card title heading each; a single-card (or card-less) payload
 * renders the flat grid as before, so the plain providers' panels do not
 * change shape.
 */
function QuotaCardGroups({ windows, t }) {
    const groups = groupQuotaWindows(windows);
    if (groups.length <= 1) {
        const flat = groups[0]?.windows ?? [];
        return (_jsx("div", { className: styles.grid, style: { '--cols': String(Math.min(flat.length, 3)) }, children: flat.map((window, index) => _jsx(QuotaWindowColumn, { window: window, t: t, styles: styles }, `${window.tier}:${String(index)}`)) }));
    }
    return (_jsx(_Fragment, { children: groups.map((group, gi) => (_jsxs("div", { className: styles.cardGroup, children: [_jsx("div", { className: styles.cardTitle, children: group.card }), _jsx("div", { className: styles.grid, style: { '--cols': String(Math.min(group.windows.length, 3)) }, children: group.windows.map((window, index) => _jsx(QuotaWindowColumn, { window: window, t: t, styles: styles }, `${window.tier}:${String(index)}`)) })] }, group.card ?? String(gi)))) }));
}
/** Ring geometry matches ContextMeter: 14px viewBox, r 5.5, 2px stroke.
 * Circumference feeds the remaining-share dasharray, starting at 12
 * o'clock. A 0 share omits the fill stroke — a round cap at 0 would still
 * paint a dot. */
const RING_R = 5.5;
const RING_C = 2 * Math.PI * RING_R;
/** Round caps paint half a stroke width beyond each dash end; their
 * combined reach is what the dash compensation subtracts, so the painted
 * arc (dash + caps) equals the nominal share and the caps cannot seal the
 * 12-o'clock gap. */
const RING_CAP_REACH = 2;
/** The trigger glyph: a ContextMeter-family donut whose fill arc is the
 * remaining share of the finest window. Color comes from the button's
 * severity class (`currentColor`); this only draws the arc. */
function QuotaGlyph({ share }) {
    const clamped = Math.min(1, Math.max(0, share));
    // Cap compensation: round caps extend the painted arc by RING_CAP_REACH,
    // which sealed any gap under ~5.8% of the ring (a 1% gap rendered
    // pixel-identical to a full one). Shortening the dash keeps the gap open
    // at the ring's rims — any nonzero usage stays visible — while the
    // centerline gap stays linear in the remaining share. A full share keeps
    // the entire circumference (compensated caps would only touch at one
    // point, leaving a rim notch that reads as ~98%); an arc no longer than
    // the cap reach skips the compensation (a dash ≤ 0 paints nothing and
    // would drop the nub).
    const nominal = clamped * RING_C;
    const dashLen = clamped >= 1 ? RING_C
        : nominal <= RING_CAP_REACH ? nominal
            : nominal - RING_CAP_REACH;
    return (_jsxs("svg", { viewBox: "0 0 14 14", width: "14", height: "14", "aria-hidden": "true", children: [_jsx("circle", { cx: "7", cy: "7", r: RING_R, fill: "none", stroke: "currentColor", strokeWidth: "2", opacity: "0.22" }), clamped > 0
                ? (_jsx("circle", { cx: "7", cy: "7", r: RING_R, fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: clamped < 1 ? 'round' : 'butt', strokeDasharray: `${dashLen.toFixed(3)} ${RING_C.toFixed(3)}`, transform: "rotate(-90 7 7)" }))
                : null] }));
}
/** The panel's width tier for one payload: what the windows PAINT decides —
 * a lone amount (no computable bar, the API-key DeepSeek shape) reads at
 * the minimal plate, two amount purses (account recharge + bonus) the
 * full plate, one bar (a weekly-only plan, or a balance with a spend
 * total like OpenRouter) the middle one, two or more bars the full plate.
 * A multi-card gateway payload (several upstream accounts) always reads
 * the full plate — the card headings need the room. Errors and payloads
 * without windows read the full plate (their copy runs long). */
function panelWidthOf(payload) {
    if (payload === null || payload.status !== 'ok')
        return PANEL_WIDTH_FULL;
    if (new Set(payload.windows.map(window => window.card ?? '')).size > 1)
        return PANEL_WIDTH_FULL;
    const bars = payload.windows.filter(window => quotaUsedPercent(window) !== undefined).length;
    if (bars === 0) {
        // One amount (the API-key DeepSeek shape) stays the minimal plate.
        // Two purses (recharge + bonus) need the full plate so both labels fit.
        if (payload.windows.length === 1)
            return PANEL_WIDTH_BALANCE;
        return PANEL_WIDTH_FULL;
    }
    return bars === 1 ? PANEL_WIDTH_SINGLE : PANEL_WIDTH_FULL;
}
/** Defensive shape check: a misrouted response must not paint the button. */
function looksLikeQuotaPayload(value) {
    return typeof value === 'object' && value !== null
        && typeof value.status === 'string'
        && typeof value.intervalSec === 'number';
}
/**
 * Fetch the quota payload for the active session, naming the chip-selected
 * provider and model when known. Throws on transport failure or a payload that
 * does not look like one, so the hook can keep the previous render
 * (silentAfterFirst) or stay hidden (first failure).
 */
async function fetchQuotaPayload(sessionId, provider, model, signal) {
    const params = new URLSearchParams();
    if (sessionId !== '')
        params.set('session', sessionId);
    if (provider !== undefined && provider !== '')
        params.set('provider', provider);
    if (provider !== undefined && provider !== '' && model !== undefined && model !== '')
        params.set('model', model);
    const encoded = params.toString();
    const query = encoded === '' ? '' : `?${encoded}`;
    const response = await fetch(QUOTA_PATH + query, {
        headers: { accept: 'application/json' },
        signal,
    });
    // When the optional `token-usage-quota` sub-component is switched off, the
    // route is absent (404). Treat 404 as disabled so the button stays hidden
    // without retrying.
    if (response.status === 404)
        return { status: 'disabled', intervalSec: 60 };
    if (!response.ok)
        throw new Error(`HTTP ${String(response.status)}`);
    const value = await response.json();
    if (!looksLikeQuotaPayload(value))
        throw new Error('unexpected quota response');
    return value;
}
//# sourceMappingURL=QuotaButton.js.map