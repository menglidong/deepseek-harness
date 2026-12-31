/** CLI entry for dsh-packager: modules / project / pack / verify / keys / build-local. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { parseNormalizeConfig } from './config.mjs'
import { renderTenantOverlay } from './overlay.mjs'
import { buildTenantProfile, buildTenantProfileBundle } from './tenant-profile.mjs'
import { loadPrivateKeyFromFile, publicKeyBase64, signPayload } from './signing.mjs'
import { DEFAULT_REGISTRY_PATH, loadRegistry, resolveSelection } from './modules.mjs'
import { parsePublicKeys, verifyBundle } from './verify.mjs'
import { writeDelivery } from './delivery.mjs'
import { goPrettyJson } from './util.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const TOOL_ROOT = resolve(here, '..')

const PROJECT_KEY_RE = /^[a-z0-9][a-z0-9_-]{0,127}$/u
const CUSTOMER_CODE_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/u
const KEY_ID_RE = /^[A-Za-z0-9._-]{1,64}$/u
const BRAND_APP_ID_RE = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/u
const BRAND_SCHEME_RE = /^[a-z][a-z0-9+.-]*$/u
const BRAND_NAME_UNSAFE_RE = /[<>:"/\\|?*\u0000-\u001f\u007f]/u

/**
 * Validate the per-customer install identity so customer builds can coexist with GAIA.
 * @param {object} cfg - Normalized ProjectConfig.
 * @param {string} projectKey - Customer project key.
 * @returns {{ appId: string, productName: string, protocolScheme: string }} Validated identity fields.
 */
export function validateBrandIdentity(cfg, projectKey) {
  const productName = String(cfg?.brand?.productName || '').trim()
  if (productName === '') throw new Error('brand.productName 不能为空')
  if ([...productName].length > 100) throw new Error('brand.productName 过长(>100)')
  if (BRAND_NAME_UNSAFE_RE.test(productName) || /[. ]$/u.test(productName)) {
    throw new Error('brand.productName 含 Windows 不安全字符，或末尾带点/空格')
  }
  if (productName.toLowerCase() === 'gaia') {
    throw new Error('brand.productName 不能为 GAIA（客户版需与 GAIA 区分；可写 "Acme 助手" 等）')
  }
  const appId = String(cfg?.brand?.appId || '').trim()
  if (appId === '') throw new Error('brand.appId 不能为空（客户构建需要独立应用标识，如 com.acme.dsh）')
  if (!BRAND_APP_ID_RE.test(appId)) throw new Error('brand.appId 必须为反向域名应用标识（如 com.acme.dsh）')
  if (appId.toLowerCase() === 'com.gaia.dsh') {
    throw new Error('brand.appId 不能复用 GAIA（com.gaia.dsh），否则本机会与 GAIA 冲突')
  }
  const protocolScheme = String(cfg?.brand?.protocol?.scheme || '').trim()
  if (protocolScheme === '') throw new Error('brand.protocol.scheme 不能为空（客户构建需要独立协议，如 acme）')
  if (!BRAND_SCHEME_RE.test(protocolScheme)) throw new Error('brand.protocol.scheme 格式非法（小写 URI scheme）')
  if (protocolScheme === 'gaia') throw new Error('brand.protocol.scheme 不能为 gaia（不能占用 GAIA 协议）')
  if (projectKey === 'gaia') throw new Error('projectKey 不能为 gaia（会与 GAIA 的 userData/安装前缀冲突）')
  return { appId, productName, protocolScheme }
}

function parseArgs(argv) {
  const positionals = []
  const flags = {}
  const booleans = new Set(['json', 'skip-verify', 'help', 'all', 'force', 'allow-dirty', 'skip-install', 'plan-only', 'dry-run', 'skip-toolchain-check', 'wait', 'no-fetch-delivery'])
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--') { positionals.push(...argv.slice(i + 1)); break }
    if (arg.startsWith('--')) {
      const name = arg.slice(2)
      if (name.includes('=')) {
        const idx = name.indexOf('=')
        flags[name.slice(0, idx)] = name.slice(idx + 1)
      } else if (booleans.has(name)) {
        flags[name] = true
      } else {
        const next = argv[i + 1]
        if (next === undefined || next.startsWith('--')) throw new Error(`参数 --${name} 缺少值`)
        flags[name] = next
        i++
      }
      continue
    }
    positionals.push(arg)
  }
  return { positionals, flags }
}

