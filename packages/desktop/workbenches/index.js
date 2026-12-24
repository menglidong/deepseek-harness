import { localWorkbenchInstallTool } from './local-install-tool.mjs'
import { createRestartStatus, readLocalWorkbenchSnapshot } from './restart-status.mjs'
import { readInstallEvidence } from './install-evidence.mjs'
import { randomUUID } from 'node:crypto'
import Schema from '@deepseek-ai/schemastery'
import { CatalogError, createCatalogReader } from './catalog.mjs'
import { createDeclarativeReader, DeclarativeError, DEFAULT_SHELL_VERSION, isShellCompatible } from './declarative.mjs'
import { selectMarketFetch } from './market-fetch.mjs'
import { createMarketInstallStore, MarketInstallError, resolveInstallTarget } from './market-install.mjs'
import { readSubmissionStatus, SubmissionStatusError } from './submission-status.mjs'
import { createStateStore, MAX_STATE_BYTES, StateError } from './state.mjs'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'dsh-desktop-workbenches'
export const inject = ['connection']
export const DEFAULT_WORKBENCH_URL = 'https://dsh.mldong.com/'
export const DEFAULT_APP_CENTER_CATALOG_URL = 'https://dsh.mldong.com/api/dsh/portal/appCenter/catalog'
export const DEFAULT_APP_CENTER_API_BASE = 'https://dsh.mldong.com/api'
export const Config = Schema.object({
  root: Schema.string().required(),
  catalogUrl: Schema.string(),
  workbenchUrl: Schema.string(),
  shellVersion: Schema.string(),
  appCenterApiBase: Schema.string(),
  enableSubmission: Schema.boolean().default(false)
})

function runtimeHttpsUrl(name, raw) {
  let url
  try { url = new URL(raw) } catch { throw new Error(`${name} must be a valid HTTPS URL.`) }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) {
    throw new Error(`${name} must use HTTPS without credentials or a custom port.`)
  }
  return url.href
}

function firstConfigured(...values) {
  return values.map(value => typeof value === 'string' ? value.trim() : value)
    .find(value => value !== undefined && value !== null && value !== '')
}

function appendTenantQuery(rawUrl, tenantId) {
  if (!tenantId) return rawUrl
  try {
    const url = new URL(rawUrl)
    if (url.pathname.endsWith('/dsh/portal/appCenter/catalog') && !url.searchParams.has('tenantId')) {
      url.searchParams.set('tenantId', tenantId)
    }
    return url.href
  } catch { return rawUrl }
}

function deriveAppCenterApiBase(catalogUrl) {
  try {
    const url = new URL(catalogUrl)
    const marker = '/dsh/portal/appCenter/catalog'
    if (url.pathname.endsWith(marker)) {
      const prefix = url.pathname.slice(0, -marker.length)
      return `${url.origin}${prefix}`
    }
  } catch { /* ignore malformed URLs; runtimeHttpsUrl reports them */ }
  return undefined
}

export function resolveRuntimeConfig(config = {}, env = process.env) {
  const tenantId = firstConfigured(env.DSH_TENANT_ID)
  const projectKey = firstConfigured(env.DSH_TENANT_PROJECT_KEY)
  const catalogRaw = firstConfigured(env.DSH_WORKBENCH_CATALOG_URL, config.catalogUrl, DEFAULT_APP_CENTER_CATALOG_URL)
  const workbenchRaw = firstConfigured(env.DSH_TENANT_WORKBENCH_URL, env.DSH_WORKBENCH_URL, config.workbenchUrl, DEFAULT_WORKBENCH_URL)
  const catalogBase = runtimeHttpsUrl('workbench catalogUrl', catalogRaw)
  const apiBaseRaw = firstConfigured(env.DSH_APP_CENTER_API_BASE, config.appCenterApiBase, deriveAppCenterApiBase(catalogBase), DEFAULT_APP_CENTER_API_BASE)
  const envSubmission = firstConfigured(env.DSH_WORKBENCH_ENABLE_SUBMISSION)
  const enableSubmission = envSubmission !== undefined
    ? envSubmission === 'true'
    : config.enableSubmission === true
  return {
    catalogUrl: appendTenantQuery(catalogBase, tenantId),
    workbenchUrl: runtimeHttpsUrl('workbench workbenchUrl', workbenchRaw),
    appCenterApiBase: runtimeHttpsUrl('workbench appCenterApiBase', apiBaseRaw),
    tenantId,
    projectKey,
    enableSubmission
  }
}

