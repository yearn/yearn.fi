import { readWrappedRequestJson } from '@yearn/wrapped-contract/request-body'
import { expect, it, vi } from 'vitest'

it('cancels a stream at the byte cap without buffering the rest of the request', async () => {
  const state = { chunks: 0, cancelled: false }
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        state.chunks += 1
        controller.enqueue(new Uint8Array(1024))
        if (state.chunks >= 40) controller.close()
      },
      cancel() {
        state.cancelled = true
      }
    },
    { highWaterMark: 0 }
  )
  const init = { method: 'POST', body, duplex: 'half' as const }
  const request = new Request('https://wrapped.test', init)
  await expect(readWrappedRequestJson(request)).resolves.toEqual({ tooLarge: true })
  await vi.waitFor(() => expect(state.cancelled).toBe(true))
  expect(state.chunks).toBeLessThan(40)
})

it('accepts the declared limit, including valid JSON with whitespace padding', async () => {
  const body = '{"ok":true}'.padEnd(4096)
  const request = new Request('https://wrapped.test', {
    method: 'POST',
    headers: { 'Content-Length': String(body.length) },
    body
  })
  await expect(readWrappedRequestJson(request)).resolves.toEqual({ tooLarge: false, value: { ok: true } })
})
