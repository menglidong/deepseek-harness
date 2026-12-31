/** Delivery directory writer: inspect copies, checksums, manifest and handoff notes. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { goPrettyJson, sha256Hex } from './util.mjs'

function writeFile(path, content) {
  writeFileSync(path, content, 'utf8')
  return { path, size: Buffer.byteLength(content, 'utf8'), sha256: sha256Hex(content) }
}

/**
 * @param {object} opts
 * @param {string} opts.outDir
 * @param {string} opts.bundleFilename
 * @param {string} opts.bundleText
 * @param {object} opts.profile output of buildTenantProfile
 * @param {object} opts.project project metadata { projectKey, tenantId, projectNo, configVersion, customerCode, displayName }
 * @param {object} opts.cfg normalized config
 * @param {object} opts.configHash
 * @param {object} opts.selection resolveSelection output
 * @param {object} [opts.publicKeys] optional { keyId: base64 } (public only)
 */
export function writeDelivery({
  outDir,
  bundleFilename,
  bundleText,
  profile,
  project,
  cfg,
  configHash,
  selection,
  publicKeys,
}) {
  const inspectDir = join(outDir, 'inspect')
  mkdirSync(inspectDir, { recursive: true })

  const written = []
  const bundleInfo = writeFile(join(outDir, bundleFilename), bundleText)
  written.push({ path: bundleFilename, ...bundleInfo })
  const inspectFiles = {
    'inspect/tenant-profile.json': profile.profileJson,
    'inspect/tenant.cordis.patch.yml': profile.overlayYaml,
    'inspect/config.normalized.json': goPrettyJson(cfg),
  }
  if (selection?.modulesManifest) {
    inspectFiles['inspect/tenant.modules.json'] = goPrettyJson(selection.modulesManifest)
  }
  for (const [rel, content] of Object.entries(inspectFiles)) {
    const info = writeFile(join(outDir, rel), content)
    written.push({ path: rel, size: info.size, sha256: info.sha256 })
  }

  const generatedAt = new Date().toISOString()
  const deliveryManifest = {
    schemaVersion: 1,
    generatedAt,
    projectKey: project.projectKey,
    customerCode: project.customerCode || '',
    displayName: project.displayName || '',
    tenantId: project.tenantId,
    projectNo: project.projectNo,
    configVersion: project.configVersion,
    configHash,
    bundleFile: bundleFilename,
    bundleSha256: sha256Hex(bundleText),
    payloadSha256: profile.sha256,
    signature: bundleText.includes('"signature"') ? JSON.parse(bundleText).signature : undefined,
    base: {
      dshVersion: cfg.build.dshVersion,
      customVersion: cfg.build.customVersion,
      channel: cfg.build.channel,
      targets: cfg.build.targets,
      unsigned: cfg.build.unsigned,
      pipeline: cfg.build.pipeline,
      packagingMode: cfg.packaging.mode,
    },
    modules: {
      selected: selection.selectedIds,
      autoDeps: selection.autoDeps,
      enabledBundles: selection.enabledBundles,
      disabledHostRows: selection.disabledHostRows,
      l2: selection.l2Modules.map(m => m.id),
      l3: selection.l3Modules.map(m => m.id),
      manifestIncluded: Boolean(selection.modulesManifest),
    },
    ...(publicKeys ? { publicKeys } : {}),
    files: written.map(f => ({ path: f.path, sha256: f.sha256, size: f.size })),
  }
  const manifestText = goPrettyJson(deliveryManifest) + '\n'
  writeFile(join(outDir, 'delivery-manifest.json'), manifestText)
  const checksumLines = [...written.map(f => `${f.sha256}  ${f.path}`),
    `${sha256Hex(manifestText)}  delivery-manifest.json`].join('\n')
  writeFile(join(outDir, 'checksums.txt'), checksumLines + '\n')

  const md = renderDeliveryMd({ project, cfg, profile, selection, bundleFilename, deliveryManifest })
  writeFile(join(outDir, 'delivery.md'), md)

  return { deliveryManifest, files: written, outDir }
}