function fail(message) {
  process.stderr.write(`错误: ${message}\n`)
  process.exitCode = 1
}

function readJson(path, label) {
  if (!existsSync(path)) throw new Error(`${label} 不存在: ${path}`)
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (err) {
    throw new Error(`${label} 不是合法 JSON (${path}): ${err.message}`)
  }
}

function projectPaths(projectArg) {
  const projectDir = resolve(projectArg || '.')
  return {
    projectDir,
    projectPath: join(projectDir, 'project.json'),
    selectionPath: join(projectDir, 'selection.json'),
  }
}

/** Load, validate project.json + selection.json; return normalized model. */
export function loadProject(projectArg, registryPath = DEFAULT_REGISTRY_PATH) {
  const paths = projectPaths(projectArg)
  const project = readJson(paths.projectPath, 'project.json')
  if (project.schemaVersion !== 1) throw new Error('project.json schemaVersion 必须为 1')
  const customerCode = String(project.customerCode || '').trim()
  if (!CUSTOMER_CODE_RE.test(customerCode)) throw new Error('customerCode 非法（小写字母数字，允许 _-，最长 64）')
  const projectKey = String(project.projectKey || customerCode).trim()
  if (!PROJECT_KEY_RE.test(projectKey)) throw new Error('projectKey 非法（小写字母数字，允许 _-，最长 128）')
  const displayName = String(project.displayName || projectKey).trim()
  const tenantId = String(project.tenantId || projectKey).trim()
  const projectNo = String(project.projectNo || projectKey).trim()
  if (!displayName) throw new Error('displayName 不能为空')
  if (!tenantId) throw new Error('tenantId 不能为空')
  if (!projectNo) throw new Error('projectNo 不能为空')
  if (typeof project.configVersion !== 'number' || !Number.isSafeInteger(project.configVersion) || project.configVersion < 0) {
    throw new Error('configVersion 必须为非负整数')
  }
  const baseVersion = String(project.baseVersion || '').trim()
  const baseCompatRange = String(project.baseCompatRange || '*').trim() || '*'
  const keyId = String(project.keyId || 'tenant-1').trim()
  if (!KEY_ID_RE.test(keyId)) throw new Error('keyId 非法')
  if (project.config === undefined || project.config === null) throw new Error('project.json 缺少 config')
  const { cfg, prettyJson, configHash } = parseNormalizeConfig(JSON.stringify(project.config))
  const expectedCustomVersion = `${customerCode}.${project.configVersion}`
  if (cfg.build.customVersion !== expectedCustomVersion) {
    throw new Error(`build.customVersion 必须为 ${expectedCustomVersion}（规则 <customerCode>.<configVersion>）`)
  }
  validateBrandIdentity(cfg, projectKey)
  const selectionRaw = existsSync(paths.selectionPath) ? readJson(paths.selectionPath, 'selection.json') : {}
  const { registry } = loadRegistry(registryPath)
  const selection = resolveSelection(registry, selectionRaw.modules)
  return {
    paths,
    project: {
      customerCode,
      projectKey,
      displayName,
      tenantId,
      projectNo,
      configVersion: project.configVersion,
      baseVersion,
      baseCompatRange,
      keyId,
    },
    rawConfig: project.config,
    cfg,
    prettyConfigJson: prettyJson,
    configHash,
    registry,
    selection,
    selectionRaw,
  }
}

function defaultKeyPath() {
  return process.env.DSH_PACKAGER_KEY_FILE || join(TOOL_ROOT, 'keys', 'tenant-signing.key')
}

