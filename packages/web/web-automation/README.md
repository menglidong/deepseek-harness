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

`web_open` navigates to http(s) URLs in a deterministic per-session TaskSpace. `web_evaluate` executes page-context JavaScript via `page.evaluate` (never local Node `code_run`). `web_snapshot` reads ego's semantic snapshot. `web_screenshot` captures the page through CDP on the default surface (measured on ego lite 0.6.6.28: `fromSurface:false` returns a blank image) and writes the file under the state directory, returning its absolute path; `web_console` arms a page-context console collector and drains it. The system-prompt section names these tools as the session default and tells the model not to launch a second browser (Playwright, Puppeteer, headless chromium) for work they cover, so the live panel and action log keep tracking what actually happened. Tools serialize per session and surface explicit errors for timeouts and user-control states.

## Known Limitations and Deferred Work

MVP preview is view-only (about 4–5 fps screenshot polling inside one long-lived round), though the frame supports wheel zoom (1×–8×), drag panning while zoomed, and double-click to fit. Mouse/keyboard takeover inside the panel and runtime switching of named `--ego-server-name` environments are deferred. Mode switching (`tools` vs `script`) is evaluated at process startup. The `web_console` collector lives inside the page document, so arm it right after `web_open`; entries survive a same-origin navigation through `sessionStorage` but a storage-clearing reload drops them. When the preview worker keeps heartbeating without delivering a new frame, the tab reports the view as degraded with the timestamp of the last frame rather than claiming a live picture.
