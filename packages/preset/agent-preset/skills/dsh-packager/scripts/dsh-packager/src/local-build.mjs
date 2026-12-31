/**
 * Local customer installer build (T5): preflight, write .env.windows, embed
 * packager skill when selected, run the existing unsigned win-x64 packaging
 * pipeline with a customer build version, verify embedded tenant resources,
 * and collect artifacts into <project>/dist/vN/installer/.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { sha256Hex } from './util.mjs'
import { packProject } from './cli.mjs'
import { stageSkill } from './skill-pack.mjs'

const DEFAULT_REPO = 'G:/mldong-bot/dsh-build'
const DEFAULT_NODE24 = 'D:/develop/nvm/v24.22.3/node.exe'
const PACKAGER_SKILL_REL = 'packages/preset/agent-preset/skills/dsh-packager'
const BUILD_VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z._+-]{0,127}$/u

function log(message) {
  process.stdout.write(`[build-local] ${message}\n`)
}

function quoteCmdArg(arg) {
  return /^[A-Za-z0-9_./:=+\\-]+$/u.test(arg) ? arg : `"${arg.replace(/"/gu, '\\"')}"`
}

function run(command, args, { cwd, env, allowFail = false, inherit = false } = {}) {
  let spawnCmd = command
  let spawnArgs = args
  if (process.platform === 'win32') {
    spawnCmd = process.env.ComSpec || 'cmd.exe'
    spawnArgs = ['/d', '/s', '/c', [command, ...args].map(quoteCmdArg).join(' ')]
  }
  const result = spawnSync(spawnCmd, spawnArgs, {
    cwd,
    env,
    stdio: inherit ? 'inherit' : 'pipe',
    encoding: 'utf8',
    windowsHide: false,
  })
  if (result.error) {
    if (allowFail) return { status: 1, stdout: '', stderr: String(result.error) }
    throw new Error(`执行失败: ${command} ${args.join(' ')}: ${result.error.message}`)
  }
  if (result.status !== 0 && !allowFail) {
    const tail = `${result.stdout || ''}\n${result.stderr || ''}`.trim().split(/\r?\n/u).slice(-25).join('\n')
    throw new Error(`命令失败 (exit ${result.status}): ${command} ${args.join(' ')}\n${tail}`)
  }
  return { status: result.status, stdout: result.stdout || '', stderr: result.stderr || '' }
}

function resolveNode24(env) {
  const candidates = [
    env.DSH_PACKAGER_NODE24,
    DEFAULT_NODE24,
    process.execPath,
  ].filter(Boolean)
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue
    const res = spawnSync(candidate, ['-v'], { encoding: 'utf8' })
    if (res.status !== 0) continue
    const version = res.stdout.trim()
    const major = Number(version.replace(/^v/u, '').split('.')[0])
    if (major >= 24) return { nodeExe: candidate, version }
  }
  throw new Error(`未找到 Node.js >= 24（候选: ${candidates.join(', ')}）；可用 DSH_PACKAGER_NODE24 指定`)
}

/** Build the environment used by pnpm/native build/package commands. */
function buildEnv({ nodeExe, extra = {} }) {
  const nodeDir = dirname(nodeExe)
  const env = { ...process.env }
  const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') || 'PATH'
  const currentPath = env[pathKey] || ''
  env[pathKey] = currentPath.toLowerCase().startsWith(nodeDir.toLowerCase()) ? currentPath : `${nodeDir};${currentPath}`
  delete env.NODE_OPTIONS
  return { ...env, ...extra }
}

function envWindowsContent({ cfg }) {
  const origin = cfg.distribution.feedOrigin || cfg.runtime.origin
  const cdn = new URL(origin).host
  const appId = String(cfg.brand.appId || '').trim()
  if (appId === '') throw new Error('项目配置缺少 brand.appId；客户构建需要独立应用标识，不能回落 GAIA')
  const scheme = String(cfg.brand.protocol?.scheme || '').trim()
  if (scheme === '') throw new Error('项目配置缺少 brand.protocol.scheme；客户构建需要独立协议，不能占用 gaia://')
  return [
    `DSH_DESKTOP_APP_ID=${appId}`,
    'DSH_DESKTOP_AUTO_UPDATE_ENV=production',
    'DSH_DESKTOP_UNSIGNED_UPDATE_FEED=1',
    `DOWNLOAD_PROD_ORIGIN=https://${cdn}`,
    'DSH_DESKTOP_MANDATORY_UPDATE_TEST_ORIGIN=https://harness-test.deepseek.com',
    `DSH_DESKTOP_MANDATORY_UPDATE_PROD_ORIGIN=https://${cdn}`,
  ].join('\r\n') + '\r\n'
}

