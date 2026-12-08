import type { TWrappedGovernance } from '@yearn/wrapped-contract'

type TBallot = NonNullable<TWrappedGovernance['ballots']>[number]

export function governanceBallotRows(ballots: TBallot[], isBundle: boolean) {
  if (!isBundle) {
    return ballots.map((ballot) => ({
      key: [ballot.tx, ballot.wallet, ballot.deployment, ballot.proposal].join(':'),
      ballot,
      voters: [ballot.wallet],
      split: false
    }))
  }

  const proposals = new Map<string, { latest: TBallot; voters: Map<string, TBallot>; status?: string }>()
  ballots
    .toSorted((a, b) => b.timestamp - a.timestamp)
    .forEach((ballot) => {
      const key = JSON.stringify([ballot.deployment.toLowerCase(), ballot.proposal])
      const proposal = proposals.get(key) ?? { latest: ballot, voters: new Map<string, TBallot>() }
      const wallet = ballot.wallet.toLowerCase()
      // Keep the most recent ballot per wallet when comparing how different wallets voted.
      if (!proposal.voters.has(wallet)) proposal.voters.set(wallet, ballot)
      proposal.status ??= ballot.status
      proposals.set(key, proposal)
    })

  return Array.from(proposals, ([key, { latest, voters, status }]) => ({
    key,
    ballot: { ...latest, status },
    voters: Array.from(voters.values(), ({ wallet }) => wallet),
    split: new Set(Array.from(voters.values(), ({ yesPct }) => yesPct)).size > 1
  }))
}
