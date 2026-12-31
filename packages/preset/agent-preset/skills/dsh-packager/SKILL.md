---
name: dsh-packager
description: 给客户按需定制 DSH（GAIA）安装包与租户配置包的打包技能。当用户要求"给某个客户打包""按模块勾选打包""生成签名租户配置包""本机打安装包""校验/验签租户配置包""列出可打包模块"时使用。流程：问清客户信息 → 展示模块勾选清单 → 写 selection.json → project validate → pack（Ed25519 签名 + tenant.modules.json）→ 可选 build-local 本地构建安装包 → verify → 输出交付目录（不泄露私钥）。
metadata:
  version: "0.1.0"
  date: "2026-12-31"
---

# dsh-packager · 按客户需求勾选模块打包

本技能自带 CLI（`scripts/dsh-packager/`，入口 `bin/dsh-packager.mjs`，仅需 Node.js ≥ 22、零第三方依赖）。
在 DSH 工作台里使用时：若技能目录只读（如位于安装包 asar 内），先把整个 `scripts/dsh-packager/` 拷贝到可写工作目录（例如 `<工作区>/.dsh-packager/`），再在下面命令里用该路径执行 `node <路径>/bin/dsh-packager.mjs ...`。

## 0. 安全纪律（必须遵守）

- 签名私钥只存在用户本机（默认 `keys/tenant-signing.key`，或 `--key-file` / 环境变量 `DSH_PACKAGER_KEY_FILE`）。**禁止**把私钥内容贴进对话、写进 `project.json`、`delivery/`、bundle、日志或 stdout。
- 公钥（base64，32 字节原始 Ed25519 公钥）可以公开；登记进基座构建的 `DSH_TENANT_PUBLIC_KEYS`。
- 交付目录只含：签名 bundle、`inspect/`、`delivery.md`、`delivery-manifest.json`、`checksums.txt`。
- 不改动既有 base 打包升级规则：`base` 发布版本仍为 `<dshVersion>-base.<rev>`；本工具给客户打的新包用 `<dshVersion>-<customerCode>.<rev>`，其中 `<rev> = configVersion`（即 `build.customVersion = <customerCode>.<configVersion>`，改配置递增 `configVersion` 自动递增）。
- 本机缺 Windows 打包工具链（pwsh 7 + VS C++ build tools）时用第 8 步 `cloud-build` 走 GitHub 云构建；私钥仍只在本机 `pack` 时使用。

## 1. 需要向用户问清的信息

| 字段 | 说明 | 示例 |
|---|---|---|
| 客户编码 `customerCode` | 小写字母数字 `_` `-`，最长 64；决定 `customVersion` 前缀与默认 projectKey | `acme` |
| 展示名 `displayName` | 项目显示名 | `Acme 公司` |
| 产品名 `brand.productName` / 公司名 `brand.companyName` | 品牌文案；`productName` 不能为 `GAIA`，含 Windows 非法字符会报错 | `Acme 助手` / `Acme 公司` |
| 应用标识 `brand.appId` | **必填**，反向域名格式，不能复用 `com.gaia.dsh` | `com.acme.dsh` |
| 唤醒协议 `brand.protocol.scheme` / `name` | **必填**，小写 URI scheme，不能复用 `gaia` | `acme` / `Acme 助手` |
| 运行时地址 `runtime.origin` | 客户使用的网关 origin（HTTP(S) 纯 origin） | `https://api.acme.com` |
| 分发模式 `distribution.mode` | `offline` / `public-feed`（需 `feedProjectKey`）/ `self-hosted` | `self-hosted` |
| 移动端中转 `mobile`（可选） | `relayUrl`（默认 `<runtime.origin>/relay`）、`registerSecret`（与网关 `mobileRelay.registerSecret` 一致，16–512 位可见 ASCII）、`enabled`（默认 `false`，首次落盘后仍由用户在移动插件面板开启） | `{"relayUrl":"https://dsh-gateway.mldong.com/relay","registerSecret":"<网关密钥>","enabled":false}` |
| 基座版本 `baseVersion` | 当前基座，如 `0.4.0-alpha.1-base.21` | 同左 |
| 模块勾选 | 第 3 步清单里用户勾选的模块 id | 见 `selection.json` |

### 1.1 客户版与 GAIA 本机共存（身份隔离）

