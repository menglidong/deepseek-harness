---
description: "Built-in ego-backed web automation tools and right-Sidebar live view with an action log."
kind: "package-reference"
---

# @deepseek-ai/dsh-web-automation

English | [中文](README.zh.md)

## Summary

Runs browser automation on an installed official ego lite browser through native tools (`web_open`, `web_evaluate`, `web_screenshot`, `web_console`, and optional `web_snapshot`) and renders a live right-Sidebar tab with current-page preview, TaskSpace/Page chips, and an action table (`Action | Command | Time | Duration`).

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

The package is mounted by `apps/desktop-host/cordis.patch.yml` as the Host service and by `standard.patch.yml` (`@deepseek-ai/dsh-web-automation/tools`) inside the `standard` preset. Set `GAIA_DISABLE_WEB_AUTOMATION=1` to disable the whole feature. Set `GAIA_WEB_AUTOMATION_MODE=script` to switch back to the official `ego-browser` Skill script mode (which disables these native tools and removes `ego-browser` from `excludedSkills`).

ego lite itself is a separate official freeware application and is not bundled. When missing, the panel links to the official site (`https://lite.ego.app/`) for installation.

## Understand the implementation

The Host plugin binds a loopback-only HTTP ingest listener on an ephemeral port with a random per-worker Bearer token, starts a passive long-lived `ego-browser nodejs` worker per active session, and streams frames and action updates to the owner-authenticated `/api/web-automation/*` routes. The preset entry registers the tools and a system-prompt section on the preset scope and obtains the shared service through `ctx.reflect.provide('webAutomationService', ...)`.

## Model Experience

`web_open` navigates to http(s) URLs in a deterministic per-session TaskSpace. `web_evaluate` executes page-context JavaScript via `page.evaluate` (never local Node `code_run`). `web_snapshot` reads ego's semantic snapshot. `web_screenshot` captures the page through CDP on the default surface (measured on ego lite 0.6.6.28: `fromSurface:false` returns a blank image) and writes the file under the state directory, returning its absolute path; `web_console` arms a page-context console collector and drains it. Both the tool and the streamed preview raise legibility through a document-space `clip` instead of zooming the page: `scale` 1–3 (default 2) multiplies pixel density only, with output capped at 2048 px so a wide ego window cannot stream megabyte frames, and a window that is already wider than the cap stays at native pixels. Measured on ego lite 0.6.6.28, `clip` coordinates are page-space and off-screen content comes back unpainted, so the clip origin follows `scrollX`/`scrollY`; a viewport read that fails falls back to the clip-less capture rather than a blank picture. The system-prompt section names these tools as the session default and tells the model not to launch a second browser (Playwright, Puppeteer, headless chromium) for work they cover, so the live panel and action log keep tracking what actually happened. Tools serialize per session and surface explicit errors for timeouts and user-control states.

## Known Limitations and Deferred Work

MVP preview is view-only and polls screenshots inside one long-lived round (nominal 200 ms interval; measured 2–3 ticks/s on a wide window, and an unchanged page is deduped to roughly one frame per 1.5 s), though the frame supports wheel zoom anchored at the cursor (1×–8×), drag panning while zoomed, and double-click to fit. Native image dragging is disabled only while zoomed—otherwise a pan gesture starts a browser image drag whose dropped frame lands in the composer as an attachment—so fit-scale frames can still be dragged out as attachments. Mouse/keyboard takeover inside the panel and runtime switching of named `--ego-server-name` environments are deferred. Mode switching (`tools` vs `script`) is evaluated at process startup. The `web_console` collector lives inside the page document, so arm it right after `web_open`; entries survive a same-origin navigation through `sessionStorage` but a storage-clearing reload drops them. When the preview worker keeps heartbeating without delivering a new frame, the tab reports the view as degraded with the timestamp of the last frame rather than claiming a live picture. Preview events travel over a byte-backpressured SSE stream that delivers init/action events in order without loss and coalesces frames and state snapshots to their newest pending value, so a long-lived subscription never stops receiving frames or gets closed for having sent too much data; worker timeouts cover `listTaskSpaces`/`useTaskSpace`/`tabs` calls, any failed loop round exits the worker for host respawn, and a worker silent (no heartbeat or frame) for over 20 seconds is flagged degraded and recycled.
