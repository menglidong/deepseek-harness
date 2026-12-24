import { createHash, randomUUID } from 'node:crypto'
import { mkdir, open, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export const DEFAULT_SHELL_VERSION = '0.1.0'
export const MAX_MANIFEST_BYTES = 1024 * 1024
export const MAX_UI_BYTES = 2 * 1024 * 1024
export const APP_KINDS = ['declarative', 'remote-web', 'legacy-plugin']
export const BRIDGE_CAPABILITIES = ['files.readText', 'documents.extract', 'conversation.open', 'connector.request']
export const APPROVAL_LEVELS = ['none', 'user-confirm', 'admin-confirm']

const FETCH_TIMEOUT_MS = 30_000
const MAX_PERMISSIONS = 100
const MAX_SECTIONS = 50
const MAX_ITEMS = 100
const STORAGE_KEY = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/
const VERSION = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/

export class DeclarativeError extends Error {
  constructor(message, status = 502) {
    super(message)
    this.name = 'DeclarativeError'
    this.status = status
  }
}

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const text = value => typeof value === 'string' && value.trim() !== ''
const httpsUrl = value => {
  if (!text(value)) return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password
  } catch { return false }
}
const fail = (message, status = 502) => { throw new DeclarativeError(message, status) }
const clone = value => structuredClone(value)
const sha256 = value => createHash('sha256').update(value).digest('hex')

export function parseVersion(value) {
  if (typeof value !== 'string') return null
  const match = VERSION.exec(value.trim())
  if (!match) return null
  const prerelease = match[4]?.split('.') || []
  if (prerelease.some(part => /^\d+$/.test(part) && part.length > 1 && part[0] === '0')) return null
  const numbers = match.slice(1, 4).map(Number)
  if (numbers.some(part => !Number.isSafeInteger(part))) return null
  return { numbers, prerelease }
}

export const isValidVersion = value => parseVersion(value) !== null

export function compareVersions(a, b) {
  const left = parseVersion(a)
  const right = parseVersion(b)
  if (!left || !right) return null
  for (let index = 0; index < 3; index++) {
    if (left.numbers[index] !== right.numbers[index]) return left.numbers[index] > right.numbers[index] ? 1 : -1
  }
  if (!left.prerelease.length && !right.prerelease.length) return 0
  if (!left.prerelease.length) return 1
  if (!right.prerelease.length) return -1
  const length = Math.max(left.prerelease.length, right.prerelease.length)
  for (let index = 0; index < length; index++) {
    const aPart = left.prerelease[index]
    const bPart = right.prerelease[index]
    if (aPart === undefined) return -1
    if (bPart === undefined) return 1
    if (aPart === bPart) continue
    const aNumeric = /^\d+$/.test(aPart)
    const bNumeric = /^\d+$/.test(bPart)
    if (aNumeric !== bNumeric) return aNumeric ? -1 : 1
    return aNumeric ? (BigInt(aPart) > BigInt(bPart) ? 1 : -1) : (aPart > bPart ? 1 : -1)
  }
  return 0
}

export function validateShellRange(shell, label = 'shell') {
  if (shell === undefined || shell === null) return {}
  if (!object(shell)) fail(`Invalid ${label} range.`)
  for (const key of Object.keys(shell)) {
    if (key !== 'minVersion' && key !== 'maxVersion') fail(`Invalid ${label} range field.`)
  }
  const minVersion = shell.minVersion
  const maxVersion = shell.maxVersion
  if (minVersion !== undefined && !isValidVersion(minVersion)) fail(`Invalid ${label} minVersion.`)
  if (maxVersion !== undefined && maxVersion !== null && !isValidVersion(maxVersion)) fail(`Invalid ${label} maxVersion.`)
  if (minVersion && maxVersion && maxVersion !== null && compareVersions(minVersion, maxVersion) > 0) fail(`Invalid ${label} range.`)
  return {
    ...(minVersion === undefined ? {} : { minVersion }),
    ...(maxVersion === undefined || maxVersion === null ? {} : { maxVersion })
  }
}

export function isShellCompatible(shell, shellVersion = DEFAULT_SHELL_VERSION) {
  const range = validateShellRange(shell)
  const current = parseVersion(shellVersion)
  if (!current) return false
  if (range.minVersion && compareVersions(shellVersion, range.minVersion) < 0) return false
  if (range.maxVersion && compareVersions(shellVersion, range.maxVersion) > 0) return false
  return true
}

function validatePermissions(value) {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length > MAX_PERMISSIONS) fail('Invalid app permissions.')
  for (const permission of value) {
    if (!object(permission) || !text(permission.id) || !text(permission.scope)) fail('Invalid app permission.')
  }
  return value
}

