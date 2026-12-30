---
description: "内置 ego 驱动的网页自动化原生工具与右侧实时画面/操作记录面板。"
kind: "package-reference"
---

# @deepseek-ai/dsh-web-automation

[English](README.md) | 中文

## 概述

基于本机已安装的官方 ego lite 浏览器，通过原生工具（`web_open`、`web_evaluate` 与可选的 `web_snapshot`）执行网页自动化，并在右侧栏 Tab 中实时渲染当前画面、TaskSpace/Page 标签 chips 与操作记录表（`操作名称 | 操作命令 | 时间 | 耗时`）。

## 目录

- [使用本包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用本包

包由 `apps/desktop-host/cordis.patch.yml` 挂载为 Host 服务，并由 `standard.patch.yml`（`@deepseek-ai/dsh-web-automation/tools`）在 `standard` preset 内挂载工具。设置 `GAIA_DISABLE_WEB_AUTOMATION=1` 可整体停用。设置 `GAIA_WEB_AUTOMATION_MODE=script` 可切回官方 `ego-browser` Skill 脚本模式（此时关闭原生工具，并把 `ego-browser` 从 `excludedSkills` 中移除）。

ego lite 本体是独立的官方免费软件，不随包捆绑分发。未安装时，面板提供官网链接（`https://lite.ego.app/`）引导用户安装。

## 了解实现

Host 插件在 `127.0.0.1` 随机端口监听仅回环可达的帧接收接口，并校验每个预览 worker 独立的随机 Bearer token；每个活跃会话启动一个被动长驻 `ego-browser nodejs` worker，通过 owner 鉴权的 `/api/web-automation/*` 路由向右侧 Tab 推送画面与操作事件。preset 入口在 preset 作用域注册工具与系统提示段落，并通过 `ctx.reflect.provide('webAutomationService', ...)` 共享同一个 Host 服务实例。

## 模型体验

`web_open` 在按会话确定的独立 TaskSpace 中打开 http(s) 地址。`web_evaluate` 通过 `page.evaluate` 在页面上下文执行 JS（不开放本地 Node `code_run`）。`web_snapshot` 读取 ego 的语义快照。工具在同一空间内串行执行，并对超时和用户接管状态返回明确错误信息。

## 已知限制与延期工作

MVP 预览为只读画面（在单个长驻轮次内以约 4～5fps 轮询截图）。面板内鼠标键盘接管、以及运行时切换命名 `--ego-server-name` 环境留待后续阶段。模式切换（`tools` 与 `script`）在进程启动时求值生效。