客户构建默认按「独立安装身份」打包，可与本机 GAIA 同时安装、同时运行，互不覆盖安装目录/快捷方式/用户数据/协议：

| 项 | GAIA（本机自用，保持不变） | 客户构建（由项目配置派生） | 示例（acme） |
|---|---|---|---|
| 显示名/快捷方式 | `GAIA` | `brand.productName` | `Acme 助手` |
| 应用标识（卸载项 GUID/NSIS appId） | `com.gaia.dsh` | `brand.appId`（必填） | `com.acme.dsh` |
| 安装目录与 exe | `gaia.exe` / `%LOCALAPPDATA%\Programs\gaia` | `<projectKey 去下划线>-` 前缀 | `acme.exe` / `%LOCALAPPDATA%\Programs\acme` |
| Electron userData / 更新缓存 | `%APPDATA%\gaia-dsh-desktop` | `%APPDATA%\<projectKey>-dsh-desktop` | `%APPDATA%\acme-dsh-desktop` |
| 唤醒协议 | `gaia://` | `brand.protocol.scheme://` | `acme://` |
| 租户配置引导目录 | `%APPDATA%\gaia-dsh\` / `%ProgramData%\gaia-dsh\` | `%APPDATA%\<projectKey>-dsh\` | `%APPDATA%\acme-dsh\` |
| 业务数据目录 | `~/.gaia`、`~/.gaia-agents` | `brand.dataDirs` | `~/.acme`、`~/.acme-agents` |
| 安装包文件名前缀 | `gaia-` | `<projectKey>-` | `acme-` |

要点：
- `project init` 会按客户编码自动生成 `brand.appId = com.<slug>.dsh`、`brand.protocol = { name: productName, scheme: <slug 或 dsh-slug> }`；手改配置时也必须保留这两个字段且不能与 GAIA 冲突，否则 `project validate`/`pack` 直接报错。
- 客户版构建使用 `DSH_TENANT_BRANDED_IDENTITY=1`（`build-local` 与云端 workflow 已内置），GAIA 自身构建不启用该开关，故本机 GAIA 包身份不变。
- 客户版 `extraMetadata` 会写入 `dshTenantProfileDir=<projectKey>-dsh`，运行时按它查找/落盘引导配置包，不会误读本机 GAIA 的 `gaia-dsh\tenant-profile.json`。
- 分发与更新：`offline` 关闭自动更新/策略查询；`public-feed` 必须填写 `distribution.feedProjectKey`（小写字母数字 `_` `-`，1–64 位，如 `acme`），feed 地址为 `<feedOrigin>/dsh-desk/feeds/<feedProjectKey>/<target>/`，策略请求附带 `project_key=<feedProjectKey>`；`self-hosted` 或不填 `feedProjectKey` 仍走 GAIA 旧路径 `/dsh-desk/feeds/<target>/`。
  - 网关现已支持 GAIA 与客户版共用同一 origin（如 `https://dsh-gateway.mldong.com`）：GAIA 上传发布/策略 `project_key` 留空（legacy），客户版上传发布填对应 `project_key` 且 `/admin/policy` 用同一项目键保存强制更新文案；两边 feed、二进制与策略互不串。
  - 仍未部署该共享能力的旧网关只能走 legacy 路径，不能共用 origin；若网关版本未知，先核对 `gateway-contract.md` §8 或用独立 origin。客户版上传到网关 Releases 时必须填 `project_key`，否则会混入 GAIA legacy feed。
- 品牌定制度：欢迎页字标与文案、窗口标题、侧栏品牌名已随 `brand.productName` 替换；**应用/托盘/安装程序图标仍为 GAIA 图形**，命令行管理菜单在客户版中隐藏（避免 `gaia.cmd` 冲突与品牌串味）。
- 工作台/应用中心：`host:desktop-workbenches` 默认连 `https://dsh.mldong.com` 的 GAIA 应用中心，且 `tenantId` 需在平台后端存在对应项目才能完成短时换票；客户尚无专属平台目录时建议不勾选该模块，避免界面出现 GAIA 起步应用。
- 移动端：`mobile` 配置只预置桌面插件的 `relay.json`（中转地址/注册密钥/默认开关）；客户版与 GAIA 共用同一网关账号模式时可直接兼容现有 GAIA 移动 App，但现有 App 仍为 GAIA 品牌/包名/更新通道，独立客户 App 需另行品牌构建。