function validateCapabilities(value) {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length > MAX_PERMISSIONS) fail('Invalid app capabilities.')
  for (const capability of value) {
    if (!object(capability) || !text(capability.id) || !['http', 'bridge'].includes(capability.type)) fail('Invalid app capability.')
    if (capability.approval !== undefined && !APPROVAL_LEVELS.includes(capability.approval)) fail('Invalid app capability approval.')
    if (capability.type === 'http') {
      if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(capability.method) || !text(capability.path) || !capability.path.startsWith('/')) {
        fail('Invalid HTTP capability.')
      }
      if (capability.auth !== undefined && !['none', 'session', 'app-token'].includes(capability.auth)) fail('Invalid HTTP capability auth.')
    } else if (capability.type === 'bridge') {
      if (!BRIDGE_CAPABILITIES.includes(capability.capability)) fail('Unsupported bridge capability.')
    }
  }
  return value
}

function validateAiTools(value, appId) {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length > MAX_PERMISSIONS) fail('Invalid app AI tools.')
  const prefix = appId.replaceAll('/', '.')
  for (const tool of value) {
    if (!object(tool) || !text(tool.id) || !text(tool.name) || !text(tool.description)) fail('Invalid app AI tool.')
    if (tool.name !== `${prefix}.${tool.id}`) fail('AI tool names must use appId.toolId.')
    if (!object(tool.inputSchema) || !object(tool.outputSchema)) fail('Invalid app AI tool schema.')
    if (!['read', 'write'].includes(tool.sideEffect)) fail('Invalid app AI tool side effect.')
    if (!APPROVAL_LEVELS.includes(tool.approval)) fail('Invalid app AI tool approval.')
  }
  return value
}

export function validatePublishedManifest(value, { entry, shellVersion } = {}) {
  if (!object(value) || value.schemaVersion !== 3) fail('Unsupported app manifest.')
  if (!text(value.id) || !text(value.version) || !isValidVersion(value.version) || !APP_KINDS.includes(value.kind)) fail('Invalid app manifest.')
  if (entry && (value.id !== entry.id || value.version !== entry.version)) fail('App manifest does not match the catalog entry.')
  const shell = validateShellRange(value.shell, 'app manifest shell')
  if (shellVersion !== undefined && !isShellCompatible(shell, shellVersion)) {
    fail('当前 GAIA 版本过低，需升级后使用。', 409)
  }
  if (value.kind === 'declarative') {
    if (!object(value.ui) || !httpsUrl(value.ui.specUrl) || !/^[a-f0-9]{64}$/.test(value.ui.specSha256 || '')) fail('Invalid declarative app UI reference.')
  } else if (value.kind === 'remote-web') {
    if (!object(value.ui) || !httpsUrl(value.ui.url)) fail('Invalid remote-web app UI reference.')
  } else if (value.ui !== undefined && !object(value.ui)) {
    fail('Invalid legacy-plugin app UI reference.')
  }
  validatePermissions(value.permissions)
  validateCapabilities(value.capabilities)
  validateAiTools(value.aiTools, value.id)
  if (value.channels !== undefined && (!Array.isArray(value.channels) || !value.channels.every(channel => text(channel) && /^[a-z][a-z0-9-]{0,31}$/.test(channel)))) {
    fail('Invalid app channels.')
  }
  return clone(value)
}

const SECTION_TYPES = ['text', 'checklist', 'link', 'metrics', 'list', 'form', 'actions']

function validateListColumns(columns) {
  if (!Array.isArray(columns) || columns.length === 0 || columns.length > 20) fail('Invalid declarative list columns.')
  for (const column of columns) {
    if (!object(column) || !text(column.key) || !text(column.label)) fail('Invalid declarative list column.')
  }
}

function validateListItems(items) {
  if (!Array.isArray(items) || items.length > MAX_ITEMS) fail('Invalid declarative list items.')
  if (!items.every(item => object(item))) fail('Invalid declarative list item.')
}

function validateFormFields(fields) {
  if (!Array.isArray(fields) || fields.length === 0 || fields.length > 50) fail('Invalid declarative form fields.')
  const names = new Set()
  for (const field of fields) {
    if (!object(field) || !text(field.name) || names.has(field.name) || !text(field.label)) fail('Invalid declarative form field.')
    if (!['text', 'textarea', 'select', 'checkbox', 'number'].includes(field.type)) fail('Invalid declarative form field type.')
    names.add(field.name)
    if (field.type === 'select') {
      if (!Array.isArray(field.options) || field.options.length === 0 || !field.options.every(option => object(option) && text(option.label) && text(option.value))) {
        fail('Invalid declarative select options.')
      }
    }
  }
}

