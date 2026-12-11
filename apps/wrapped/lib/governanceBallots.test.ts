import { governanceBallotRows } from '@wrapped/lib/governanceBallots'
import type { TWrappedGovernance } from '@yearn/wrapped-contract'
import { describe, expect, it } from 'vitest'

const first: NonNullable<TWrappedGovernance['ballots']>[number] = {
  deployment: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  proposal: '7',
  wallet: '0x1111111111111111111111111111111111111111',
  timestamp: 100,
  yesPct: 100,
  status: 'PASSED',
  tx: '0x' + 'a'.repeat(64)
}
const second = {
  ...first,
  wallet: '0x2222222222222222222222222222222222222222',
  timestamp: 200,
  tx: '0x' + 'b'.repeat(64)
}

describe('governance ballot rows', () => {
  it('combines matching proposals and preserves unanimous votes', () => {
    const rows = governanceBallotRows([first, second], true)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ ballot: second, voters: [second.wallet, first.wallet], split: false })
  })

  it('marks different wallet votes as split and compares each wallet’s latest vote', () => {
    expect(governanceBallotRows([first, { ...second, yesPct: 0 }], true)[0]).toMatchObject({
      voters: [second.wallet, first.wallet],
      split: true
    })
    const changed = { ...first, timestamp: 300, yesPct: 0 }
    expect(governanceBallotRows([first, { ...second, yesPct: 0 }, changed], true)[0]).toMatchObject({
      ballot: changed,
      voters: [first.wallet, second.wallet],
      split: false
    })
    expect(governanceBallotRows([first, changed], true)[0]).toMatchObject({ voters: [first.wallet], split: false })
  })

  it('keeps proposal IDs from different deployments and single-wallet ballots separate', () => {
    const other = { ...second, deployment: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' }
    expect(governanceBallotRows([first, other], true)).toHaveLength(2)
    expect(governanceBallotRows([first, second], false).map(({ ballot }) => ballot)).toEqual([first, second])
  })
})