function cmdModules(flags) {
  const { registry } = loadRegistry(flags.registry ? resolve(flags.registry) : DEFAULT_REGISTRY_PATH)
  let modules = registry.modules
  if (flags.kind) modules = modules.filter(m => m.kind === flags.kind)
  if (flags.tier) modules = modules.filter(m => m.tier === flags.tier)
  if (flags.group) modules = modules.filter(m => m.group === flags.group)
  if (flags.json) {
    process.stdout.write(JSON.stringify(modules, null, 2) + '\n')
    return
  }
  const defaultIds = new Set(registry.modules.filter(m => m.default).map(m => m.id))
  const lines = [`模块注册表（base ${registry.source?.baseVersion || '?'}，共 ${registry.modules.length}，以下 ${modules.length}）`, '']
  byGroup(modules, (group, items) => {
    lines.push(`## ${group} (${items.length})`)
    for (const m of items) {
      const mark = defaultIds.has(m.id) ? '[x]' : '[ ]'
      const tier = m.tier.padEnd(2)
      lines.push(`${mark} ${tier} ${m.id.padEnd(44)} ${m.name?.zh || ''}${m.experimental ? ' (experimental)' : ''}`)
    }
    lines.push('')
  })
  process.stdout.write(lines.join('\n'))
}

function byGroup(modules, fn) {
  const groups = new Map()
  for (const m of modules) {
    if (!groups.has(m.group)) groups.set(m.group, [])
    groups.get(m.group).push(m)
  }
  for (const [group, items] of groups) fn(group, items)
}

function templateConfig({ customerCode, productName, companyName, origin }) {
  const slug = customerCode.replaceAll('_', '-')
  const scheme = /^[a-z]/u.test(slug) ? slug : `dsh-${slug}`
  return {
    schemaVersion: 1,
    brand: {
      productName,
      companyName,
      appId: `com.${slug}.dsh`,
      protocol: { name: productName, scheme },
      dataDirs: { dshHomeDirName: `.${customerCode}`, agentsHomeDirName: `.${customerCode}-agents` },
      feedbackEnabled: false,
      links: {},
    },
    runtime: {
      origin,
      baseURL: `${origin}/anthropic`,
      apiKeyRoute: true,
      apiKeyModels: [],
      customProvider: true,
      telemetry: { disabled: true },
      webTools: 'disabled',
    },
    distribution: { mode: 'offline', channel: 'stable', feedProjectKey: customerCode },
    plugins: { mode: 'builtin', marketBundle: 'disabled', officialCatalog: 'keep' },
    packaging: { mode: 'shared-base' },
    build: {
      pipeline: 'github-actions',
      dshVersion: '0.4.0-alpha.1',
      customVersion: `${customerCode}.1`,
      channel: 'stable',
      targets: ['win-x64'],
      unsigned: true,
    },
  }
}

function cmdProjectInit(flags) {
  if (!flags.dir) throw new Error('用法: project init --dir <目录> [--customer-code acme] [--display-name "ACME"]')
  const dir = resolve(flags.dir)
  const customerCode = String(flags['customer-code'] || 'acme').trim()
  if (!CUSTOMER_CODE_RE.test(customerCode)) throw new Error('--customer-code 非法')
  const displayName = String(flags['display-name'] || customerCode.toUpperCase())
  const productName = String(flags['product-name'] || displayName)
  const companyName = String(flags.company || displayName)
  const origin = String(flags.origin || 'https://api.example.com')
  mkdirSync(dir, { recursive: true })
  const projectPath = join(dir, 'project.json')
  const selectionPath = join(dir, 'selection.json')
  if (existsSync(projectPath) && !flags.force) throw new Error(`project.json 已存在（加 --force 覆盖）: ${projectPath}`)
  const baseVersion = String(flags['base-version'] || '0.4.0-alpha.1-base.21')
  const dshVersion = String(flags['dsh-version'] || baseVersion.split('-base')[0])
  const config = templateConfig({ customerCode, productName, companyName, origin })
  config.build.dshVersion = dshVersion
  const project = {
    schemaVersion: 1,
    customerCode,
    projectKey: customerCode,
    displayName,
    tenantId: customerCode,
    projectNo: customerCode,
    configVersion: 1,
    keyId: String(flags['key-id'] || 'tenant-1'),
    baseVersion,
    baseCompatRange: '*',
    config,
  }
  writeFileSync(projectPath, goPrettyJson(project) + '\n', 'utf8')
  if (!existsSync(selectionPath) || flags.force) {
    const { registry } = loadRegistry(DEFAULT_REGISTRY_PATH)
    const defaults = registry.modules.filter(m => m.default).map(m => m.id)
    writeFileSync(selectionPath, goPrettyJson({ modules: defaults }) + '\n', 'utf8')
  }
  process.stdout.write(`已生成项目模板: ${projectPath}\n已生成模块勾选: ${selectionPath}\n请修改 config（品牌/运行时地址/分发模式）后运行 project validate 与 pack。\n`)
}