function validateSection(section) {
  if (!object(section) || !SECTION_TYPES.includes(section.type)) fail('Unsupported declarative component.')
  if (section.type === 'text') {
    if (!text(section.text)) fail('Invalid declarative text component.')
    if (section.tone !== undefined && !['default', 'muted', 'success', 'warning', 'danger'].includes(section.tone)) fail('Invalid declarative text tone.')
  } else if (section.type === 'checklist') {
    if (!text(section.id) || !text(section.storageKey) || !STORAGE_KEY.test(section.storageKey)) fail('Invalid declarative checklist.')
    if (!Array.isArray(section.items) || section.items.length === 0 || section.items.length > MAX_ITEMS) fail('Invalid declarative checklist items.')
    const ids = new Set()
    for (const item of section.items) {
      if (!object(item) || !text(item.id) || ids.has(item.id) || !text(item.title)) fail('Invalid declarative checklist item.')
      ids.add(item.id)
      if (item.detail !== undefined && typeof item.detail !== 'string') fail('Invalid declarative checklist detail.')
    }
  } else if (section.type === 'link') {
    if (!text(section.label) || !httpsUrl(section.url)) fail('Invalid declarative link component.')
  } else if (section.type === 'metrics') {
    if (!Array.isArray(section.items) || section.items.length === 0 || section.items.length > 20) fail('Invalid declarative metrics.')
    for (const item of section.items) {
      if (!object(item) || !text(item.label) || !(typeof item.value === 'string' || typeof item.value === 'number')) fail('Invalid declarative metric.')
    }
  } else if (section.type === 'list') {
    validateListColumns(section.columns)
    validateListItems(section.items)
    if (section.emptyText !== undefined && typeof section.emptyText !== 'string') fail('Invalid declarative list empty text.')
  } else if (section.type === 'form') {
    if (!text(section.storageKey) || !STORAGE_KEY.test(section.storageKey)) fail('Invalid declarative form storage key.')
    validateFormFields(section.fields)
  } else if (section.type === 'actions') {
    if (!Array.isArray(section.items) || section.items.length === 0 || section.items.length > 20) fail('Invalid declarative actions.')
    for (const action of section.items) {
      if (!object(action) || !text(action.label) || action.type !== 'resetLocalState' || !text(action.key) || !STORAGE_KEY.test(action.key)) {
        fail('Unsupported declarative action.')
      }
    }
  }
}

export function validateDeclarativeUi(value) {
  if (!object(value) || value.schemaVersion !== 1 || !object(value.page)) fail('Unsupported declarative UI spec.')
  const page = value.page
  if (!['dashboard', 'list', 'form'].includes(page.type)) fail('Unsupported declarative page type.')
  if (page.title !== undefined && !text(page.title)) fail('Invalid declarative page title.')
  if (page.subtitle !== undefined && typeof page.subtitle !== 'string') fail('Invalid declarative page subtitle.')
  if (page.type === 'dashboard') {
    if (!Array.isArray(page.sections) || page.sections.length === 0 || page.sections.length > MAX_SECTIONS) fail('Invalid declarative sections.')
    page.sections.forEach(validateSection)
  } else if (page.type === 'list') {
    validateListColumns(page.columns)
    validateListItems(page.items)
    if (page.emptyText !== undefined && typeof page.emptyText !== 'string') fail('Invalid declarative list empty text.')
  } else if (page.type === 'form') {
    if (!text(page.storageKey) || !STORAGE_KEY.test(page.storageKey)) fail('Invalid declarative form storage key.')
    validateFormFields(page.fields)
  }
  return clone(value)
}

async function readBoundedJson(path, maximum) {
  let handle
  try {
    handle = await open(path, 'r')
    if ((await handle.stat()).size > maximum) fail('App cache is too large.')
    const bytes = Buffer.alloc(maximum + 1)
    let length = 0
    while (length < bytes.length) {
      const chunk = await handle.read(bytes, length, bytes.length - length, length)
      if (chunk.bytesRead === 0) break
      length += chunk.bytesRead
    }
    if (length > maximum) fail('App cache is too large.')
    return JSON.parse(bytes.subarray(0, length).toString('utf8'))
  } finally {
    if (handle) await handle.close().catch(() => {})
  }
}

