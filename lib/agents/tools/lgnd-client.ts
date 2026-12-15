export interface LgndHttpError {
  status: number
  body: string
}

export type LgndResponse<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: LgndHttpError }

export interface LgndRequest {
  endpoint: string
  apiKey: string
  body?: unknown
  method?: 'GET' | 'POST'
  signal?: AbortSignal
}

const redact = (text: string, apiKey: string) => {
  const key = apiKey.replace(/^Bearer\s+/i, '')
  return text
    .replace(/(authorization\s*[:=]\s*)(?:bearer\s+)?[^\s,"'}]+/gi, '$1[REDACTED]')
    .replace(/Bearer\s+[^\s,"'}]+/gi, 'Bearer [REDACTED]')
    .replaceAll(key, '[REDACTED]')
    .slice(0, 2000)
}

/** Performs LGND HTTP I/O only; response interpretation belongs in lgnd-evidence. */
export async function requestLgnd<T = unknown>({ endpoint, apiKey, body, method = 'POST', signal }: LgndRequest): Promise<LgndResponse<T>> {
  const headers: Record<string, string> = { Authorization: apiKey.startsWith('Bearer ') ? apiKey : `Bearer ${apiKey}` }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  let response: Response
  try {
    response = await fetch(endpoint, {
      method,
      headers,
      signal,
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    })
  } catch (error) {
    return { ok: false, error: { status: 0, body: redact(error instanceof Error ? error.message : String(error), apiKey) } }
  }
  if (!response.ok) {
    return { ok: false, error: { status: response.status, body: redact(await response.text().catch(() => ''), apiKey) } }
  }
  try {
    return { ok: true, data: await response.json() as T }
  } catch {
    return { ok: false, error: { status: response.status, body: 'Invalid JSON response' } }
  }
}
