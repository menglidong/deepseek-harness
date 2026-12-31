/**
 * Turn a checkbox selection of registry module ids into the packaging effects:
 *   - enabledBundles / disabledHostRows -> signed overlay + tenant.modules.json
 *   - L2 build resources -> local build inputs (packager skill bake etc.)
 *   - L3 catalog items -> delivery notes only (not installed by the base)
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

export const DEFAULT_REGISTRY_PATH = join(here, '..', 'registry', 'modules.json')

export function loadRegistry(path = DEFAULT_REGISTRY_PATH) {
  const registry = JSON.parse(readFileSync(path, 'utf8'))
  if (registry.schemaVersion !== 1 || !Array.isArray(registry.modules)) {
    throw new Error(`模块注册表格式非法: ${path}`)
  }
  const byId = new Map(registry.modules.map(m => [m.id, m]))
  return { registry, byId, path }
}

export function defaultSelectionIds(registry) {
  return registry.modules.filter(m => m.default === true).map(m => m.id)
}

/**
 * @param {object} registry loaded registry object
 * @param {string[]|undefined} selectedIds explicit selection (undefined -> defaults)
 */
export function resolveSelection(registry, selectedIds) {
  const byId = new Map(registry.modules.map(m => [m.id, m]))
  const requested = selectedIds === undefined ? defaultSelectionIds(registry) : selectedIds
  if (!Array.isArray(requested)) throw new Error('selection.modules 必须为数组')

  const unknown = requested.filter(id => !byId.has(id))
  if (unknown.length > 0) {
    throw new Error(`selection 含未知模块 id: ${unknown.join(', ')}`)
  }

  const selected = new Set()
  const autoDeps = []
  const queue = [...new Set(requested)]
  while (queue.length > 0) {
    const id = queue.shift()
    if (selected.has(id)) continue
    const mod = byId.get(id)
    selected.add(id)
    for (const dep of mod.dependsOn || []) {
      if (!selected.has(dep)) {
        if (!byId.has(dep)) throw new Error(`模块 ${id} 依赖不存在的模块: ${dep}`)
        autoDeps.push({ module: id, dependsOn: dep })
        queue.push(dep)
      }
    }
  }

  // Conflict check (both selected -> error)
  for (const id of selected) {
    const mod = byId.get(id)
    for (const other of mod.conflicts || []) {
      if (selected.has(other)) throw new Error(`模块冲突: ${id} 与 ${other} 不能同时勾选`)
    }
  }

  const orderedSelected = registry.modules.filter(m => selected.has(m.id)).map(m => m.id)
  const enabledBundles = []
  const disabledHostRows = []
  const l2Modules = []
  const l3Modules = []
  const toggles = []

  for (const mod of registry.modules) {
    const isSelected = selected.has(mod.id)
    if (mod.kind === 'host-plugin') {
      toggles.push({ id: mod.id, enabled: isSelected })
      if (!isSelected) disabledHostRows.push(mod.apply.rowId)
      continue
    }
    if (mod.kind === 'optional-bundle') {
      toggles.push({ id: mod.id, enabled: isSelected })
      if (isSelected) enabledBundles.push(mod.apply.package)
      continue
    }
    if (!isSelected) continue
    if (mod.tier === 'L2') l2Modules.push(mod)
    else if (mod.tier === 'L3') l3Modules.push(mod)
  }

  const modulesManifest = {
    schemaVersion: 1,
    enabledBundles,
    disabledHostRows,
    modules: toggles,
  }

  return {
    selectedIds: orderedSelected,
    autoDeps,
    enabledBundles,
    disabledHostRows,
    l2Modules,
    l3Modules,
    modulesManifest,
  }
}
