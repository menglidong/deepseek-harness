import type { SidebarBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-sidebar/client'
import css from './Brand.module.css'

const TENANT_PRODUCT_NAME_GLOBAL = '__DSH_TENANT_PRODUCT_NAME__'

const GAIA_MARK_PATH = 'M 39.335 11.423 C 32.076 13.183, 23.504 17.741, 17.788 22.881 C 12.530 27.608, 4.746 37.908, 3.040 42.395 L 1.986 45.168 6.107 41.641 C 13.955 34.923, 25.557 31, 37.580 31 C 41.517 31, 50.310 32.163, 57.119 33.584 C 75.244 37.366, 82.565 35.662, 86.929 26.647 C 90.098 20.101, 89.812 19.524, 81.750 16.177 C 67.922 10.438, 51.149 8.558, 39.335 11.423 M 26 37.433 C 15.144 40.458, 5.679 47.737, 2.403 55.578 C -2.600 67.551, 5.128 81.953, 20.384 89.093 C 25.658 91.561, 39 94.525, 39 93.228 C 39 92.986, 37.927 91.944, 36.616 90.913 C 32.971 88.045, 28.352 80.160, 26.458 73.569 C 23.242 62.382, 26.506 49.831, 35.038 40.575 L 39.255 36 34.877 36.089 C 32.470 36.139, 28.475 36.743, 26 37.433 M 61.271 54.964 C 57.604 56.628, 53.016 61.782, 53.004 64.250 C 53.002 64.662, 54.470 65, 56.266 65 C 64.054 65, 71 71.967, 71 79.780 C 71 91.400, 59.055 98.406, 39.500 98.256 C 24.927 98.144, 11.503 92.892, 4.028 84.379 C 0.135 79.945, 0.192 81.613, 4.212 89.778 C 10.363 102.274, 22.803 113.005, 35.783 117.015 C 44.503 119.708, 58.468 119.717, 67.145 117.036 C 82.242 112.370, 94.106 100.680, 99.657 85 C 101.525 79.722, 101.962 76.400, 101.979 67.332 C 101.991 61.189, 101.727 55.452, 101.393 54.582 C 100.871 53.221, 98.322 53.003, 83.143 53.022 C 67.911 53.041, 64.922 53.306, 61.271 54.964'

export function GaiaBrandMark({ size }: SidebarBrandMarkOwnerProps) {
  return (
    <svg width={(size * 104) / 112} height={size} viewBox="0 0 104 112" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="gaia-sidebar-mark" x1="0" y1="0" x2="102" y2="112" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#6BC9F8" />
          <stop offset="0.35" stopColor="#18A0E6" />
          <stop offset="0.7" stopColor="#007ECA" />
          <stop offset="1" stopColor="#005BAC" />
        </linearGradient>
      </defs>
      <path d={GAIA_MARK_PATH} transform="translate(-0.1 -8.5)" fill="url(#gaia-sidebar-mark)" fillRule="evenodd" />
    </svg>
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
