/**
 * Customer cloud build: pack locally (signing stays on this machine), upload the
 * build request manifest to Qiniu, dispatch the GitHub Actions customer workflow
 * with only request_id + request_sha256, optionally wait and verify the delivery.
 */
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { packProject } from './cli.mjs'
import { downloadText, loadQiniuConfig, uploadTextObject } from './qiniu.mjs'
import { goPrettyJson, sha256Hex } from './util.mjs'

export const DEFAULT_GH_REPO = 'menglidong/deepseek-harness'
export const CUSTOMER_WORKFLOW = 'build-desktop-customer-win-x64.yml'
export const REQUEST_PREFIX = 'dsh-build-requests'
export const DELIVERY_PREFIX = 'dsh-deliveries'
const BUILD_VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z._+-]{0,127}$/u
const REQUEST_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u

function log(message) {
  process.stdout.write(`[cloud-build] ${message}\n`)
}

export function makeRequestId(customerCode, now = new Date()) {
  const date = now.toISOString().slice(0, 10).replace(/-/gu, '')
  return `${date}-${customerCode}-${randomBytes(4).toString('hex')}`
}

/** Build the request manifest text that gets uploaded to Qiniu. */
export function buildRequestText({ pack, requestId, createdAt = new Date().toISOString() }) {
  if (!REQUEST_ID_RE.test(requestId)) throw new Error(`requestId 非法: ${requestId}`)
  const buildVersion = `${pack.cfg.build.dshVersion}-${pack.cfg.build.customVersion}`
  if (!BUILD_VERSION_RE.test(buildVersion)) throw new Error(`构建版本号非法: ${buildVersion}`)
  const bundleJson = readFileSync(pack.bundleFile, 'utf8')
  const embedPackager = pack.selection.selectedIds.includes('packager:default')
  const request = {
    schemaVersion: 1,
    requestId,
    customerCode: pack.project.customerCode,
    projectKey: pack.project.projectKey,
    buildVersion,
    dshVersion: pack.cfg.build.dshVersion,
    embedPackager,
    keyId: pack.keyId,
    publicKeys: { [pack.keyId]: pack.publicKey },
    configHash: pack.configHash,
    bundleJson,
    createdAt,
  }
  const text = goPrettyJson(request) + '\n'
  return { text, sha256: sha256Hex(text), request, buildVersion, embedPackager }
}

export function buildDispatchBody({ requestId, requestSha256, ref = 'master' }) {
  return {
    ref,
    inputs: {
      request_id: requestId,
      request_sha256: requestSha256,
    },
  }
}

export function findRunByRequestId(runs, requestId) {
  return (runs || []).find(run => typeof run.display_title === 'string' && run.display_title.includes(requestId))
}

export function resolveGithubToken({ env = process.env, spawn = spawnSync } = {}) {
  const fromEnv = (env.GITHUB_TOKEN || env.GH_TOKEN || '').trim()
  if (fromEnv !== '') return fromEnv
  const gh = spawn('gh', ['auth', 'token'], { encoding: 'utf8' })
  if (gh.status === 0 && typeof gh.stdout === 'string' && gh.stdout.trim() !== '') return gh.stdout.trim()
  throw new Error('未找到 GitHub token：请设置 GITHUB_TOKEN/GH_TOKEN，或先执行 gh auth login')
}

async function githubApi(fetchImpl, token, url, options = {}) {
  const response = await fetchImpl(url, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'dsh-packager',
      ...(options.headers || {}),
    },
  })
  const text = await response.text()
  return { status: response.status, ok: response.ok, text }
}

const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms))

export async function dispatchCustomerBuild({ repo, token, requestId, requestSha256, fetchImpl = fetch }) {
  const url = `https://api.github.com/repos/${repo}/actions/workflows/${CUSTOMER_WORKFLOW}/dispatches`
  const res = await githubApi(fetchImpl, token, url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(buildDispatchBody({ requestId, requestSha256 })),
  })
  if (res.status !== 204) {
    throw new Error(`触发 GitHub workflow_dispatch 失败 (status=${res.status}): ${res.text.slice(0, 300)}`)
  }
  return { url }
}

