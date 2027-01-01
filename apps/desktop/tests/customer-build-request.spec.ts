import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  evaluateCustomerBuildRequest,
  main,
  parseCustomerBuildRequest,
  type CustomerBuildRequest,
} from '../scripts/verify-customer-build-request.ts'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '..', '..', '..')
const productVersion = JSON.parse(readFileSync(join(repoRoot, 'apps', 'desktop', 'package.json'), 'utf8')).version as string
const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  roots.push(dir)
  return dir
}

function keyPair(): { privateKey: KeyObject; publicBase64: string } {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const jwk = publicKey.export({ format: 'jwk' }) as { x?: string }
  const raw = Buffer.from(jwk.x ?? '', 'base64url')
  if (raw.length !== 32) throw new Error('unexpected Ed25519 public key length')
  return { privateKey, publicBase64: raw.toString('base64') }
}

function manifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    projectKey: 'acme',
    tenantId: 'acme',
    projectNo: 'acme',
    configVersion: 2,
    configHash: 'a'.repeat(64),
    baseCompatRange: '*',
    brand: {
      productName: 'Acme 助手',
      companyName: 'Acme 公司',
      appId: 'com.acme.harness',
      protocol: { name: 'Acme', scheme: 'acme' },
    },
    runtime: {
      origin: 'https://dsh.acme.com',
      baseURL: 'https://dsh.acme.com/anthropic',
      apiKeyRoute: true,
      apiKeyModels: [],
      customProvider: true,
      telemetry: { disabled: true },
      webTools: 'disabled',
    },
    distribution: { mode: 'self-hosted', channel: 'stable' },
    plugins: { mode: 'builtin', marketBundle: 'disabled', officialCatalog: 'keep' },
    files: ['tenant-profile.json', 'tenant.cordis.patch.yml'],
    ...overrides,
  }
}

function signedBundle(
  privateKey: KeyObject,
  manifestValue: unknown = manifest(),
  options: { keyId?: string; extraFiles?: Record<string, string> } = {},
): string {
  const payload: Record<string, string> = {
    'tenant-profile.json': JSON.stringify(manifestValue, null, 2),
    'tenant.cordis.patch.yml': '# overlay\n- id: llm-deepseek\n  disabled: true\n',
    ...options.extraFiles,
  }
  const payloadJson = JSON.stringify(payload, null, 2)
  const digest = createHash('sha256').update(payloadJson, 'utf8').digest()
  const signature = `ed25519:${options.keyId ?? 'acme-key'}:${sign(null, digest, privateKey).toString('base64')}`
  return JSON.stringify({ schemaVersion: 1, algorithm: 'ed25519', sha256: digest.toString('hex'), signature, payloadJson }, null, 2)
}

function makeRequest(overrides: Partial<CustomerBuildRequest> = {}): CustomerBuildRequest {
  const { privateKey, publicBase64 } = keyPair()
  const modules = {
    schemaVersion: 1,
    enabledBundles: ['@deepseek-ai/dsh-timeline'],
    disabledHostRows: ['remote-config', 'token-usage'],
    modules: [{ id: 'host:token-usage', enabled: false }],
  }
  const bundleJson = signedBundle(privateKey, manifest({
    files: ['tenant-profile.json', 'tenant.cordis.patch.yml', 'tenant.modules.json'],
  }), { extraFiles: { 'tenant.modules.json': JSON.stringify(modules, null, 2) } })
  return {
    schemaVersion: 1,
    requestId: '20261231-acme-1a2b3c4d',
    customerCode: 'acme',
    projectKey: 'acme',
    buildVersion: `${productVersion}-acme.2`,
    dshVersion: productVersion,
    embedPackager: true,
    keyId: 'acme-key',
    publicKeys: { 'acme-key': publicBase64 },
    configHash: 'a'.repeat(64),
    bundleJson,
    createdAt: '2026-12-31T05:30:00Z',
    ...overrides,
  }
}