function cmdProjectValidate(flags) {
  const model = loadProject(flags.project, flags.registry ? resolve(flags.registry) : DEFAULT_REGISTRY_PATH)
  const { project, cfg, configHash, selection } = model
  const summary = {
    ok: true,
    projectKey: project.projectKey,
    customerCode: project.customerCode,
    configVersion: project.configVersion,
    configHash,
    buildVersion: `${cfg.build.dshVersion}-${cfg.build.customVersion}`,
    baseVersion: project.baseVersion || undefined,
    modules: {
      selected: selection.selectedIds.length,
      enabledBundles: selection.enabledBundles.length,
      disabledHostRows: selection.disabledHostRows.length,
      autoDeps: selection.autoDeps,
      l2: selection.l2Modules.map(m => m.id),
      l3: selection.l3Modules.map(m => m.id),
    },
  }
  if (flags.json) {
    process.stdout.write(JSON.stringify(summary, null, 2) + '\n')
    return
  }
  process.stdout.write([
    `项目校验通过: ${project.projectKey} v${project.configVersion}`,
    `  configHash: ${configHash}`,
    `  构建版本: ${summary.buildVersion}`,
    `  品牌: ${cfg.brand.productName} · ${cfg.brand.companyName}`,
    `  runtime: ${cfg.runtime.origin} (${cfg.runtime.baseURL})`,
    `  分发: ${cfg.distribution.mode}/${cfg.distribution.channel}`,
    `  模块: 勾选 ${selection.selectedIds.length}，启用 bundle ${selection.enabledBundles.length}，关闭宿主行 ${selection.disabledHostRows.length}，L2 ${summary.modules.l2.length}，L3 ${summary.modules.l3.length}`,
    '',
  ].join('\n'))
}

export function packProject({ projectArg, outArg, keyFile, keyId, skipVerify = false, registryPath = DEFAULT_REGISTRY_PATH }) {
  const model = loadProject(projectArg, registryPath)
  const { project, cfg, configHash, selection } = model
  const resolvedKeyFile = resolve(keyFile || defaultKeyPath())
  if (!existsSync(resolvedKeyFile)) {
    throw new Error(`签名私钥不存在: ${resolvedKeyFile}（用 keys init 生成，或用 --key-file 指定）`)
  }
  const privateKey = loadPrivateKeyFromFile(resolvedKeyFile)
  const effectiveKeyId = keyId || project.keyId
  if (!KEY_ID_RE.test(effectiveKeyId)) throw new Error('keyId 非法')
  const pubB64 = publicKeyBase64(privateKey)

  const overlay = renderTenantOverlay(cfg, selection.disabledHostRows)
  const profile = buildTenantProfile({
    projectKey: project.projectKey,
    tenantId: project.tenantId,
    projectNo: project.projectNo,
    configVersion: project.configVersion,
    cfg,
    configHash,
    baseCompatRange: project.baseCompatRange,
    overlay,
    modulesManifest: selection.modulesManifest,
  })
  const { sha256, signature } = signPayload(profile.payloadJson, privateKey, effectiveKeyId)
  if (sha256 !== profile.sha256) throw new Error('内部错误: 摘要不一致')
  const bundleText = buildTenantProfileBundle(profile.payloadJson, sha256, signature)

  if (!skipVerify) {
    const keys = new Map([[effectiveKeyId, pubB64]])
    verifyBundle(bundleText, keys, project.baseVersion || undefined)
  }

  const outDir = resolve(outArg || join(model.paths.projectDir, 'dist', `v${project.configVersion}`))
  mkdirSync(outDir, { recursive: true })
  const delivery = writeDelivery({
    outDir,
    bundleFilename: profile.filename,
    bundleText,
    profile,
    project,
    cfg,
    configHash,
    selection,
    publicKeys: { [effectiveKeyId]: pubB64 },
  })
  return {
    outDir,
    bundleFile: join(outDir, profile.filename),
    bundleFilename: profile.filename,
    keyId: effectiveKeyId,
    publicKey: pubB64,
    configHash,
    payloadSha256: profile.sha256,
    bundleSha256: delivery.deliveryManifest.bundleSha256,
    signature,
    deliveryManifest: delivery.deliveryManifest,
    selection,
    cfg,
    project,
  }
}