export async function waitForRun({
  repo,
  token,
  requestId,
  fetchImpl = fetch,
  sleep = defaultSleep,
  pollSeconds = 20,
  timeoutSeconds = 5400,
  logImpl = log,
}) {
  const deadline = Date.now() + timeoutSeconds * 1000
  const runsUrl = `https://api.github.com/repos/${repo}/actions/workflows/${CUSTOMER_WORKFLOW}/runs?event=workflow_dispatch&branch=master&per_page=30`
  let lastState = ''
  while (Date.now() < deadline) {
    const res = await githubApi(fetchImpl, token, runsUrl)
    if (!res.ok) throw new Error(`查询 GitHub runs 失败 (status=${res.status}): ${res.text.slice(0, 200)}`)
    const parsed = JSON.parse(res.text)
    const run = findRunByRequestId(parsed.workflow_runs, requestId)
    if (run) {
      const state = `${run.status}/${run.conclusion ?? ''}`
      if (state !== lastState) {
        logImpl(`run #${run.run_number} ${run.status}${run.conclusion ? ` (${run.conclusion})` : ''} ${run.html_url}`)
        lastState = state
      }
      if (run.status === 'completed') {
        if (run.conclusion !== 'success') {
          throw new Error(`客户构建失败 (${run.conclusion}): ${run.html_url}`)
        }
        return run
      }
    } else {
      if (lastState !== 'pending') { logImpl(`尚未找到对应 run（requestId=${requestId}），继续轮询…`); lastState = 'pending' }
    }
    await sleep(pollSeconds * 1000)
  }
  throw new Error(`等待客户构建超时（${timeoutSeconds}s，requestId=${requestId}）`)
}

function updateDeliveryManifest(outDir, cloudBuild) {
  const manifestPath = join(outDir, 'delivery-manifest.json')
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    manifest.cloudBuild = cloudBuild
    writeFileSync(manifestPath, goPrettyJson(manifest) + '\n', 'utf8')
  } catch { /* delivery manifest is optional */ }
}

/**
 * Fetch the Qiniu delivery report/checksums and verify against the local bundle.
 * @returns {{ report: object, checksumsText: string, deliveryBaseUrl: string }}
 */
export async function verifyCloudDelivery({
  cdnHost,
  customerCode,
  buildVersion,
  bundleSha256,
  payloadSha256,
  fetchImpl = fetch,
}) {
  const baseUrl = `https://${cdnHost}/${DELIVERY_PREFIX}/${customerCode}/${buildVersion}`
  const bust = `?t=${Date.now()}`
  const reportText = await downloadText(`${baseUrl}/dsh-customer-build-report.json${bust}`, { fetchImpl })
  const report = JSON.parse(reportText)
  if (report.buildVersion !== buildVersion) throw new Error(`交付报告 buildVersion 不一致: ${report.buildVersion}`)
  if (report.bundleSha256 !== bundleSha256) throw new Error(`交付报告 bundleSha256 不一致: ${report.bundleSha256}`)
  if (payloadSha256 && report.payloadSha256 && report.payloadSha256 !== payloadSha256) {
    throw new Error(`交付报告 payloadSha256 不一致: ${report.payloadSha256}`)
  }
  const checksumsText = await downloadText(`${baseUrl}/checksums.txt${bust}`, { fetchImpl })
  return { report, checksumsText, deliveryBaseUrl: baseUrl, reportText }
}

