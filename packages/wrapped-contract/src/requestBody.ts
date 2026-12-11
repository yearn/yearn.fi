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

const MAX_WRAPPED_POST_BYTES = 4 * 1024

export function wrappedContentLengthExceedsLimit(request: Request): boolean {
  return Number(request.headers.get('Content-Length')) > MAX_WRAPPED_POST_BYTES
}

export async function readWrappedRequestJson(
  request: Request
): Promise<{ tooLarge: true } | { tooLarge: false; value: unknown }> {
  if (wrappedContentLengthExceedsLimit(request)) return { tooLarge: true }
  const text = request.body
    ? await readBoundedBodyText(request.body, MAX_WRAPPED_POST_BYTES).catch(() => undefined)
    : undefined
  if (text === null) return { tooLarge: true }
  const value: unknown = await new Response(text).json().catch(() => undefined)
  return { tooLarge: false, value }
}