export function createAppSessionResolver({
  fetchImpl = globalThis.fetch,
  apiBase,
  tenantId,
  projectKey,
  account,
  now = Date.now,
  timeoutMs = 15_000,
} = {}) {
  const cache = new Map()
  const cacheKey = appId => `${tenantId || ''}:${appId}`
  const resolve = async (appId, { force = false } = {}) => {
    if (!tenantId) return { authenticated: false, reason: 'tenant-not-configured' }
    const key = cacheKey(appId)
    const cached = cache.get(key)
    if (!force && cached && cached.expiresAtMs - 30_000 > now()) {
      return { authenticated: true, user: cached.user, tenantId, appId, expiresAt: cached.expiresAt }
    }
    if (!account || typeof account.getPlatformSession !== 'function') {
      return { authenticated: false, reason: 'account-unavailable' }
    }
    let session
    try {
      session = await account.getPlatformSession()
    } catch (error) {
      return { authenticated: false, reason: 'session-error', message: error instanceof Error ? error.message : String(error) }
    }
    if (!session || typeof session.token !== 'string' || session.token === '') {
      return { authenticated: false, reason: 'not-signed-in' }
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(new Error('App session exchange timed out.')), timeoutMs)
    let response
    try {
      response = await fetchImpl(`${apiBase}/dsh/appAuth/exchange`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json', 'x-dsh-auth-token': session.token },
        body: JSON.stringify({ appId, tenantId, ...(projectKey ? { projectKey } : {}) }),
        signal: controller.signal
      })
    } catch (error) {
      return { authenticated: false, reason: 'exchange-unreachable', message: error instanceof Error ? error.message : String(error) }
    } finally {
      clearTimeout(timer)
    }
    let body
    try {
      body = await response.json()
    } catch {
      return { authenticated: false, reason: 'exchange-invalid', message: `HTTP ${response.status}` }
    }
    if (!response.ok || !body || body.code !== 0 || !body.data) {
      return { authenticated: false, reason: 'exchange-failed', message: body?.msg || body?.error || `HTTP ${response.status}` }
    }
    const data = body.data
    const expiresAtMs = Date.parse(data.expiresAt)
    const result = {
      authenticated: true,
      user: data.user,
      tenantId: data.tenantId || tenantId,
      appId: data.appId || appId,
      expiresAt: data.expiresAt
    }
    cache.set(key, {
      token: data.appToken,
      user: result.user,
      expiresAt: result.expiresAt,
      expiresAtMs: Number.isFinite(expiresAtMs) ? expiresAtMs : now() + 60_000
    })
    return result
  }
  resolve.getToken = appId => cache.get(cacheKey(appId))?.token
  return resolve
}

export function catalogReadOptions(request) {
  const params = new URL(request.url).searchParams
  for (const key of params.keys()) {
    if (key !== 'force' && key !== 'cache') throw new CatalogError('Unsupported workbench catalog query.', 400)
  }
  const force = params.getAll('force')
  const cache = params.getAll('cache')
  if (cache.length) {
    if (cache.length !== 1 || cache[0] !== '1' || force.length) throw new CatalogError('Invalid workbench catalog cache request.', 400)
    return { cachedOnly: true }
  }
  if (force.length === 0) return { force: false }
  if (force.length !== 1 || force[0] !== '1') throw new CatalogError('Invalid workbench catalog refresh request.', 400)
  return { force: true }
}

export function authorizedStateMigrations(catalog) {
  const allowed = new Map()
  for (const entry of catalog?.workbenches || []) {
    for (const legacy of [entry.workbenchId, ...(entry.legacyWorkbenchIds || [])]) {
      if (typeof legacy === 'string' && legacy !== entry.id) allowed.set(legacy, entry.id)
    }
  }
  return allowed
}

