/** Well-known browser global carrying the verified tenant product name. */
export const TENANT_PRODUCT_NAME_GLOBAL = '__DSH_TENANT_PRODUCT_NAME__'

/** Host environment variable that carries the verified tenant product name. */
export const TENANT_PRODUCT_NAME_ENV = 'DSH_TENANT_PRODUCT_NAME'

/** Normalize a non-empty product name candidate. */
export function normalizeProductName(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed === '' ? undefined : trimmed
}

/** Resolve the product title from the Host-injected tenant name or the build fallback. */
export function resolveClientProductTitle(fallback: string): string {
  const page = globalThis as Partial<Record<typeof TENANT_PRODUCT_NAME_GLOBAL, unknown>>
  const productName = page[TENANT_PRODUCT_NAME_GLOBAL]
  return typeof productName === 'string' ? normalizeProductName(productName) ?? fallback : fallback
}