function gitDirty(repo) {
  const res = spawnSync('git', ['-C', repo, 'status', '--porcelain'], { encoding: 'utf8' })
  if (res.status !== 0) return []
  return res.stdout.split(/\r?\n/u).filter(line => line.trim() !== '')
}

/** Mirror the packaging sequence preflight (pwsh 7 + VS C++ build tools) to fail fast. */
function checkToolchain(env) {
  const missing = []
  const pwsh = spawnSync('pwsh', ['-NoLogo', '-NoProfile', '-Command', '$PSVersionTable.PSVersion.Major'], {
    env, encoding: 'utf8',
  })
  if (pwsh.error || pwsh.status !== 0 || Number(pwsh.stdout.trim()) < 7) {
    missing.push('pwsh：需要 PowerShell 7（PATH 中可用）')
  }
  const vswhere = join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe')
  if (!existsSync(vswhere)) {
    missing.push('vswhere：需要 Visual Studio Installer（vswhere.exe）')
    missing.push('MSVC：需要 Visual Studio C++ build tools（Microsoft.VisualStudio.Component.VC.Tools.x86.x64）')
  }
  return missing
}

function copyDirContents(sourceDir, targetDir) {
  mkdirSync(targetDir, { recursive: true })
  for (const entry of readdirSync(sourceDir, { withFileTypes: true })) {
    const from = join(sourceDir, entry.name)
    const to = join(targetDir, entry.name)
    if (entry.isDirectory()) cpSync(from, to, { recursive: true })
    else copyFileSync(from, to)
  }
}

function withPackagerSkill(repo, enabled) {
  if (!enabled) return () => {}
  const target = join(repo, PACKAGER_SKILL_REL)
  const backup = `${target}.bak-build-local-${Date.now()}`
  const hadExisting = existsSync(target)
  if (hadExisting) renameSync(target, backup)
  const stageRoot = mkdtempSync(join(tmpdir(), 'dsh-packager-embed-'))
  const staged = stageSkill(stageRoot)
  for (const entry of readdirSync(staged, { withFileTypes: true })) {
    const from = join(staged, entry.name)
    const to = join(target, entry.name)
    if (entry.isDirectory()) cpSync(from, to, { recursive: true })
    else { mkdirSync(target, { recursive: true }); copyFileSync(from, to) }
  }
  log(`已嵌入打包技能: ${target}（构建结束后还原）`)
  return () => {
    rmSync(target, { recursive: true, force: true })
    rmSync(stageRoot, { recursive: true, force: true })
    if (hadExisting) renameSync(backup, target)
  }
}

function withEnvWindows(repo, content) {
  const envPath = join(repo, 'apps', 'desktop', '.env.windows')
  const existing = existsSync(envPath) ? readFileSync(envPath, 'utf8') : undefined
  writeFileSync(envPath, content, 'utf8')
  return () => {
    if (existing === undefined) rmSync(envPath, { force: true })
    else writeFileSync(envPath, existing, 'utf8')
  }
}