async function readPayload(request, maximum = MAX_STATE_BYTES, tooLarge = 'Workbench state is too large.') {
  const contentLength = Number(request.headers.get('content-length'))
  if (Number.isFinite(contentLength) && contentLength > maximum) throw new StateError(tooLarge, 413)
  const reader = request.body?.getReader()
  if (!reader) throw new StateError('A JSON body is required.')
  const chunks = []
  let length = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.length
      if (length > maximum) {
        await reader.cancel()
        throw new StateError(tooLarge, 413)
      }
      chunks.push(value)
    }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) }
    catch { throw new StateError('Invalid JSON body.') }
  } finally { reader.releaseLock() }
}

export function apply(ctx, config) {
  const runtimeConfig = resolveRuntimeConfig(config)
  const store = createStateStore(config.root)
  const shellVersion = firstConfigured(process.env.DSH_WORKBENCH_SHELL_VERSION, config.shellVersion, process.env.DSH_CLIENT_VERSION, DEFAULT_SHELL_VERSION)
  const catalogFetch = selectMarketFetch()
  const readCatalog = createCatalogReader({
    fetch: catalogFetch,
    url: runtimeConfig.catalogUrl,
    cachePath: join(config.root, 'workbench-catalog-cache.json'),
    onWarning: error => ctx.logger?.warn?.(error)
  })
  const declarative = createDeclarativeReader({
    fetch: catalogFetch,
    cacheRoot: join(config.root, 'app-cache'),
    getCatalog: async () => (await readCatalog()).catalog,
    shellVersion,
    onWarning: error => ctx.logger?.warn?.(error)
  })
  const resolveAppSession = createAppSessionResolver({
    fetchImpl: catalogFetch,
    apiBase: runtimeConfig.appCenterApiBase,
    tenantId: runtimeConfig.tenantId,
    projectKey: runtimeConfig.projectKey,
    account: ctx.get?.('deepseekAccount')
  })
  const marketInstalls = createMarketInstallStore(config.root)
  const restartRuntimeId = randomUUID()
  let generationBackend
  ctx.inject(['profileBundlePackageBackend'], scoped => {
    const backend = scoped.profileBundlePackageBackend
    generationBackend = backend
    scoped.effect(() => () => { if (generationBackend === backend) generationBackend = undefined })
  })
  const restartStatus = createRestartStatus(async () => readLocalWorkbenchSnapshot(undefined, await marketInstalls.read()), {
    readPendingGenerations: () => generationBackend?.readRestartStatus?.() ?? Promise.resolve({ restartRequired: false, packages: [] })
  })
  ctx.connection.fetch.register({
    path: '/api/desktop-workbenches/restart-status',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch() {
      try {
        return Response.json({ ...await restartStatus.read(), runtimeId: restartRuntimeId }, { headers: { 'cache-control': 'no-store' } })
      } catch (error) {
        ctx.logger?.warn?.('Could not inspect local workbench restart status: %s', error.message)
        return Response.json({ error: 'Could not inspect local workbench restart status.' }, { status: 503, headers: { 'cache-control': 'no-store' } })
      }
    }
  })
  // Providers must use the same persisted ownership as Desktop, never a second
  // settings namespace that could accidentally authorize an ordinary session.
  ctx.effect(() => ctx.reflect.provide('desktopWorkbenchOwnership', {
    async read() {
      const { revision, state } = await store.read()
      return { revision, sessionBindings: { ...state.sessionBindings }, added: [...state.added] }
    }
  }))
  // Both documents are published on the website; these are the offline copies
  // bundled with this Desktop version.
  const documentRoute = (path, file) => ({
    path,
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch() {
      try {
        const text = await readFile(join(dirname(fileURLToPath(import.meta.url)), file), 'utf8')
        return new Response(text, { headers: { 'content-type': 'text/markdown; charset=utf-8', 'cache-control': 'no-store' } })
      } catch {
        return Response.json({ error: `Could not read ${file}.` }, { status: 500, headers: { 'cache-control': 'no-store' } })
      }
    }
  })
  // A fixed packaged asset keeps the market header available offline without
  // exposing a filesystem path or allowing arbitrary file reads.
  ctx.connection.fetch.register({
    path: '/api/desktop-workbenches/assets/market-header.png',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch() {
      try {
        const image = await readFile(new URL('./assets/market-header.png', import.meta.url))
        return new Response(image, { headers: { 'content-type': 'image/png', 'cache-control': 'no-cache' } })
      } catch {
        return Response.json({ error: 'Could not read the workbench header image.' }, { status: 500 })
      }
    }
  })
  ctx.connection.fetch.register({
    path: '/api/desktop-workbenches/create-workbench.mjs', methods: ['GET'], requestBody: 'buffered',
    async fetch() {
      return new Response(await readFile(new URL('./create-workbench.mjs', import.meta.url), 'utf8'), {
        headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' }
      })
    }
  })
  ctx.connection.fetch.register(documentRoute('/api/desktop-workbenches/development-guide', 'development-guide.zh.md'))
  ctx.connection.fetch.register(documentRoute('/api/desktop-workbenches/author-guide', 'development-guide.zh.md'))
  ctx.connection.fetch.register(documentRoute('/api/desktop-workbenches/market-acceptance', 'market-acceptance.zh.md'))
  ctx.connection.fetch.register(documentRoute('/api/desktop-workbenches/development-guide-en', 'development-guide.en.md'))
  ctx.connection.fetch.register(documentRoute('/api/desktop-workbenches/author-guide-en', 'development-guide.en.md'))
  ctx.connection.fetch.register(documentRoute('/api/desktop-workbenches/market-acceptance-en', 'market-acceptance.en.md'))
  ctx.connection.fetch.register({
    path: '/api/desktop-workbenches/catalog',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch(request) {
      try {
        const result = await readCatalog(catalogReadOptions(request))
        if (result.catalog?.schemaVersion === 3) {
          result.catalog = {
            ...result.catalog,
            apps: result.catalog.apps.map(app => ({ ...app, compatible: isShellCompatible(app.shell, shellVersion) }))
          }
        }
        return Response.json(result, { headers: { 'cache-control': 'no-store' } })
      } catch (error) {
        return Response.json({ error: error instanceof CatalogError ? error.message : 'Could not read the workbench catalog.' }, {
          status: error instanceof CatalogError ? error.status : 500,
          headers: { 'cache-control': 'no-store' }
        })
      }
    }
  })
  const appReadOptions = request => {
    const params = new URL(request.url).searchParams
    for (const key of params.keys()) {
      if (key !== 'id' && key !== 'force') throw new DeclarativeError('Unsupported app query.', 400)
    }
    const ids = params.getAll('id')
    if (ids.length !== 1 || ids[0].trim() === '') throw new DeclarativeError('An app id is required.', 400)
    const forces = params.getAll('force')
    if (forces.length > 1 || (forces.length === 1 && forces[0] !== '1')) throw new DeclarativeError('Invalid app refresh request.', 400)
    return { id: ids[0], force: forces.length === 1 }
  }
  const appFailure = error => {
    const known = error instanceof DeclarativeError || error instanceof CatalogError || error instanceof StateError
    return Response.json({ error: known ? error.message : 'Could not read the app.' }, {
      status: known ? error.status : 500,
      headers: { 'cache-control': 'no-store' }
    })
  }
  const appRoute = (suffix, read) => ctx.connection.fetch.register({
    path: `/api/desktop-workbenches/apps/${suffix}`,
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch(request) {
      try {
        const { id, force } = appReadOptions(request)
        return Response.json(await read(id, { force }), { headers: { 'cache-control': 'no-store' } })
      } catch (error) { return appFailure(error) }
    }
  })
  appRoute('manifest', declarative.readManifest)
  appRoute('ui', declarative.readUi)
  appRoute('bundle', declarative.readBundle)
  ctx.connection.fetch.register({
    path: '/api/desktop-workbenches/apps/session',
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      try {
        const payload = await readPayload(request, 64 * 1024, 'App session request is too large.')
        const id = typeof payload?.id === 'string' ? payload.id.trim() : ''
        if (!id) throw new DeclarativeError('An app id is required.', 400)
        const catalog = (await readCatalog()).catalog
        const entry = catalog?.schemaVersion === 3 && Array.isArray(catalog.apps)
          ? catalog.apps.find(app => app.id === id)
          : undefined
        if (!entry) throw new DeclarativeError('This app is not listed in the app center.', 404)
        if (entry.kind !== 'declarative') throw new DeclarativeError('This app kind is not supported by this shell yet.', 400)
        if (!isShellCompatible(entry.shell, shellVersion)) throw new DeclarativeError('当前 GAIA 版本过低，需升级后使用。', 409)
        const result = await resolveAppSession(id, { force: payload?.force === true })
        return Response.json(result, { headers: { 'cache-control': 'no-store' } })
      } catch (error) {
        return appFailure(error)
      }
    }
  })
  ctx.connection.fetch.register({
    path: '/api/desktop-workbenches/client-config',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch() {
      return Response.json({
        catalogUrl: runtimeConfig.catalogUrl,
        workbenchUrl: runtimeConfig.workbenchUrl,
        shellVersion,
        tenantConfigured: Boolean(runtimeConfig.tenantId),
        enableSubmission: runtimeConfig.enableSubmission
      }, { headers: { 'cache-control': 'no-store' } })
    }
  })
  const stateFailure = (error) => Response.json({ error: error instanceof StateError || error instanceof CatalogError ? error.message : 'Could not access workbench state.' }, {
    status: error instanceof StateError || error instanceof CatalogError ? error.status : 500,
    headers: { 'cache-control': 'no-store' }
  })
  ctx.connection.fetch.register({
    path: '/api/desktop-workbenches/state',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch() {
      try {
        return Response.json(await store.read(), { headers: { 'cache-control': 'no-store' } })
      } catch (error) {
        return Response.json({ error: error instanceof StateError ? error.message : 'Could not access workbench state.' }, {
          status: error instanceof StateError ? error.status : 500,
          headers: { 'cache-control': 'no-store' }
        })
      }
    }
  })
  ctx.connection.fetch.register({
    path: '/api/desktop-workbenches/state/write',
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      try {
        return Response.json(await store.write(await readPayload(request)), { headers: { 'cache-control': 'no-store' } })
      } catch (error) { return stateFailure(error) }
    }
  })
  ctx.connection.fetch.register({
    path: '/api/desktop-workbenches/state/migrate',
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      try {
        const payload = await readPayload(request)
        if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !payload.migrations || typeof payload.migrations !== 'object' || Array.isArray(payload.migrations)) throw new StateError('A workbench ID migration is required.')
        const allowed = authorizedStateMigrations((await readCatalog()).catalog)
        if (!Object.entries(payload.migrations).length || !Object.entries(payload.migrations).every(([from, to]) => allowed.get(from) === to)) throw new StateError('This workbench ID migration is not authorized by the market.', 403)
        return Response.json(await store.migrate({ revision: payload.revision, state: payload.state }, payload.migrations), { headers: { 'cache-control': 'no-store' } })
      } catch (error) { return stateFailure(error) }
    }
  })
  ctx.connection.fetch.register({
    path: '/api/desktop-workbenches/submission-status',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch(request) {
      try {
        if (!runtimeConfig.enableSubmission) {
          return Response.json({ error: 'Workbench submissions are disabled.' }, { status: 404, headers: { 'cache-control': 'no-store' } })
        }
        const status = await readSubmissionStatus(new URL(request.url).searchParams.get('url'))
        return Response.json(status, { headers: { 'cache-control': 'no-store' } })
      } catch (error) {
        return Response.json({ error: error instanceof SubmissionStatusError ? error.message : 'Could not read the pull request.' }, {
          status: error instanceof SubmissionStatusError ? error.status : 500, headers: { 'cache-control': 'no-store' }
        })
      }
    }
  })
  const known = (error) => error instanceof MarketInstallError || error instanceof CatalogError || error instanceof StateError
  // Plugin Manager failures carry `code` plus `diagnostic`, not `message`.
  // The card reads `error`; sending only the code hid the Windows install cause.
  const operationFailureText = (error) => {
    const diagnostic = typeof error?.diagnostic === 'string' ? error.diagnostic.trim() : ''
    const message = typeof error?.message === 'string' ? error.message.trim() : ''
    const text = diagnostic || message
    if (text === '') return 'Plugin operation did not complete.'
    const lines = text.split(/\r?\n/u).map(line => line.trim()).filter(Boolean)
    const coded = lines.find(line => /\bERR_[A-Z][A-Z0-9_]*\b/u.test(line))
    const named = lines.filter(line => /EPERM|EBUSY|EEXIST|ENOENT|error/iu.test(line))
    return (coded ?? named.at(-1) ?? lines.at(-1) ?? text).slice(0, 400)
  }
  const installFailure = (error, fallback) => Response.json({ error: known(error) ? error.message : fallback,
    ...(error instanceof MarketInstallError && error.code ? { code: error.code, params: error.params } : {})
  }, {
    status: known(error) ? error.status : 500,
    headers: { 'cache-control': 'no-store' }
  })
  // Market entries are identified by their Awesome repository identity.
  const catalogPayloadFrom = async (request) => {
    const payload = await readPayload(request, 4096, 'Request is too large.')
    if (typeof payload?.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/(?!\.\.?$)[A-Za-z0-9_.-]{1,100}$/.test(payload.id)) throw new MarketInstallError('A workbench market entry is required.')
    return payload
  }
  let lifecycleManager
  const lifecycleSnapshot = async () => lifecycleManager ? {
    bundles: await lifecycleManager.listBundles(),
    plugins: await lifecycleManager.listPlugins(),
    applications: lifecycleManager.listApplications?.() ?? []
  } : null
  ctx.connection.fetch.register({
    path: '/api/desktop-workbenches/market-installs',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch(request) {
      try {
        const installs = await marketInstalls.read()
        const requested = new URL(request.url).searchParams.getAll('package').slice(0, 64)
        const listed = await readCatalog({ cachedOnly: true }).then(value => value.catalog?.workbenches.map(item => item.distribution?.name).filter(Boolean) || [], () => [])
        return Response.json({ installs, packages: await readInstallEvidence(installs, undefined, [...requested, ...listed]), lifecycle: await lifecycleSnapshot() }, { headers: { 'cache-control': 'no-store' } })
      }
      catch (error) { return installFailure(error, 'Could not read workbench market installs.') }
    }
  })
  // Agent-scoped tools inherit the current Profile manager. Installation stays
  // behind the same escalation boundary as upstream plugin_manager tools.
  ctx.inject(['tools', 'pluginManager', 'sandboxPolicy'], scoped => {
    scoped.tools.register(localWorkbenchInstallTool(scoped, restartStatus))
  })
  // The manager owns package selection, activation, switches and removal. Market
  // records identify catalog provenance only; they are not runtime state.
  ctx.inject(['pluginManager'], (ctx) => {
    const manager = ctx.pluginManager
    lifecycleManager = manager
    ctx.effect(() => () => { if (lifecycleManager === manager) lifecycleManager = undefined })
    const lifecycleResponse = async (result, extra = {}) => {
      if (!result || !['applied', 'restart-required', 'overridden', 'failed', 'cancelled'].includes(result.application)) {
        throw new MarketInstallError('Plugin Manager returned no lifecycle outcome.', 502)
      }
      const failed = result.application === 'failed' || result.application === 'cancelled'
      // Plugin Manager preserves operation failure but flattens package backend
      // errors to diagnostic text. Recover the actionable state from its owner,
      // not from English message matching or a falsely successful outcome.
      const pendingRestart = failed ? await generationBackend?.readRestartStatus?.().catch(error => {
        ctx.logger?.warn?.('Could not inspect pending generation updates: %s', error.message)
        return undefined
      }) : undefined
      const restartRequired = result.application === 'restart-required' || pendingRestart?.restartRequired === true
      return Response.json({
        ...extra, result, application: result.application,
        restartRequired,
        ...(pendingRestart?.restartRequired ? { restartPackages: pendingRestart.packages } : {}),
        reloadRequired: false,
        actionRequired: restartRequired ? 'restart' : 'none',
        ...(result.restartReason ? { restartReason: result.restartReason } : {}),
        ...(failed ? { error: operationFailureText(result.error), code: result.error?.code || result.application } : {})
      }, { status: failed ? 409 : 200, headers: { 'cache-control': 'no-store' } })
    }
    ctx.connection.fetch.register({
      path: '/api/desktop-workbenches/market-install',
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request) {
        try {
          const { id, confirmedReplacement } = await catalogPayloadFrom(request)
          // Never accept a package spec from the browser: the reviewed catalog
          // supplies the pinned target and the backend verifies it before publish.
          const entry = (await readCatalog()).catalog.workbenches.find((item) => item.id === id)
          if (!entry) throw new MarketInstallError('This workbench is no longer listed in the workbench market.', 404)
          const installs = await marketInstalls.read()
          const requireReplacement = async (names) => {
            if (confirmedReplacement === true) return
            const packages = await readInstallEvidence(installs, undefined, names)
            const risk = names.map(name => packages[name]).find(item => item && (item.origin === 'local' || ['local', 'modified'].includes(item.updateRisk)))
            if (risk) {
              const updateRisk = risk.origin === 'local' || risk.updateRisk === 'local' ? 'local' : 'modified'
              throw new MarketInstallError('Confirm updating the installed workbench code; local changes may be overwritten.', 409, 'confirmation_required', { updateRisk })
            }
          }
          await requireReplacement([entry.distribution.name, installs[id]?.pluginName].filter(Boolean))
          const target = await resolveInstallTarget(entry)
          let result
          try {
            await requireReplacement([target.expectedPluginName])
            const bundles = await manager.listBundles()
            const installed = bundles.find(bundle => bundle.name === target.expectedPluginName && bundle.installed)
            if (installed) {
              const removed = await manager.removeBundle(target.expectedPluginName)
              if (!removed || removed.application === 'failed' || removed.application === 'cancelled') {
                throw new MarketInstallError(operationFailureText(removed?.error) || 'Could not replace the installed workbench.', 409)
              }
            }
            result = await manager.installBundle(target.pluginSpec, {
              enabled: true,
              requestId: randomUUID(),
              expected: { name: target.expectedPluginName, version: target.expectedVersion }
            })
          } finally { await target.cleanup() }
          // Validation/installation failures do not establish an installed package.
          // Activation failures may leave a validated installation on disk: retain
          // its provenance, but expose the failed manager outcome unchanged.
          let install
          if (result?.bundle === target.expectedPluginName && result.stage === 'enable') {
            install = { catalogId: entry.id, pluginName: target.expectedPluginName, version: target.expectedVersion, source: entry.distribution.type, installedAt: new Date().toISOString() }
            const evidence = (await readInstallEvidence({}, undefined, [install.pluginName]))[install.pluginName]
            if (evidence?.fingerprint) install.fingerprint = evidence.fingerprint
            await marketInstalls.record(id, install)
          }
          return await lifecycleResponse(result, install ? { install } : {})
        } catch (error) { return installFailure(error, 'Could not install the workbench.') }
      }
    })
    const installedPackage = async (id) => {
      const record = (await marketInstalls.read())[id]
      if (!record) throw new MarketInstallError('This workbench has no recorded package identity.', 404)
      return record.pluginName
    }
    ctx.connection.fetch.register({
      path: '/api/desktop-workbenches/market-enabled',
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request) {
        try {
          const { id, enabled } = await catalogPayloadFrom(request)
          if (typeof enabled !== 'boolean') throw new MarketInstallError('An enabled boolean is required.')
          return await lifecycleResponse(await manager.setBundleEnabled(await installedPackage(id), enabled))
        } catch (error) { return installFailure(error, 'Could not change workbench enablement.') }
      }
    })
    ctx.connection.fetch.register({
      path: '/api/desktop-workbenches/market-uninstall',
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request) {
        try {
          const { id } = await catalogPayloadFrom(request)
          const name = await installedPackage(id)
          const bundles = await manager.listBundles()
          // A package removed elsewhere leaves provenance only. The manager rejects
          // absent bundles, so clear this record after a successful inventory read.
          if (!bundles.some(bundle => bundle.name === name)) {
            await marketInstalls.forget(id)
            return await lifecycleResponse({ target: name, stage: 'remove', application: 'applied', changed: true, warnings: [] })
          }
          const result = await manager.removeBundle(name)
          if (result?.application === 'applied') await marketInstalls.forget(id)
          return await lifecycleResponse(result)
        } catch (error) { return installFailure(error, 'Could not uninstall the workbench.') }
      }
    })
  })
}
