---
description: "内置 ego 驱动的网页自动化原生工具与右侧实时画面/操作记录面板。"
kind: "package-reference"
---

# @deepseek-ai/dsh-web-automation

[English](README.md) | 中文

## 概述

基于本机已安装的官方 ego lite 浏览器，通过原生工具（`web_open`、`web_evaluate`、`web_screenshot`、`web_console` 与可选的 `web_snapshot`）执行网页自动化，并在右侧栏 Tab 中实时渲染当前画面、TaskSpace/Page 标签 chips 与操作记录表（`操作名称 | 操作命令 | 时间 | 耗时`）。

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

`web_open` 在按会话确定的独立 TaskSpace 中打开 http(s) 地址。`web_evaluate` 通过 `page.evaluate` 在页面上下文执行 JS（不开放本地 Node `code_run`）。`web_snapshot` 读取 ego 的语义快照。`web_screenshot` 以 CDP 默认 surface 抓取页面（ego lite 0.6.6.28 实测：`fromSurface:false` 会得到空白图）并写入状态目录，返回文件绝对路径；`web_console` 在页面内挂载控制台采集器并取出结果。该工具与右侧推流都用文档坐标系的 `clip` 提升清晰度，而不是缩放页面：`scale` 取 1–3（默认 2）只提高像素密度，输出宽度封顶 2048 px，避免宽窗口把兆级帧塞进面板；窗口本身已宽于上限时保持原始像素不降采样。ego lite 0.6.6.28 实测 `clip` 用的是页面坐标且屏幕外区域尚未绘制，所以原点必须跟随 `scrollX`/`scrollY`，视口读取失败时退回不加 `clip` 的抓图而不是交出一张白图。系统提示段落把这些工具列为会话默认通道，并要求模型不要用 Playwright、Puppeteer 或无头 chromium 另起一个浏览器做这些工具能做的事，以保证右侧实时面板与操作记录始终跟随真实操作。工具在同一空间内串行执行，并对超时和用户接管状态返回明确错误信息。

## 已知限制与延期工作

MVP 预览为只读画面（在单个长驻轮次内轮询截图，标称帧距 200ms；宽窗口实测约 2～3 tick/s，页面内容没变时按约 1.5s 一笔去重），但画面支持以光标为中心的滚轮缩放（1×–8×）、放大后拖拽平移、双击还原适配。仅在放大态禁用原生图片拖拽（否则平移手势会变成浏览器拖图，落进输入框变成图片附件），适配态仍可直接把画面拖出作为附件。面板内鼠标键盘接管、以及运行时切换命名 `--ego-server-name` 环境留待后续阶段。模式切换（`tools` 与 `script`）在进程启动时求值生效。`web_console` 的采集器挂在页面文档上，需在 `web_open` 之后立刻装载才能观察后续动作；条目通过 `sessionStorage` 跨同源导航保留，但清存储的整页重载会丢失。预览 worker 仍在心跳却不再送帧时，Tab 会把画面标为重连中并显示最后一帧的时间，而不是继续声称画面实时。预览事件走带字节背压的 SSE 流（init/操作记录按序可靠送达、不丢消息，帧与状态快照只保留最新一份），不会因累计发送字节过多而丢帧或掐断连接；worker 内 `listTaskSpaces`/`useTaskSpace`/`tabs` 均带超时，任一轮失败即退出交宿主拉起新进程，超过 20 秒没有任何心跳或帧的 worker 会被标为重连中并回收重启。