function cmdPack(flags) {
  const result = packProject({
    projectArg: flags.project,
    outArg: flags.out,
    keyFile: flags['key-file'],
    keyId: flags['key-id'],
    skipVerify: Boolean(flags['skip-verify']),
    registryPath: flags.registry ? resolve(flags.registry) : DEFAULT_REGISTRY_PATH,
  })
  if (flags.json) {
    process.stdout.write(JSON.stringify({
      outDir: result.outDir,
      bundleFile: result.bundleFile,
      bundleSha256: result.bundleSha256,
      payloadSha256: result.payloadSha256,
      configHash: result.configHash,
      keyId: result.keyId,
      publicKey: result.publicKey,
      signature: result.signature,
    }, null, 2) + '\n')
    return
  }
  process.stdout.write([
    `打包完成: ${result.bundleFile}`,
    `  payload sha256: ${result.payloadSha256}`,
    `  bundle  sha256: ${result.bundleSha256}`,
    `  keyId: ${result.keyId}（公钥 ${result.publicKey}）`,
    `  交付目录: ${result.outDir}`,
    '',
  ].join('\n'))
}

function cmdVerify(flags) {
  if (!flags.bundle) throw new Error('用法: verify --bundle <bundle.json> (--public-key <b64> | --public-keys <json> | --public-keys-file <f>) [--base-version <v>]')
  const raw = readFileSync(resolve(flags.bundle), 'utf8')
  let keys
  if (flags['public-key']) {
    const keyId = flags['key-id'] || 'tenant-1'
    keys = new Map([[keyId, flags['public-key']]])
  } else if (flags['public-keys-file']) {
    keys = parsePublicKeys(readFileSync(resolve(flags['public-keys-file']), 'utf8'))
  } else if (flags['public-keys']) {
    keys = parsePublicKeys(flags['public-keys'])
  } else {
    throw new Error('verify 需要 --public-key、--public-keys 或 --public-keys-file')
  }
  let result
  let keyIdMismatch
  try {
    const parsed = JSON.parse(raw)
    const parts = String(parsed.signature || '').split(':')
    if (parts.length === 3 && !keys.has(parts[1]) && flags['public-key']) {
      keyIdMismatch = parts[1]
      keys = new Map([[parts[1], flags['public-key']]])
    }
  } catch { /* verifyBundle reports JSON error */ }
  result = verifyBundle(raw, keys, flags['base-version'] || undefined)
  const summary = {
    ok: true,
    keyId: result.keyId,
    projectKey: result.manifest.projectKey,
    configVersion: result.manifest.configVersion,
    configHash: result.manifest.configHash,
    baseCompatRange: result.manifest.baseCompatRange,
    files: [...result.files.keys()],
    modules: result.modulesManifest || null,
    payloadSha256: result.sha256,
  }
  if (flags.json) {
    process.stdout.write(JSON.stringify(summary, null, 2) + '\n')
    return
  }
  process.stdout.write([
    `验签通过: ${flags.bundle}`,
    `  keyId: ${summary.keyId}${keyIdMismatch ? `（按 --public-key 匹配实际 keyId ${keyIdMismatch}）` : ''}`,
    `  projectKey: ${summary.projectKey} v${summary.configVersion}`,
    `  configHash: ${summary.configHash}`,
    `  baseCompatRange: ${summary.baseCompatRange}`,
    `  files: ${summary.files.join(', ')}`,
    result.modulesManifest
      ? `  modules: enabledBundles=${result.modulesManifest.enabledBundles.length} disabledHostRows=${result.modulesManifest.disabledHostRows.length}`
      : '  modules: (无 tenant.modules.json)',
    '',
  ].join('\n'))
}

