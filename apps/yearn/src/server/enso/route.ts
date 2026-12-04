import { toBasisPoints, ZAP_SLIPPAGE_HARD_CAP } from '@shared/utils/slippage'
import { applyPublicApiBudget } from '@/server/lib/publicApiBudget'
import { GET_CORS_HEADERS as CORS_HEADERS, json, noContent, queryString, WALLET_SCOPED_CACHE_CONTROL } from '../http'

const ENSO_API_BASE = 'https://api.enso.build'
const GET_CORS_HEADERS = { ...CORS_HEADERS, 'Cache-Control': WALLET_SCOPED_CACHE_CONTROL }
const MAX_SLIPPAGE_BPS = toBasisPoints(ZAP_SLIPPAGE_HARD_CAP)

function isValidSlippage(slippage: string): boolean {
  return /^\d+$/.test(slippage) && Number(slippage) <= MAX_SLIPPAGE_BPS
}

export function OPTIONS(): Response {
  return noContent(GET_CORS_HEADERS)
}

export async function GET(request: Request): Promise<Response> {
  const fromAddress = queryString(request, 'fromAddress')
  const chainId = queryString(request, 'chainId')
  const tokenIn = queryString(request, 'tokenIn')
  const tokenOut = queryString(request, 'tokenOut')
  const amountIn = queryString(request, 'amountIn')
  const slippage = queryString(request, 'slippage')
  const routingStrategy = queryString(request, 'routingStrategy')
  const destinationChainId = queryString(request, 'destinationChainId')
  const receiver = queryString(request, 'receiver')

  if (!fromAddress) {
    return json({ error: 'Missing or invalid fromAddress' }, { status: 400, headers: GET_CORS_HEADERS })
  }
  if (!chainId) {
    return json({ error: 'Missing or invalid chainId' }, { status: 400, headers: GET_CORS_HEADERS })
  }
  if (!tokenIn) {
    return json({ error: 'Missing or invalid tokenIn' }, { status: 400, headers: GET_CORS_HEADERS })
  }
  if (!tokenOut) {
    return json({ error: 'Missing or invalid tokenOut' }, { status: 400, headers: GET_CORS_HEADERS })
  }
  if (!amountIn) {
    return json({ error: 'Missing or invalid amountIn' }, { status: 400, headers: GET_CORS_HEADERS })
  }
  if (destinationChainId !== undefined && destinationChainId !== chainId) {
    return json(
      {
        error: 'CrossChainRouteUnavailable',
        message: 'Cross-chain routes are unavailable. Select a token on this network.'
      },
      { status: 400, headers: GET_CORS_HEADERS }
    )
  }

  if (slippage !== undefined && !isValidSlippage(slippage)) {
    return json({ error: 'Missing or invalid slippage' }, { status: 400, headers: GET_CORS_HEADERS })
  }

  if (receiver && receiver.toLowerCase() !== fromAddress.toLowerCase()) {
    return json({ error: 'receiver must equal fromAddress' }, { status: 400, headers: GET_CORS_HEADERS })
  }
  if (routingStrategy && routingStrategy !== 'router') {
    return json({ error: 'Unsupported routingStrategy' }, { status: 400, headers: GET_CORS_HEADERS })
  }

  const apiKey = process.env.ENSO_API_KEY
  if (!apiKey) {
    console.error('ENSO_API_KEY not configured')
    return json({ error: 'Enso API not configured' }, { status: 500, headers: GET_CORS_HEADERS })
  }
  const limited = await applyPublicApiBudget(request, 'enso-route', GET_CORS_HEADERS)
  if (limited) return limited

  try {
    const params = new URLSearchParams({
      fromAddress,
      chainId,
      tokenIn,
      tokenOut,
      amountIn,
      slippage: slippage || '100'
    })

    if (receiver) {
      params.set('receiver', receiver)
    }
    params.set('routingStrategy', 'router')

    const url = `${ENSO_API_BASE}/api/v1/shortcuts/route?${params}`

    const response = await fetch(url, {
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      }
    })

    const data = await response.json()

    if (!response.ok) {
      return json(data, { status: response.status, headers: GET_CORS_HEADERS })
    }

    return json(data, { headers: GET_CORS_HEADERS })
  } catch (error) {
    console.error('Error proxying Enso route request:', error)
    return json({ error: 'Internal server error' }, { status: 500, headers: GET_CORS_HEADERS })
  }
}

export default GET