export function createDeclarativeReader({
  fetch: fetchImpl = globalThis.fetch,
  cacheRoot,
  getCatalog,
  shellVersion = DEFAULT_SHELL_VERSION,
  now = Date.now,
  onWarning,
} = {}) {
  const manifests = new Map()
  const specs = new Map()
  const warn = (stage, error) => onWarning?.(new Error(`Declarative app ${stage}: ${error instanceof Error ? error.message : String(error)}`))
  const cachePath = (kind, id, version) => cacheRoot
    ? join(cacheRoot, kind, createHash('sha256').update(id).digest('hex').slice(0, 32), `${version}.json`)
    : undefined

  const readCache = async (kind, id, version, maximum) => {
    const path = cachePath(kind, id, version)
    if (!path) return undefined
    try {
      const snapshot = await readBoundedJson(path, maximum + 4096)
      if (!object(snapshot) || snapshot.schemaVersion !== 1 || snapshot.kind !== kind || snapshot.id !== id || snapshot.version !== version || typeof snapshot.value !== 'object') return undefined
      return snapshot.value
    } catch (error) {
      if (error?.code !== 'ENOENT') warn('cache read failed', error)
      return undefined
    }
  }

  const writeCache = async (kind, id, version, value) => {
    const path = cachePath(kind, id, version)
    if (!path) return
    const temporary = `${path}.${randomUUID()}.tmp`
    try {
      await mkdir(dirname(path), { recursive: true })
      await writeFile(temporary, JSON.stringify({ schemaVersion: 1, kind, id, version, fetchedAt: now(), value }), { flag: 'wx', mode: 0o600 })
      await rename(temporary, path)
    } catch (error) {
      warn('cache write failed', error)
    } finally {
      await unlink(temporary).catch(error => { if (error?.code !== 'ENOENT') warn('cache cleanup failed', error) })
    }
  }

  const fetchJson = async (url, maximum, what) => {
    if (!httpsUrl(url)) fail(`The ${what} URL must be HTTPS without credentials.`)
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(new Error(`${what} request timed out.`)), FETCH_TIMEOUT_MS)
    try {
      const response = await fetchImpl(url, { headers: { accept: 'application/json' }, signal: controller.signal })
      if (!response.ok) fail(`The ${what} returned HTTP ${response.status}.`)
      const declared = Number(response.headers.get('content-length'))
      if (Number.isFinite(declared) && declared > maximum) fail(`The ${what} is too large.`)
      const bytes = new Uint8Array(await response.arrayBuffer())
      if (bytes.byteLength > maximum) fail(`The ${what} is too large.`)
      try { return { value: JSON.parse(new TextDecoder().decode(bytes)), bytes } } catch { fail(`The ${what} is invalid JSON.`) }
    } finally {
      clearTimeout(timeout)
    }
  }

  const readEntry = async id => {
    if (!text(id)) fail('An app id is required.', 400)
    const catalog = await getCatalog()
    const entry = catalog?.schemaVersion === 3 && Array.isArray(catalog.apps)
      ? catalog.apps.find(app => app.id === id)
      : undefined
    if (!entry) fail('This app is not listed in the app center.', 404)
    if (entry.kind !== 'declarative') fail('This app kind is not supported by this shell yet.', 400)
    if (!isShellCompatible(entry.shell, shellVersion)) fail('当前 GAIA 版本过低，需升级后使用。', 409)
    return entry
  }

  const readManifest = async (id, { force = false } = {}) => {
    const entry = await readEntry(id)
    const key = `${entry.id}@${entry.version}`
    if (!force && manifests.has(key)) return clone(manifests.get(key))
    try {
      const { value } = await fetchJson(entry.entry.manifestUrl, MAX_MANIFEST_BYTES, 'app manifest')
      const manifest = validatePublishedManifest(value, { entry, shellVersion })
      manifests.set(key, manifest)
      await writeCache('manifest', entry.id, entry.version, manifest)
      return clone(manifest)
    } catch (error) {
      warn('manifest fetch failed', error)
      const cached = await readCache('manifest', entry.id, entry.version, MAX_MANIFEST_BYTES)
      if (cached) return validatePublishedManifest(cached, { entry, shellVersion })
      throw error
    }
  }

  const readUi = async (id, { force = false } = {}) => {
    const manifest = await readManifest(id, { force })
    if (manifest.kind !== 'declarative') fail('This app kind is not supported by this shell yet.', 400)
    const key = `${manifest.id}@${manifest.version}`
    if (!force && specs.has(key)) return clone(specs.get(key))
    try {
      const { value, bytes } = await fetchJson(manifest.ui.specUrl, MAX_UI_BYTES, 'app UI spec')
      if (sha256(bytes) !== manifest.ui.specSha256) fail('Declarative UI failed integrity verification.', 502)
      const spec = validateDeclarativeUi(value)
      specs.set(key, spec)
      await writeCache('ui', manifest.id, manifest.version, spec)
      return clone(spec)
    } catch (error) {
      warn('UI spec fetch failed', error)
      const cached = await readCache('ui', manifest.id, manifest.version, MAX_UI_BYTES)
      if (cached) return validateDeclarativeUi(cached)
      throw error
    }
  }

  return {
    readManifest,
    readUi,
    readBundle: async (id, { force = false } = {}) => {
      const manifest = await readManifest(id, { force })
      const ui = await readUi(id, { force })
      return { manifest, ui }
    },
  }
}