## 2. 初始化项目（仅首次）

```bash
node bin/dsh-packager.mjs project init --dir <项目目录> \
  --customer-code acme --display-name "Acme 公司" \
  --product-name "Acme 助手" --company "Acme 公司" \
  --origin https://api.acme.com --base-version 0.4.0-alpha.1-base.21
```

生成 `<项目目录>/project.json`（含 `config`：schemaVersion=1 完整配置、独立 `brand.appId` 与 `brand.protocol.scheme`）与 `selection.json`（默认勾选）。
随后按第 1 步信息修改 `project.json`（如 `distribution.mode`、`runtime.apiKeyRoute`、`runtime.customProvider` 等；`customVersion` 保持 `<customerCode>.<rev>`）。

若客户已有目录，直接读取其中的 `project.json` / `selection.json`。

`build.customVersion` 必须等于 `<customerCode>.<configVersion>`（校验不通过直接报错）；改配置或勾选时递增 `project.json` 的 `configVersion` 并同步 `build.customVersion`。

## 3. 展示模块清单并让用户勾选

```bash
node bin/dsh-packager.mjs modules list            # 全量分组，[x]=默认勾选
node bin/dsh-packager.mjs modules list --tier L1  # 只看可运行期开关的模块
node bin/dsh-packager.mjs modules list --group optional-bundles --json
```

把清单按分组用中文表格展示给用户，等用户确认要勾选的模块 id；把**完整勾选结果**写入 `selection.json`：

```json
{ "modules": ["host:desktop-workbenches", "host:dsh-mobile", "bundle:@deepseek-ai/dsh-timeline", "packager:default"] }
```

勾选语义（务必向用户解释）：

| 模块类型（id 前缀） | 效果 | 生效层级 |
|---|---|---|
| `host:*` 桌面宿主插件 | 未勾选 → overlay 追加 `- id: <row>\n  disabled: true`（`remote-config` 若已被 telemetry 关闭则去重） | L1（base.21 即生效） |
| `bundle:*` 官方可选插件（18 个，已随 base 安装包携带） | 勾选 → `tenant.modules.json` 的 `enabledBundles`（base.22+ 启动时并入 profile bundles；base.21 只验签、忽略第三文件） | L1（base.22+） |
| `skill:*` 内置技能 | 勾选 → 记录 L2 构建期资源（已在安装包内的随包存在；缺失需构建处理） | L2 |
| `packager:default` 打包技能 | 勾选 → `build-local` 把本技能目录嵌入 `agent-preset/skills/dsh-packager` | L2 |
| `connector:*` / `on-demand:*` / `micro-app:*` | 不随包内置，写入交付说明（分发期目录） | L3 |

依赖（如 `skill:skill-authoring` → `host:dsh-mobile`）会自动补齐并在结果里提示；未知 id 或冲突会直接报错。

## 4. 校验项目与选择

```bash
node bin/dsh-packager.mjs project validate --project <项目目录> --json
```

出错时把 `错误: ...` 原文反馈给用户并修正 `project.json` / `selection.json`，通过后再进入下一步。

## 5. 生成签名租户配置包

私钥选择顺序：`--key-file` → 环境变量 `DSH_PACKAGER_KEY_FILE` → 默认 `keys/tenant-signing.key`。
若用户本机还没有私钥：`node bin/dsh-packager.mjs keys init [--out <路径>] [--key-id tenant-1]`，把输出的**公钥**记录到用户文档里（不要记录私钥）。

```bash
node bin/dsh-packager.mjs pack --project <项目目录> --json
```

产物在 `<项目目录>/dist/v<configVersion>/`：
- `tenant-profile-<projectKey>-v<N>.json`：运行期签名 bundle（Ed25519 对 payloadJson 的 32 字节 sha256 摘要签名）
- `inspect/tenant-profile.json`、`inspect/tenant.cordis.patch.yml`、`inspect/tenant.modules.json`、`inspect/config.normalized.json`
- `delivery.md`、`delivery-manifest.json`、`checksums.txt`

`pack` 默认自动验签一次（`--skip-verify` 可关）。修改配置或勾选后递增 `project.json` 的 `configVersion` 再打包（或 `--out` 另存）。

