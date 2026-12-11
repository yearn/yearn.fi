import { json } from '@/server/http'
import { timestampToDateString } from '@/server/lib/holdings/services/holdings'
import { getLatestSettledHoldingsDayTimestamp } from '@/server/lib/holdings/services/settledHoldingsContext'

export function GET(): Response {
  const date = timestampToDateString(getLatestSettledHoldingsDayTimestamp())
  return json({ date }, { headers: { 'Cache-Control': 'no-store' } })
}
