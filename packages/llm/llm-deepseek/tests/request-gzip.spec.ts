import { createServer } from 'node:http'
import type { IncomingHttpHeaders } from 'node:http'
import { once } from 'node:events'
import { gunzipSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { adapter, assemble, options, sse, textEvents, user } from './helpers.ts'

interface RecordedRequest {
  headers: IncomingHttpHeaders
  body: Record<string, unknown>
  wireBytes: number
}

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!()
})

async function gzipServer(advertise: boolean) {
  const requests: RecordedRequest[] = []
  const http = createServer((request, response) => {
    const parts: Buffer[] = []
    request.on('data', (part: Buffer) => { parts.push(part) })
    request.on('end', () => {
      const raw = Buffer.concat(parts)
      const gzipped = request.headers['content-encoding'] === 'gzip'
      const text = gzipped ? gunzipSync(raw).toString('utf8') : raw.toString('utf8')
      requests.push({ headers: request.headers, body: JSON.parse(text) as Record<string, unknown>, wireBytes: raw.length })
      response.setHeader('content-type', 'text/event-stream')
      if (advertise) response.setHeader('x-dsh-request-encoding', 'gzip')
      response.end(sse(textEvents))
    })
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  cleanups.push(async () => {
    const closed = new Promise<void>((resolve, reject) => http.close((error) => {
      if (error) reject(error)
      else resolve()
    }))
    http.closeAllConnections()
    await closed
  })
  const address = http.address()
  if (address === null || typeof address === 'string') throw new Error('missing loopback port')
  return { url: `http://127.0.0.1:${address.port}/anthropic`, requests }
}

describe('request body gzip negotiation', () => {
  it('compresses large request bodies only after the endpoint advertises gzip', async () => {
    const http = await gzipServer(true)
    const llm = adapter({ baseURL: http.url })
    const big = '上下文'.repeat(30_000)
    const first = await assemble(llm.stream(options({ messages: [user(big)] })))
    const second = await assemble(llm.stream(options({ messages: [user(big)] })))
    expect(first.assembler.finish.kind).toBe('stop')
    expect(second.assembler.finish.kind).toBe('stop')
    expect(http.requests).toHaveLength(2)
    expect(http.requests[0]?.headers['content-encoding']).toBeUndefined()
    expect(http.requests[1]?.headers['content-encoding']).toBe('gzip')
    expect(http.requests[1]?.wireBytes).toBeLessThan(http.requests[0]?.wireBytes ?? 0)
    for (const request of http.requests) {
      expect((request.body.messages as Array<{ content: Array<{ text: string }> }>)[0]?.content[0]?.text).toBe(big)
    }
  })

  it('never compresses when the endpoint does not advertise gzip', async () => {
    const http = await gzipServer(false)
    const llm = adapter({ baseURL: http.url })
    const big = '上下文'.repeat(30_000)
    await assemble(llm.stream(options({ messages: [user(big)] })))
    await assemble(llm.stream(options({ messages: [user(big)] })))
    expect(http.requests).toHaveLength(2)
    expect(http.requests[0]?.headers['content-encoding']).toBeUndefined()
    expect(http.requests[1]?.headers['content-encoding']).toBeUndefined()
  })

  it('keeps small requests uncompressed even when gzip is advertised', async () => {
    const http = await gzipServer(true)
    const llm = adapter({ baseURL: http.url })
    await assemble(llm.stream(options({ messages: [user('hello')] })))
    await assemble(llm.stream(options({ messages: [user('hello')] })))
    expect(http.requests).toHaveLength(2)
    expect(http.requests[0]?.headers['content-encoding']).toBeUndefined()
    expect(http.requests[1]?.headers['content-encoding']).toBeUndefined()
  })
})
