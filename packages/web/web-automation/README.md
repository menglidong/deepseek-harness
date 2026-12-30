---
description: "Built-in ego-backed web automation tools and right-Sidebar live view with an action log."
kind: "package-reference"
---

# @deepseek-ai/dsh-web-automation

English | [中文](README.zh.md)

## Summary

Runs browser automation on an installed official ego lite browser through native tools (`web_open`, `web_evaluate`, and optional `web_snapshot`) and renders a live right-Sidebar tab with current-page preview, TaskSpace/Page chips, and an action table (`Action | Command | Time | Duration`).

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

`web_open` navigates to http(s) URLs in a deterministic per-session TaskSpace. `web_evaluate` executes page-context JavaScript via `page.evaluate` (never local Node `code_run`). `web_snapshot` reads ego's semantic snapshot. Tools serialize per session and surface explicit errors for timeouts and user-control states.

## Known Limitations and Deferred Work

MVP preview is view-only (about 4–5 fps screenshot polling inside one long-lived round). Mouse/keyboard takeover inside the panel and runtime switching of named `--ego-server-name` environments are deferred. Mode switching (`tools` vs `script`) is evaluated at process startup.