export async function runCloudBuild({ flags, deps = {} }) {
  const fetchImpl = deps.fetchImpl || fetch
  const sleep = deps.sleep || defaultSleep
  const planOnly = Boolean(flags['plan-only'] || flags['dry-run'])
  const repo = String(flags.repo || DEFAULT_GH_REPO).trim()
  if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/u.test(repo)) throw new Error(`--repo 非法: ${repo}`)

  const pack = packProject({
    projectArg: flags.project || '.',
    keyFile: flags['key-file'],
    keyId: flags['key-id'],
    registryPath: flags.registry ? resolve(flags.registry) : undefined,
    outArg: flags.out,
  })
  const requestId = String(flags['request-id'] || deps.makeRequestId?.(pack.project.customerCode) || makeRequestId(pack.project.customerCode))
  const createdAt = new Date().toISOString()
  const built = buildRequestText({ pack, requestId, createdAt })
  writeFileSync(join(pack.outDir, 'cloud-request.json'), built.text, 'utf8')
  const requestKey = `${REQUEST_PREFIX}/${requestId}/request.json`

  const summary = {
    requestId,
    requestSha256: built.sha256,
    requestKey,
    repo,
    workflow: CUSTOMER_WORKFLOW,
    ref: 'master',
    buildVersion: built.buildVersion,
    customerCode: pack.project.customerCode,
    embedPackager: built.embedPackager,
    bundleSha256: pack.bundleSha256,
    configHash: pack.configHash,
    outDir: pack.outDir,
    planOnly,
  }
  if (planOnly) {
    log('plan-only 模式：不实际上传七牛与触发 GitHub')
    process.stdout.write(JSON.stringify(summary, null, 2) + '\n')
    return summary
  }

  const qiniuConfig = (deps.loadQiniuConfig || loadQiniuConfig)()
  const uploaded = await (deps.uploadTextObject || uploadTextObject)(qiniuConfig, requestKey, built.text)
  summary.requestUrl = uploaded.url
  log(`请求清单已上传七牛: ${uploaded.url}（sha256=${built.sha256.slice(0, 16)}…）`)

  const token = (deps.resolveGithubToken || resolveGithubToken)()
  await (deps.dispatchCustomerBuild || dispatchCustomerBuild)({
    repo,
    token,
    requestId,
    requestSha256: built.sha256,
    fetchImpl,
  })
  log(`已触发 GitHub workflow: ${repo} / ${CUSTOMER_WORKFLOW} (requestId=${requestId})`)

  const state = {
    requestId,
    requestSha256: built.sha256,
    requestKey,
    requestUrl: uploaded.url,
    repo,
    workflow: CUSTOMER_WORKFLOW,
    ref: 'master',
    buildVersion: built.buildVersion,
    dispatchedAt: new Date().toISOString(),
  }
  writeFileSync(join(pack.outDir, 'cloud-build.json'), goPrettyJson(state) + '\n', 'utf8')

  if (flags.wait) {
    const run = await (deps.waitForRun || waitForRun)({
      repo,
      token,
      requestId,
      fetchImpl,
      sleep,
      pollSeconds: flags['poll-seconds'] ? Number(flags['poll-seconds']) : 20,
      timeoutSeconds: flags['timeout-seconds'] ? Number(flags['timeout-seconds']) : 5400,
    })
    state.runId = run.id
    state.runUrl = run.html_url
    state.runConclusion = run.conclusion
    state.sourceCommit = run.head_sha
    if (flags['fetch-delivery'] !== 'false' && flags['no-fetch-delivery'] !== true) {
      const delivery = await (deps.verifyCloudDelivery || verifyCloudDelivery)({
        cdnHost: qiniuConfig.cdnHost,
        customerCode: pack.project.customerCode,
        buildVersion: built.buildVersion,
        bundleSha256: pack.bundleSha256,
        payloadSha256: pack.payloadSha256,
        fetchImpl,
      })
      state.deliveryBaseUrl = delivery.deliveryBaseUrl
      state.sourceCommit = delivery.report.sourceCommit ?? state.sourceCommit
      writeFileSync(join(pack.outDir, 'cloud-delivery-report.json'), delivery.reportText, 'utf8')
      writeFileSync(join(pack.outDir, 'cloud-checksums.txt'), delivery.checksumsText, 'utf8')
      log(`交付目录已核验: ${delivery.deliveryBaseUrl}`)
    }
    writeFileSync(join(pack.outDir, 'cloud-build.json'), goPrettyJson(state) + '\n', 'utf8')
    updateDeliveryManifest(pack.outDir, state)
  }

  if (flags.json) {
    process.stdout.write(JSON.stringify({ ...summary, ...state }, null, 2) + '\n')
  } else {
    process.stdout.write([
      `客户云构建已发起: ${built.buildVersion}`,
      `  requestId: ${requestId}`,
      `  requestSha256: ${built.sha256}`,
      `  七牛请求清单: ${uploaded.url}`,
      `  GitHub: ${repo} / ${CUSTOMER_WORKFLOW} (ref=master)`,
      state.runUrl ? `  Run: ${state.runUrl}` : '  （未加 --wait，稍后在 Actions 页或加 --wait 查看结果）',
      state.deliveryBaseUrl ? `  交付目录: ${state.deliveryBaseUrl}` : '',
      '',
    ].filter(Boolean).join('\n'))
  }
  return { ...summary, ...state }
}
