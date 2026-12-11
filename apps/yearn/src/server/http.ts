export type TQueryValue = string | string[] | undefined

export const GET_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
} as const

export const WALLET_SCOPED_CACHE_CONTROL = 'private, no-store, max-age=0, must-revalidate'

export const POST_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
} as const

export const ADMIN_POST_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, x-admin-secret'
} as const

function mergeHeaders(...headerRecords: Array<HeadersInit | undefined>): Headers {
  const headers = new Headers()
  headerRecords.forEach((headerRecord) => {
    if (!headerRecord) {
      return
    }

    new Headers(headerRecord).forEach((value, key) => {
      headers.set(key, value)
    })
  })
  return headers
}

export function json(data: unknown, init?: ResponseInit): Response {
  return Response.json(data, {
    ...init,
    headers: mergeHeaders(init?.headers)
  })
}

export function noContent(headers: HeadersInit = GET_CORS_HEADERS): Response {
  return new Response(null, {
    status: 204,
    headers
  })
}

export function queryValue(request: Request, key: string): TQueryValue {
  const values = new URL(request.url).searchParams.getAll(key)
  if (values.length === 0) {
    return undefined
  }

  return values.length === 1 ? values[0] : values
}

export function queryString(request: Request, key: string): string | undefined {
  const value = queryValue(request, key)
  return typeof value === 'string' ? value : undefined
}

export async function readBoundedBodyText(body: ReadableStream<Uint8Array>, maxBytes: number): Promise<string | null> {
  const read = { bytes: 0 }
  const limited = body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        read.bytes += chunk.byteLength
        if (read.bytes > maxBytes) {
          controller.error(new Error('Request body too large'))
          return
        }
        controller.enqueue(chunk)
      }
    })
  )
  return new Response(limited).text().catch((error: unknown) => {
    if (read.bytes > maxBytes) {
      return null
    }
    throw error
  })
}

export async function readJsonBody<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T
  } catch (_error) {
    throw new Error('Invalid JSON body')
  }
}

export function getRequestIp(request: Request): string | undefined {
  const onWorkers = globalThis.navigator?.userAgent === 'Cloudflare-Workers'
  const header = process.env.VERCEL ? 'x-vercel-forwarded-for' : onWorkers ? 'cf-connecting-ip' : undefined
  return (header && request.headers.get(header)?.split(',')[0]?.trim()) || undefined
}