function cmdKeys(flags) {
  const action = flags._action || 'init'
  if (action !== 'init') throw new Error('用法: keys init [--out <path>]')
  const out = resolve(flags.out || defaultKeyPath())
  if (existsSync(out) && !flags.force) throw new Error(`私钥文件已存在（加 --force 覆盖）: ${out}`)
  mkdirSync(dirname(out), { recursive: true })
  const seed = randomBytes(32)
  writeFileSync(out, seed.toString('hex') + '\n', { encoding: 'utf8', mode: 0o600 })
  const privateKey = loadPrivateKeyFromFile(out)
  const pub = publicKeyBase64(privateKey)
  process.stdout.write([
    `已生成 Ed25519 签名私钥: ${out}`,
    `公钥（base64，32 字节原始公钥）: ${pub}`,
    `DshTenantPublicKeys 参考: {"${flags['key-id'] || 'tenant-1'}":"${pub}"}`,
    '注意：私钥仅保存在本机，勿入仓、勿进交付目录；请自行备份。',
    '',
  ].join('\n'))
}

function cmdBuildLocal(flags) {
  throw new Error('build-local 尚未实现（T5）')
}

export async function main(argv) {
  const { positionals, flags } = parseArgs(argv)
  const [command, sub, ...rest] = positionals
  if (!command || flags.help || command === 'help') {
    process.stdout.write([
      'dsh-packager — DSH 模块勾选打包工具',
      '',
      '用法:',
      '  modules list [--group <g>] [--tier L1|L2|L3] [--kind <k>] [--json]',
      '  project init --dir <目录> [--customer-code acme] [--display-name ACME] [--origin https://api.example.com]',
      '  project validate --project <目录> [--json]',
      '  keys init [--out <私钥路径>]',
      '  pack --project <目录> [--out <输出目录>] [--key-file <私钥>] [--key-id <id>] [--skip-verify] [--json]',
      '  verify --bundle <bundle> (--public-key <b64> | --public-keys <json> | --public-keys-file <f>) [--base-version <v>] [--json]',
      '  build-local --project <目录> [--repo <dsh-build>] [--out <目录>] [--key-file <私钥>] [--force-env]',
      '  cloud-build --project <目录> [--repo <owner/repo>] [--key-file <私钥>] [--wait] [--plan-only] [--json]',
      '',
      `默认注册表: ${DEFAULT_REGISTRY_PATH}`,
      `默认私钥: ${defaultKeyPath()}（可用环境变量 DSH_PACKAGER_KEY_FILE 覆盖）`,
      '',
    ].join('\n'))
    return
  }
  if (command === 'modules' && sub === 'list') { cmdModules(flags); return }
  if (command === 'project' && sub === 'init') { cmdProjectInit(flags); return }
  if (command === 'project' && sub === 'validate') { cmdProjectValidate(flags); return }
  if (command === 'pack') { cmdPack(flags); return }
  if (command === 'verify') { cmdVerify(flags); return }
  if (command === 'keys') { cmdKeys({ ...flags, _action: sub || 'init' }); return }
  if (command === 'build-local') {
    const mod = await import('./local-build.mjs')
    await mod.runBuildLocal({ flags, helper: { loadProject, defaultKeyPath } })
    return
  }
  if (command === 'cloud-build') {
    const mod = await import('./cloud-build.mjs')
    await mod.runCloudBuild({ flags })
    return
  }
  throw new Error(`未知命令: ${command}${sub ? ' ' + sub : ''}（用 --help 查看）`)
}

export function runCli(argv) {
  main(argv).catch(err => {
    fail(err && err.message ? err.message : String(err))
  })
}

export { TOOL_ROOT, defaultKeyPath, projectPaths }