function verifyEmbeddedResources(unpackedDir, { bundleText, keyId }) {
  const resourcesDir = join(unpackedDir, 'resources')
  const profilePath = join(resourcesDir, 'tenant-profile.json')
  const keysPath = join(resourcesDir, 'tenant-public-keys.json')
  const asarPath = join(resourcesDir, 'app.asar')
  if (!existsSync(profilePath)) throw new Error(`安装目录缺少内嵌 tenant-profile.json: ${profilePath}`)
  if (!existsSync(keysPath)) throw new Error(`安装目录缺少内嵌 tenant-public-keys.json: ${keysPath}`)
  if (!existsSync(asarPath)) throw new Error(`安装目录缺少 app.asar: ${asarPath}`)
  const embeddedProfile = readFileSync(profilePath, 'utf8')
  if (embeddedProfile !== bundleText) throw new Error('内嵌 tenant-profile.json 与本次生成的 bundle 不一致')
  const keys = JSON.parse(readFileSync(keysPath, 'utf8'))
  if (typeof keys[keyId] !== 'string' || keys[keyId].trim() === '') {
    throw new Error(`内嵌 tenant-public-keys.json 缺少 keyId ${keyId}`)
  }
  return {
    tenantProfilePath: profilePath,
    tenantProfileSha256: sha256Hex(embeddedProfile),
    keyId,
    appAsarBytes: statSync(asarPath).size,
  }
}