describe('customer build request verification', () => {
  it('evaluates a valid request and derives workflow outputs', () => {
    const request = makeRequest()
    const outputs = evaluateCustomerBuildRequest(request, productVersion)
    expect(outputs).toMatchObject({
      customerCode: 'acme',
      buildVersion: `${productVersion}-acme.2`,
      productVersion,
      appId: 'com.acme.harness',
      productName: 'Acme 助手',
      protocolName: 'Acme',
      protocolScheme: 'acme',
      userDataName: 'acme-dsh-desktop',
      profileDirName: 'acme-dsh',
      artifactPrefix: 'acme',
      cdnHost: 'dsh.acme.com',
      updateChannel: 'stable',
      configHash: 'a'.repeat(64),
      keyId: 'acme-key',
      embedPackager: false,
      enabledBundles: ['@deepseek-ai/dsh-timeline'],
      disabledHostRows: ['remote-config', 'token-usage'],
    })
    expect(outputs.bundleSha256).toMatch(/^[a-f0-9]{64}$/u)
    expect(outputs.payloadSha256).toMatch(/^[a-f0-9]{64}$/u)
    expect(JSON.parse(outputs.publicKeysJson)).toEqual(request.publicKeys)
  })

  it('prefers distribution.feedOrigin for the CDN host', () => {
    const { privateKey, publicBase64 } = keyPair()
    const bundleJson = signedBundle(privateKey, manifest({
      distribution: { mode: 'self-hosted', channel: 'nightly', feedOrigin: 'https://cdn.acme.com:8443' },
    }))
    const outputs = evaluateCustomerBuildRequest(makeRequest({
      bundleJson,
      publicKeys: { 'acme-key': publicBase64 },
      buildVersion: `${productVersion}-acme.2`,
    }), productVersion)
    expect(outputs.cdnHost).toBe('cdn.acme.com:8443')
    expect(outputs.updateChannel).toBe('nightly')
  })

  it('requires a customer identity that can coexist with GAIA on one machine', () => {
    const { privateKey, publicBase64 } = keyPair()
    const make = (brand: Record<string, unknown>) => {
      const bundleJson = signedBundle(privateKey, manifest({ brand }))
      return makeRequest({ bundleJson, publicKeys: { 'acme-key': publicBase64 } })
    }
    const baseBrand = {
      productName: 'Acme 助手', companyName: 'Acme 公司', appId: 'com.acme.harness',
      protocol: { name: 'Acme', scheme: 'acme' },
    }
    expect(() => evaluateCustomerBuildRequest(make({ ...baseBrand, appId: undefined }), productVersion))
      .toThrow(/brand\.appId/u)
    expect(() => evaluateCustomerBuildRequest(make({ ...baseBrand, appId: 'com.gaia.dsh' }), productVersion))
      .toThrow(/must differ from GAIA/u)
    expect(() => evaluateCustomerBuildRequest(make({ ...baseBrand, protocol: undefined }), productVersion))
      .toThrow(/brand\.protocol\.scheme is required/u)
    expect(() => evaluateCustomerBuildRequest(make({ ...baseBrand, protocol: { scheme: 'gaia' } }), productVersion))
      .toThrow(/must differ from GAIA/u)
    expect(() => evaluateCustomerBuildRequest(make({ ...baseBrand, productName: 'GAIA' }), productVersion))
      .toThrow(/must differ from GAIA/u)
    expect(() => evaluateCustomerBuildRequest(make({ ...baseBrand, productName: 'Acme/Bad' }), productVersion))
      .toThrow(/unsafe for Windows/u)
  })

  it('rejects version, customer, key, hash and tamper mismatches', () => {
    const request = makeRequest()
    expect(() => evaluateCustomerBuildRequest({ ...request, buildVersion: `${productVersion}-acme.` }, productVersion)).toThrow(/suffix must be/u)
    expect(() => evaluateCustomerBuildRequest({ ...request, buildVersion: `${productVersion}-other.2` }, productVersion)).toThrow(/suffix must be/u)
    expect(() => evaluateCustomerBuildRequest({ ...request, dshVersion: '9.9.9' }, productVersion)).toThrow(/dshVersion/u)
    expect(() => evaluateCustomerBuildRequest({ ...request, projectKey: 'beta' }, productVersion)).toThrow(/projectKey mismatch/u)
    expect(() => evaluateCustomerBuildRequest({ ...request, configHash: 'b'.repeat(64) }, productVersion)).toThrow(/configHash/u)
    expect(() => evaluateCustomerBuildRequest({ ...request, keyId: 'other-key' }, productVersion)).toThrow(/keyId/u)
    expect(() => evaluateCustomerBuildRequest({ ...request, bundleJson: request.bundleJson.replace('Acme', 'Evil') }, productVersion)).toThrow(/digest does not match/u)
  })

  it('validates request.json structure', () => {
    const request = makeRequest()
    expect(parseCustomerBuildRequest(request)).toEqual({ ...request, embedPackager: false })
    expect(parseCustomerBuildRequest({ ...request, embedPackager: undefined })).toMatchObject({ embedPackager: false })
    expect(() => parseCustomerBuildRequest({ ...request, extra: 1 })).toThrow(/unsupported/u)
    expect(() => parseCustomerBuildRequest({ ...request, schemaVersion: 2 })).toThrow(/schemaVersion/u)
    expect(() => parseCustomerBuildRequest({ ...request, requestId: '../bad' })).toThrow(/requestId/u)
    expect(() => parseCustomerBuildRequest({ ...request, customerCode: 'BadCode' })).toThrow(/customerCode/u)
    expect(() => parseCustomerBuildRequest({ ...request, embedPackager: 'yes' })).toThrow(/embedPackager/u)
    expect(() => parseCustomerBuildRequest({ ...request, publicKeys: {} })).toThrow(/publicKeys/u)
    expect(() => parseCustomerBuildRequest({ ...request, configHash: 'zz' })).toThrow(/configHash/u)
  })

  it('CLI writes the bundle and GitHub env outputs and rejects a bad request hash', () => {
    const dir = tempDir('dsh-customer-request-')
    const request = makeRequest()
    const requestText = JSON.stringify(request, null, 2)
    const requestPath = join(dir, 'request.json')
    writeFileSync(requestPath, requestText, 'utf8')
    const bundleOut = join(dir, 'bundle.json')
    const githubEnv = join(dir, 'github.env')
    const githubOutput = join(dir, 'github.out')
    const requestSha256 = createHash('sha256').update(requestText, 'utf8').digest('hex')
    const outputs = main([
      '--request', requestPath,
      '--expected-sha256', requestSha256,
      '--bundle-out', bundleOut,
      '--github-env', githubEnv,
      '--github-output', githubOutput,
      '--repo-root', repoRoot,
    ])
    expect(outputs.buildVersion).toBe(`${productVersion}-acme.2`)
    expect(readFileSync(bundleOut, 'utf8')).toBe(request.bundleJson)
    const envText = readFileSync(githubEnv, 'utf8')
    expect(envText).toContain('CUSTOMER_CODE=acme\n')
    expect(envText).toContain(`BUILD_VERSION=${productVersion}-acme.2\n`)
    expect(envText).toContain('APP_ID=com.acme.harness\n')
    expect(envText).toContain('PRODUCT_NAME=Acme 助手\n')
    expect(envText).toContain('PROTOCOL_SCHEME=acme\n')
    expect(envText).toContain('USER_DATA_NAME=acme-dsh-desktop\n')
    expect(envText).toContain('PROFILE_DIR_NAME=acme-dsh\n')
    expect(envText).toContain('ARTIFACT_PREFIX=acme\n')
    expect(envText).toContain('CDN_HOST=dsh.acme.com\n')
    expect(envText).toContain('EMBED_PACKAGER=false\n')
    expect(envText).toContain('ENABLED_BUNDLES_JSON=["@deepseek-ai/dsh-timeline"]\n')
    expect(envText).toContain('DISABLED_HOST_ROWS_JSON=["remote-config","token-usage"]\n')
    expect(readFileSync(githubOutput, 'utf8')).toContain(`build_version=${productVersion}-acme.2\n`)

    expect(() => main([
      '--request', requestPath,
      '--expected-sha256', 'f'.repeat(64),
      '--repo-root', repoRoot,
    ])).toThrow(/sha256 mismatch/u)
  })
})
