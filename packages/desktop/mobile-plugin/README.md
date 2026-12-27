# dsh-mobile-plugin（GAIA fork）

这是 DeepSeek Harness 桌面端的移动端接入插件（`dsh-mobile-plugin`）的 GAIA 内部维护分支，基于 [WNLUO/dsh-mobile-plugin](https://github.com/WNLUO/dsh-mobile-plugin)（MIT，上游提交 `fcf382a` / `0.5.223`）fork 并做白标与安全收敛。

本 fork 的主要改动：

- **默认安全配置**：远程控制 `enabled:false`、直连隧道 `tailcatEnabled:false`、公用中转保底 `publicRelayFallback:false`、ZeroNews 自动维护 `zeroNewsAutoMaintain:false`、桌面「远程电脑」图标 `desktopComputerIcon:false`；保留手机入口 `desktopPhoneIcon:true`。
- **关闭自更新、OTA 与外部更新源**：插件随 GAIA 基座版本发布；`dshMobilePluginRuntime.check` 返回无更新、`apply` 拒绝自行更新，启动不再定时查询，OTA 中转与 npm/GitHub 拉取均停用。
- **关闭在线反馈与公用中转外联**：移除上游反馈平台与 GitHub 之外的反馈渠道，反馈接口返回 503；公用中转清单源置空，默认不发起拉取。
- **清理上游推广位与旧网络配置**：移除 AI-HUB / ModelGo / InfiStar 赞助合作位、官方 App 下载入口、自动更新卡片、Star/赞助按钮及阿里云推广链接；面板收敛为 GAIA 账号模式——账号绑定、手机扫码登录、远程控制开关、流量、已入网设备与网关连接状态，不再展示上游配对二维码、服务商线路（ZeroNews/Cloudflare）与自定义网络/一键搭建入口。
- **运行时品牌中性化**：日志前缀、健康检查服务名、面板相关文案改为中性/GAIA 命名。

> 是否启用远程控制由用户在面板中显式开启。GAIA 桌面基座默认挂载本插件时，建议保持默认文件 `$DSH_HOME/relay.json` 与 `$DSH_HOME/storages/mobile-plugin/auto-update.json` 的安全缺省值，并提供基座级应急停用开关 `GAIA_DISABLE_MOBILE_PLUGIN=1`。

## 面板构建

面板源码在 `React/`：

```bash
cd React
pnpm install
pnpm run build   # 产出 lib/panel/index.html
```

## 配置

- 配置文件：`$DSH_HOME/relay.json`、`$DSH_HOME/storages/mobile-plugin/auto-update.json`
- 默认关闭远程控制与所有自动外联；桌面已登录网关账号时自动绑定本机，手机 App 可用账号密码或在面板展示的一次性登录二维码扫码登录（120 秒有效、单次消费）。
- 手机与主机需同属一个网关账号；网关地址与部署级密钥由租户配置或运维 `relay.json` 预置，不在面板暴露编辑。
- 请勿外传登录二维码或账号凭据；旧配对接口（`/api/relay/pairing` 等）已退役并固定返回 410。

## 许可与归属

MIT。原始版权归 WNLUO 所有，详见 `LICENSE` 与 `NOTICE.md`。本 fork 与上游作者无隶属或背书关系。