export async function runBuildLocal({ flags, helper }) {
  const repo = resolve(flags.repo || DEFAULT_REPO)
  const projectArg = flags.project || '.'
  const planOnly = Boolean(flags['plan-only'] || flags['dry-run'])

  if (!existsSync(join(repo, 'apps', 'desktop', 'package.json'))) {
    throw new Error(`dsh-build 仓库无效（缺 apps/desktop/package.json）: ${repo}`)
  }
  const dirty = gitDirty(repo)
  if (dirty.length > 0 && !flags['allow-dirty']) {
    throw new Error(`dsh-build 工作树不干净（${dirty.length} 项改动）:\n${dirty.slice(0, 10).join('\n')}\n请先提交/清理，或确认风险后加 --allow-dirty`)
  }
  if (dirty.length > 0) log(`警告: 忽略 dsh-build 脏工作树（${dirty.length} 项改动，--allow-dirty）`)

  const node = resolveNode24(process.env)
  log(`Node: ${node.version} (${node.nodeExe})`)

  const pack = packProject({
    projectArg,
    keyFile: flags['key-file'],
    keyId: flags['key-id'],
    registryPath: flags.registry ? resolve(flags.registry) : undefined,
  })
  const { cfg, project } = pack
  const buildVersion = `${cfg.build.dshVersion}-${cfg.build.customVersion}`
  if (!BUILD_VERSION_RE.test(buildVersion)) throw new Error(`构建版本号非法: ${buildVersion}`)
  if (!buildVersion.startsWith(`${cfg.build.dshVersion}-`)) throw new Error('构建版本必须以 <dshVersion>- 开头')
  if (!cfg.build.targets.includes('win-x64')) throw new Error('build-local 目前仅支持 win-x64 目标')
  const outDir = resolve(flags.out || join(pack.outDir, 'installer'))
  const bundleText = readFileSync(pack.bundleFile, 'utf8')
  const embedSkill = pack.selection.selectedIds.includes('packager:default')
  const envContent = envWindowsContent({ cfg })
  const publicKeysJson = JSON.stringify({ [pack.keyId]: pack.publicKey })
  const missingToolchain = checkToolchain(process.env)
  if (missingToolchain.length > 0 && !planOnly && !flags['skip-toolchain-check']) {
    throw new Error(`本机打包工具链不完整（安装后重试，或到构建主机/云端出包；确认继续可加 --skip-toolchain-check）:\n- ${missingToolchain.join('\n- ')}`)
  }

  const summary = {
    repo,
    outDir,
    buildVersion,
    dshVersion: cfg.build.dshVersion,
    customVersion: cfg.build.customVersion,
    customerCode: project.customerCode,
    keyId: pack.keyId,
    configHash: pack.configHash,
    bundleSha256: pack.bundleSha256,
    embedPackagerSkill: embedSkill,
    toolchainMissing: missingToolchain,
    planOnly,
  }
  if (planOnly) {
    log('plan-only 模式，不执行构建：')
    process.stdout.write(JSON.stringify(summary, null, 2) + '\n')
    return summary
  }

  const baseEnv = buildEnv({
    nodeExe: node.nodeExe,
    extra: {
      DSH_PLATFORM_BUILD_VERSION: buildVersion,
      DSH_DESKTOP_ALLOW_PLATFORM_VERSION: '1',
      DSH_TENANT_BRANDED_IDENTITY: '1',
      DSH_TENANT_PUBLIC_KEYS: publicKeysJson,
      DSH_TENANT_PROFILE_B64: Buffer.from(bundleText, 'utf8').toString('base64'),
      DSH_TELEMETRY_DISABLED: '1',
      DSH_DESKTOP_UPDATE_CHANNEL: cfg.build.channel,
      CL: process.env.CL || '/D_SILENCE_EXPERIMENTAL_COROUTINE_DEPRECATION_WARNINGS',
      ELECTRON_BUILDER_CACHE: process.env.ELECTRON_BUILDER_CACHE || join(tmpdir(), 'electron-builder-cache'),
    },
  })

  log('检查 pnpm 可用性…')
  const pnpmVersion = run('pnpm', ['-v'], { cwd: repo, env: baseEnv })
  log(`pnpm ${pnpmVersion.stdout.trim()}`)

  if (!flags['skip-install'] && !existsSync(join(repo, 'node_modules', '.pnpm'))) {
    log('安装依赖: pnpm install --frozen-lockfile')
    run('pnpm', ['install', '--frozen-lockfile'], { cwd: repo, env: baseEnv, inherit: true })
  } else {
    log('跳过依赖安装（node_modules 已存在或 --skip-install）')
  }

  log('构建 native/system TypeScript…')
  run('pnpm', ['--dir', 'native/system', 'run', 'build:ts'], { cwd: repo, env: baseEnv, inherit: true })

  const restoreEnvFile = withEnvWindows(repo, envContent)
  const restoreSkill = withPackagerSkill(repo, embedSkill)
  try {
    log(`开始打包: pnpm run package:desktop:win:x64:unsigned -- --build-version ${buildVersion}`)
    run('pnpm', ['run', 'package:desktop:win:x64:unsigned', '--', '--build-version', buildVersion], {
      cwd: repo,
      env: baseEnv,
      inherit: true,
    })
  } finally {
    restoreSkill()
    restoreEnvFile()
  }

  const artifactsDir = join(repo, 'apps', 'desktop', '.desktop-build', 'targets', 'win-x64', 'unsigned-artifacts')
  if (!existsSync(artifactsDir)) throw new Error(`未找到构建产物目录: ${artifactsDir}`)
  const unpackedDir = join(artifactsDir, 'win-unpacked')
  const embedded = verifyEmbeddedResources(unpackedDir, { bundleText, keyId: pack.keyId })

  mkdirSync(outDir, { recursive: true })
  const copied = []
  for (const entry of readdirSync(artifactsDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    if (!/\.(exe|blockmap|yml|yaml|json)$/iu.test(entry.name)) continue
    const from = join(artifactsDir, entry.name)
    const to = join(outDir, entry.name)
    copyFileSync(from, to)
    const content = readFileSync(to)
    copied.push({ file: entry.name, size: content.length, sha256: sha256BufferHex(content) })
  }
  if (!copied.some(f => f.file.toLowerCase().endsWith('.exe'))) {
    throw new Error(`unsigned-artifacts 中未找到安装器 .exe: ${artifactsDir}`)
  }
  const buildInfo = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    buildVersion,
    dshVersion: cfg.build.dshVersion,
    customVersion: cfg.build.customVersion,
    customerCode: project.customerCode,
    projectKey: project.projectKey,
    configHash: pack.configHash,
    payloadSha256: pack.payloadSha256,
    bundleSha256: pack.bundleSha256,
    keyId: pack.keyId,
    publicKey: pack.publicKey,
    embedPackagerSkill: embedSkill,
    modules: {
      enabledBundles: pack.selection.enabledBundles,
      disabledHostRows: pack.selection.disabledHostRows,
      l2: pack.selection.l2Modules.map(m => m.id),
      l3: pack.selection.l3Modules.map(m => m.id),
    },
    embedded,
    artifacts: copied,
  }
  writeFileSync(join(outDir, 'build-info.json'), JSON.stringify(buildInfo, null, 2) + '\n', 'utf8')
  log(`构建完成: ${outDir}`)
  process.stdout.write(JSON.stringify({ ...summary, artifacts: copied, embedded }, null, 2) + '\n')
  return { ...summary, artifacts: copied, embedded }
}

function sha256BufferHex(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}
