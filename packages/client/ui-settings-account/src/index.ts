/** Host configuration for the account settings client. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-settings'
import { ContactConfig, CONTACT_CONFIG_GLOBAL } from './contact-config.ts'
import { Config } from './config.ts'

export { Config }

function resolveContactConfig(config: Config): ContactConfig {
  const enabled = process.env.DSH_TENANT_FEEDBACK_ENABLED?.trim().toLowerCase()
  const feedbackUrl = process.env.DSH_TENANT_FEEDBACK_URL?.trim()
  return ContactConfig({
    contactEnabled: enabled === undefined || enabled === ''
      ? config.contactEnabled
      : !['0', 'false', 'off', 'no'].includes(enabled),
    contactFormUrl: feedbackUrl === undefined || feedbackUrl === '' ? config.contactFormUrl : feedbackUrl,
    contactSource: config.contactSource,
  })
}

/**
 * Publish public questionnaire options before browser plugins activate.
 * @param ctx - Host context collecting page initialization data.
 * @param config - validated deployment options.
 */
export function apply(ctx: Context, config: Config): void {
  ctx.inject(['settings'], (scope) => {
    scope.effect(() => scope.settings.configure({ auto: false }, ctx.fiber))
  })
  const contact = resolveContactConfig(config)
  ctx.on('webserver/index-inject', (table) => {
    table.push({ kind: 'global', name: CONTACT_CONFIG_GLOBAL, value: contact })
  })
}
