import type { SidebarBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { HeroBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import heroMarkUrl from './assets/gaia-hero-mark.png'
import css from './Brand.module.css'

const TENANT_PRODUCT_NAME_GLOBAL = '__DSH_TENANT_PRODUCT_NAME__'

/** Owner decision: sidebar brand text stands alone without a leading mark icon. */
export function GaiaBrandMark(_props: SidebarBrandMarkOwnerProps): null {
  return null
}

/** Blank-home brand mark ahead of the hero headline, using the GAIA swirl artwork. */
export function GaiaHeroBrandMark({ size }: HeroBrandMarkOwnerProps) {
  return (
    <img
      src={heroMarkUrl}
      width={size}
      height={size}
      style={{ width: `${size}px`, height: `${size}px`, objectFit: 'contain', display: 'block' }}
      alt=""
      aria-hidden="true"
      data-gaia-hero-mark=""
    />
  )
}

export function GaiaBrandName() {
  const tenant = (globalThis as Partial<Record<typeof TENANT_PRODUCT_NAME_GLOBAL, unknown>>)[TENANT_PRODUCT_NAME_GLOBAL]
  const productName = typeof tenant === 'string' ? tenant.trim() : ''
  if (productName !== '') return <span className={css.productName}>{productName}</span>
  return (
    <svg width={(24 * 91) / 25} height="24" viewBox="151 7 91 25" fill="none" aria-hidden="true">
      <path fill="currentColor" transform="translate(152.033 30.200) scale(0.030000 -0.030000)" d="M421 -8Q340 -8 272 18.5Q204 45 154 93.5Q104 142 76 207Q48 272 48 350Q48 428 76 493Q104 558 154.5 606.5Q205 655 273 681.5Q341 708 423 708Q506 708 575 681Q644 654 692 600L630 538Q587 580 536.5 599.5Q486 619 427 619Q367 619 315.5 599Q264 579 226.5 543Q189 507 168.5 457.5Q148 408 148 350Q148 293 168.5 243.5Q189 194 226.5 157.5Q264 121 315 101Q366 81 426 81Q482 81 533.5 98.5Q585 116 629 157L686 81Q634 37 564.5 14.5Q495 -8 421 -8ZM686 81L590 94L590 354L686 354Z" />
      <path fill="currentColor" transform="translate(179.393 30.200) scale(0.030000 -0.030000)" d="M-1 0L316 700L415 700L733 0L628 0L345 644L385 644L102 0ZM134 175L161 255L555 255L584 175Z" />
      <path fill="currentColor" transform="translate(205.553 30.200) scale(0.030000 -0.030000)" d="M105 0L105 700L205 700L205 0Z" />
      <path fill="currentColor" transform="translate(219.053 30.200) scale(0.030000 -0.030000)" d="M-1 0L316 700L415 700L733 0L628 0L345 644L385 644L102 0ZM134 175L161 255L555 255L584 175Z" />
    </svg>
  )
}
