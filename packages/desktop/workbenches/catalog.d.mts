export interface WorkbenchCatalogText {
  zh: string
  en?: string
}

export interface WorkbenchCatalogCategory {
  id: string
  name: WorkbenchCatalogText
}

export interface WorkbenchCatalogDistribution {
  type: 'npm' | 'github-release' | 'github-source' | 'https-release'
  version: string
  name?: string
  url?: string
  sha256?: string
  integrity?: string
  commit?: string
}

export interface WorkbenchCatalogScreenshot {
  url: string
  alt: string
  sha256: string
  width: number
  height: number
  bytes: number
}

export interface WorkbenchCatalogEntry {
  id: string
  owner: string
  repository: string
  url: string
  source?: 'internal'
  name: string
  nameEn?: string
  author?: string
  description: { zh: string; en: string }
  category: string
  version: string
  license: string
  avatar?: string
  homepage?: string
  distribution: WorkbenchCatalogDistribution
  screenshots: WorkbenchCatalogScreenshot[]
  workbenchId?: string
  legacyWorkbenchIds?: string[]
}

export interface WorkbenchCatalog {
  schemaVersion: 2
  kind: 'catalog'
  categories: WorkbenchCatalogCategory[]
  workbenches: WorkbenchCatalogEntry[]
}

export class CatalogError extends Error {
  status: number
}

export const DEFAULT_CATALOG_URL: string
export function validatePublishedCatalog(value: unknown): WorkbenchCatalog
