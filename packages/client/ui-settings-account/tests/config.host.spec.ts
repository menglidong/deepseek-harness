/** Public questionnaire options are emitted in the page bootstrap. */
import { Context } from '@deepseek-ai/cordis'
import { expect, it, onTestFinished, vi } from 'vitest'
import type { IndexInjection, WebServer } from '@deepseek-ai/dsh-host-webserver'
import { apply, Config } from '../src/index.ts'
import { CONTACT_CONFIG_GLOBAL } from '../src/contact-config.ts'

/** The Peer an index render speaks for; this listener reads no field of it. */
const PAGE_PEER = { principal: { kind: 'owner' } } as Parameters<WebServer['renderIndex']>[1]

it('injects configured contact options and removes the listener on disposal', async () => {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  const config: Config = Config({ contactSource: 'harness' })
  await ctx.plugin({ Config, apply }, { contactSource: 'harness' })
  const table: IndexInjection[] = []
  ctx.emit('webserver/index-inject', table, PAGE_PEER)
  expect(table).toEqual([{ kind: 'global', name: CONTACT_CONFIG_GLOBAL, value: {
    contactEnabled: config.contactEnabled, contactFormUrl: config.contactFormUrl, contactSource: config.contactSource,
  } }])
  await ctx.fiber.dispose()
  table.length = 0
  ctx.emit('webserver/index-inject', table, PAGE_PEER)
  expect(table).toEqual([])
})

it('hides the generated account form and releases its policy on disposal', async () => {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  const release = vi.fn()
  const configure = vi.fn(() => release)
  ctx.provide('settings', { configure } as never)
  const fiber = await ctx.plugin({ Config, apply })
  await ctx.fiber.await()
  expect(configure).toHaveBeenCalledWith({ auto: false }, fiber)
  await fiber.dispose()
  expect(release).toHaveBeenCalledOnce()
})

it('applies tenant feedback env overrides to the injected contact options', async () => {
  vi.stubEnv('DSH_TENANT_FEEDBACK_ENABLED', 'false')
  vi.stubEnv('DSH_TENANT_FEEDBACK_URL', 'https://example.test/feedback')
  onTestFinished(() => { vi.unstubAllEnvs() })
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin({ Config, apply }, {})
  const table: IndexInjection[] = []
  ctx.emit('webserver/index-inject', table, PAGE_PEER)
  expect(table).toEqual([{ kind: 'global', name: CONTACT_CONFIG_GLOBAL, value: {
    contactEnabled: false,
    contactFormUrl: 'https://example.test/feedback',
    contactSource: '',
  } }])
})

it('publishes the verified tenant product name as a browser global', async () => {
  vi.stubEnv('DSH_TENANT_PRODUCT_NAME', 'GAIA 智能体')
  onTestFinished(() => { vi.unstubAllEnvs() })
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin({ Config, apply }, {})
  const table: IndexInjection[] = []
  ctx.emit('webserver/index-inject', table, PAGE_PEER)
  expect(table).toEqual([
    { kind: 'global', name: CONTACT_CONFIG_GLOBAL, value: {
      contactEnabled: true,
      contactFormUrl: 'https://dsh.mldong.com/',
      contactSource: '',
    } },
    { kind: 'global', name: '__DSH_TENANT_PRODUCT_NAME__', value: 'GAIA 智能体' },
  ])
})
