import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { classifyKind, publishArtifacts, type PublishedArtifact } from '../scripts/dsh-platform-publish.mjs'

const cleanup: Array<() => void | Promise<void>> = []

afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

async function tempArtifacts(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-platform-publish-'))
  cleanup.push(() => rm(dir, { recursive: true, force: true }))
  for (const [name, content] of Object.entries(files)) await writeFile(join(dir, name), content)
  return dir
}

function listen(handler: (request: IncomingMessage, response: ServerResponse) => void | Promise<void>): Promise<string> {
  return new Promise((resolve) => {
    const server = createServer(handler)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address === null || typeof address === 'string') throw new Error('unexpected server address')
      cleanup.push(() => new Promise<void>(done => server.close(() => done())))
      resolve(`http://127.0.0.1:${address.port}`)
    })
  })
}

async function readBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(Buffer.from(chunk as Buffer))
  return Buffer.concat(chunks)
}

interface TicketItem {
  kind: string
  filename: string
  contentType: string
  size: number
}

interface TicketRequest {
  token: string | string[] | undefined
  body: { jobId: string; artifacts: TicketItem[] }
}

interface CommitRequest {
  token: string | string[] | undefined
  body: { jobId: string; artifacts: PublishedArtifact[] }
}

describe('dsh platform publish', () => {
  it('classifies artifacts with the platform kind whitelist', () => {
    expect(classifyKind('setup.exe')).toBe('installer')
    expect(classifyKind('setup.exe.blockmap')).toBe('blockmap')
    expect(classifyKind('latest.yml')).toBe('feed')
    expect(classifyKind('checksums.txt')).toBe('checksums')
    expect(classifyKind('dsh-build-report.json')).toBe('report')
    expect(classifyKind('weird.bin')).toBe('other')
  })

  it('requests tickets, uploads bytes, and commits hashes', async () => {
    const payloads: Record<string, string> = {
      'deepseek-harness-0.3.0-rc.4-base.1-win-x64-unsigned.exe': 'installer-bytes',
      'deepseek-harness-0.3.0-rc.4-base.1-win-x64-unsigned.exe.blockmap': 'blockmap-bytes',
      'checksums.txt': 'sha256 sums',
      'dsh-build-report.json': '{"jobId":"job-1"}',
    }
    const dir = await tempArtifacts(payloads)
    const uploaded = new Map<string, { body: string; contentType: string | string[] | undefined }>()
    const captured: { ticket?: TicketRequest; commit?: CommitRequest } = {}
    const ticketStatus = 200
    const ticketEnvelope: unknown = null

    const base = await listen(async (request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1')
      const body = await readBody(request)
      if (request.method === 'POST' && url.pathname === '/api/dsh/build/uploadTicket') {
        captured.ticket = { token: request.headers['x-dsh-build-token'], body: JSON.parse(body.toString('utf8')) as TicketRequest['body'] }
        if (ticketEnvelope !== null) {
          response.writeHead(ticketStatus, { 'Content-Type': 'application/json' })
          response.end(JSON.stringify(ticketEnvelope))
          return
        }
        const tickets = captured.ticket.body.artifacts.map((item: TicketItem) => ({
          kind: item.kind,
          filename: item.filename,
          objectKey: `dsh-artifacts/jobs/job-1/win-x64/${item.kind}/${item.filename}`,
          uploadMethod: 'PUT',
          uploadUrl: `${base}/put/${item.filename}`,
          uploadHeaders: { 'Content-Type': item.contentType },
          expiresIn: 1800,
        }))
        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify({ code: 0, msg: '成功', data: { storage: 's3', expiresIn: 1800, tickets } }))
        return
      }
      if (request.method === 'PUT' && url.pathname.startsWith('/put/')) {
        const filename = decodeURIComponent(url.pathname.slice('/put/'.length))
        uploaded.set(filename, { body: body.toString('utf8'), contentType: request.headers['content-type'] })
        response.writeHead(200)
        response.end()
        return
      }
      if (request.method === 'POST' && url.pathname === '/api/dsh/build/artifactCommit') {
        captured.commit = { token: request.headers['x-dsh-build-token'], body: JSON.parse(body.toString('utf8')) as CommitRequest['body'] }
        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify({ code: 0, msg: '成功', data: captured.commit.body.artifacts }))
        return
      }
      response.writeHead(404)
      response.end()
    })

    const result = await publishArtifacts({
      artifactDir: dir,
      apiBase: `${base}/api/`,
      jobId: 'job-1',
      token: 'job-token',
      log: () => {},
    })

    const ticketRequest = captured.ticket
    const commitRequest = captured.commit
    if (ticketRequest === undefined || commitRequest === undefined) throw new Error('missing request capture')
    expect(ticketRequest.token).toBe('job-token')
    expect(ticketRequest.body.jobId).toBe('job-1')
    expect(ticketRequest.body.artifacts.map((item: TicketItem) => item.kind)).toEqual(['checksums', 'installer', 'blockmap', 'report'])
    expect(uploaded.size).toBe(4)
    expect(uploaded.get('deepseek-harness-0.3.0-rc.4-base.1-win-x64-unsigned.exe')).toEqual({
      body: 'installer-bytes',
      contentType: 'application/vnd.microsoft.portable-executable',
    })
    expect(commitRequest.token).toBe('job-token')
    expect(commitRequest.body.artifacts).toHaveLength(4)
    const installer = commitRequest.body.artifacts.find((item: PublishedArtifact) => item.kind === 'installer')
    expect(installer).toMatchObject({
      kind: 'installer',
      filename: 'deepseek-harness-0.3.0-rc.4-base.1-win-x64-unsigned.exe',
      objectKey: 'dsh-artifacts/jobs/job-1/win-x64/installer/deepseek-harness-0.3.0-rc.4-base.1-win-x64-unsigned.exe',
      size: Buffer.byteLength('installer-bytes'),
      sha256: createHash('sha256').update('installer-bytes').digest('hex'),
    })
    expect(result).toEqual(commitRequest.body.artifacts)
  })

  it('fails before upload when the platform rejects the job token', async () => {
    const dir = await tempArtifacts({ 'setup.exe': 'x' })
    let ticketCalls = 0
    const base = await listen(async (request, response) => {
      if (request.url === '/api/dsh/build/uploadTicket') ticketCalls++
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify({ code: 10700019, msg: '构建上传凭证无效或已过期', data: null }))
    })
    await expect(publishArtifacts({
      artifactDir: dir,
      apiBase: `${base}/api`,
      jobId: 'job-1',
      token: 'bad-token',
      log: () => {},
    })).rejects.toThrow(/10700019.*构建上传凭证无效或已过期/u)
    expect(ticketCalls).toBe(1)
  })

  it('requires job token and a non-empty artifact directory', async () => {
    const dir = await tempArtifacts({})
    await expect(publishArtifacts({ artifactDir: dir, apiBase: 'https://dsh.example.com/api', jobId: 'job-1', token: '' }))
      .rejects.toThrow(/DSH_BUILD_TOKEN/u)
    const filled = await tempArtifacts({ 'setup.exe': 'x' })
    await expect(publishArtifacts({ artifactDir: filled, apiBase: 'https://dsh.example.com/api', jobId: '', token: 'tok' }))
      .rejects.toThrow(/DSH_JOB_ID/u)
    await expect(publishArtifacts({ artifactDir: dir, apiBase: 'https://dsh.example.com/api', jobId: 'job-1', token: 'tok' }))
      .rejects.toThrow(/产物目录为空/u)
  })
})
