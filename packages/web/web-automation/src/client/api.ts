/** Same-origin authenticated fetch helpers for the web-automation Host routes. */

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`${path} failed: HTTP ${response.status}`)
  return (await response.json()) as T
}

export function setStreamVisible(sessionId: string, streamId: string, visible: boolean): Promise<{ ok: boolean }> {
  return postJson('/api/web-automation/visibility', { sessionId, streamId, visible })
}

export function selectPage(sessionId: string, pageLabel: string): Promise<{ ok: boolean }> {
  return postJson('/api/web-automation/select-page', { sessionId, pageLabel })
}

export function launchEgo(sessionId: string): Promise<{ ok: boolean; installed: boolean; error?: string }> {
  return postJson('/api/web-automation/launch', { sessionId })
}