## 6. 本地构建客户安装包（可选，较慢）

```bash
node bin/dsh-packager.mjs build-local --project <项目目录> --repo G:/mldong-bot/dsh-build --json
```

- 需要 Node 24（`D:\develop\nvm\v24.22.3`）、pnpm 11、PowerShell 7（`pwsh`）与 Visual Studio C++ build tools（`vswhere` + MSVC）；缺任一项会在预检直接报错，请改用构建主机/云端出包。需干净的 `dsh-build` 工作树（工具会检查，确认风险可加 `--allow-dirty`）。先跑 `--plan-only` 可只打印计划不构建。
- 构建版本默认 `<dshVersion>-<customerCode>.<rev>`（如 `0.4.0-alpha.1-acme.1`），写 `DSH_PLATFORM_BUILD_VERSION`、`DSH_DESKTOP_ALLOW_PLATFORM_VERSION=1`、`DSH_TENANT_BRANDED_IDENTITY=1`、`DSH_TENANT_PUBLIC_KEYS`、`DSH_TENANT_PROFILE_B64`。
- 若勾选了 `packager:default`，构建前把本技能拷入 `packages/preset/agent-preset/skills/dsh-packager/`，构建后还原。
- 产物收集到 `<项目目录>/dist/v<N>/installer/`（安装器 + 校验和 + 构建信息）。

## 7. 验签与交付

```bash
node bin/dsh-packager.mjs verify --bundle <bundle.json> --public-key <base64> --base-version <基座版本> --json
```

## 8. GitHub 云构建（本机无工具链时用这个）

前置：本机有 `gh` 登录（或环境变量 `GITHUB_TOKEN`/`GH_TOKEN`），以及七牛凭据 `QINIU_ACCESS_KEY` / `QINIU_SECRET_KEY` / `QINIU_BUCKET` / `QINIU_CDN_HOST`（环境变量或未入仓的 `keys/qiniu.env`）。构建机跑 fork 默认分支 `master`（不需要按客户指定分支），workflow 会自动下载七牛上的请求清单并按其 JSON 配置打包。

```bash
node bin/dsh-packager.mjs cloud-build --project <项目目录> --key-file <私钥> [--wait] [--json]
```

流程：
1. 先在本机 `pack` 生成签名 bundle（私钥只用于这一步）。
2. 生成请求清单并上传七牛 `dsh-build-requests/<requestId>/request.json`（`requestId=<UTC日期>-<customerCode>-<随机8位hex>`）。
3. 触发 GitHub workflow `build-desktop-customer-win-x64.yml`，只传 `request_id` + `request_sha256`。
4. 加 `--wait` 会轮询 run 直到完成，并从七牛 `dsh-deliveries/<customerCode>/<buildVersion>/` 拉回 `dsh-customer-build-report.json` 与 `checksums.txt` 复核，结果写入 `dist/vN/cloud-build.json` 与 `delivery-manifest.json` 的 `cloudBuild` 段。
5. 交付给客户：七牛 `https://<CDN_HOST>/dsh-deliveries/<customerCode>/<buildVersion>/` 下的安装器与校验文件；GitHub Actions Artifact 另存 30 天备份。

先加 `--plan-only` 可只打印计划与 requestId 不实际上传/触发。`buildVersion` 必须等于 `<dshVersion>-<customerCode>.<configVersion>`（rev = configVersion）；构建机当前 `master` 的 product version 必须与项目 `dshVersion` 一致，否则 workflow 校验会失败并提示更新。

## 9. 交付说明

交付给用户时说明：
1. 把 bundle 放到客户机器 `C:\ProgramData\gaia-dsh\tenant-profile.json`（或 `%APPDATA%\gaia-dsh\tenant-profile.json`；macOS `/Library/Application Support/gaia-dsh/`；Linux `/etc/gaia-dsh/`），或直接给内嵌了该 bundle 的定制安装包。
2. 交付目录里只有 `<项目目录>/dist/v<N>/` 的内容；**私钥与 `keys/` 目录不在其中**。
3. 客户续期/改配置：改 `project.json` → 递增 `configVersion` → 重新 `pack`，把新 bundle 覆盖到客户稳定目录即可（无需重装）。