function renderDeliveryMd({ project, cfg, profile, selection, bundleFilename, deliveryManifest }) {
  const lines = []
  lines.push(`# ${project.displayName || cfg.brand.productName} · 定制交付说明`)
  lines.push('')
  lines.push(`- 客户编码：\`${project.customerCode || project.projectKey}\``)
  lines.push(`- 项目标识：\`${project.projectKey}\`（tenantId \`${project.tenantId}\`，projectNo \`${project.projectNo}\`）`)
  lines.push(`- 配置版本：v${project.configVersion}（configHash \`${deliveryManifest.configHash}\`）`)
  lines.push(`- 品牌：${cfg.brand.productName} · ${cfg.brand.companyName}`)
  lines.push(`- 运行时 origin：${cfg.runtime.origin}`)
  lines.push(`- 分发模式：${cfg.distribution.mode} / ${cfg.distribution.channel}`)
  lines.push(`- 基座：dshVersion ${cfg.build.dshVersion}，customVersion ${cfg.build.customVersion}，目标 ${cfg.build.targets.join(', ')}`)
  lines.push('')
  lines.push('## 1. 租户配置包')
  lines.push('')
  lines.push(`- 文件：\`${bundleFilename}\`（Ed25519 签名，摘要 \`${deliveryManifest.payloadSha256}\`）`)
  lines.push(`- bundle sha256：\`${deliveryManifest.bundleSha256}\``)
  lines.push('')
  lines.push('安装方式（三选一，按优先级）：')
  lines.push('')
  lines.push('1. 环境变量 `DSH_TENANT_PROFILE=<bundle 文件完整路径>`（仅调试/验证用）')
  lines.push('2. 稳定目录：Windows `C:\\ProgramData\\gaia-dsh\\tenant-profile.json` 或 `%APPDATA%\\gaia-dsh\\tenant-profile.json`；macOS `/Library/Application Support/gaia-dsh/`；Linux `/etc/gaia-dsh/`')
  lines.push('3. 若为定制安装包构建，则已内嵌 `resources/tenant-profile.json`，无需额外放文件')
  lines.push('')
  lines.push('## 2. 模块勾选')
  lines.push('')
  lines.push(`- 已启用可选插件（${selection.enabledBundles.length}）：${selection.enabledBundles.length ? selection.enabledBundles.map(b => `\`${b}\``).join('、') : '无'}`)
  lines.push(`- 已关闭桌面宿主模块：${selection.disabledHostRows.length ? selection.disabledHostRows.map(r => `\`${r}\``).join('、') : '无'}`)
  if (selection.autoDeps.length > 0) {
    lines.push(`- 自动补依赖：${selection.autoDeps.map(d => `\`${d.dependsOn}\`（因 \`${d.module}\`）`).join('、')}`)
  }
  lines.push('')
  if (selection.l2Modules.length > 0) {
    lines.push('### 构建期资源（L2）')
    lines.push('')
    for (const m of selection.l2Modules) lines.push(`- \`${m.id}\`：${m.name.zh}（${m.apply?.path || ''}）`)
    lines.push('')
  }
  if (selection.l3Modules.length > 0) {
    lines.push('### 分发期目录（L3，不随包内置）')
    lines.push('')
    for (const m of selection.l3Modules) lines.push(`- \`${m.id}\`：${m.name.zh}`)
    lines.push('')
  }
  lines.push('## 3. 交付清单与核验')
  lines.push('')
  lines.push('- `delivery-manifest.json`：机器可读交付清单（含 bundle sha256、configHash、模块清单）')
  lines.push('- `checksums.txt`：本目录所有产物 sha256')
  lines.push('- `inspect/`：`tenant-profile.json`、`tenant.cordis.patch.yml`、`tenant.modules.json`、`config.normalized.json`（仅供人工核对，不是运行期入口）')
  lines.push('')
  lines.push('复核命令：`node bin/dsh-packager.mjs verify --bundle <bundle 文件> --public-key <base64 公钥> [--base-version <基座版本>]`')
  lines.push('')
  lines.push('> 私钥只保存在打包人本机，禁止放入本交付目录或随包分发。')
  lines.push('')
  return lines.join('\n')
}
