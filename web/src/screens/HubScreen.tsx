import { useState } from 'react'
import type { Game, Seat, User } from '../../../shared/types.ts'
import { saveHub, type HubGame } from '../hub.ts'
import { useKeepAwake } from '../hooks.ts'
import { enqueue } from '../outbox.ts'
import { Result } from './Result.tsx'
import { Table } from './Table.tsx'

export function HubScreen({ initial, me, onOver, onHome, onStats }: {
  initial: HubGame; me: User; onOver: () => void; onHome: () => void; onStats: () => void
}) {
  const [table, setTable] = useState(initial.table)
  const [finished, setFinished] = useState<{ game: Game; at: number } | null>(null)
  const { game } = initial
  useKeepAwake()

  if (finished) {
    return <Result game={finished.game} me={me} onHome={onHome} onStats={onStats}
      onTurn={async (finalTurn) => {
        enqueue({ gameId: game.id, result: { winnerId: finished.game.winnerId, finalTurn, finishedAt: finished.at } })
        setFinished({ ...finished, game: { ...finished.game, finalTurn } })
      }} />
  }
  return (
    <Table
      game={game} table={table} onHome={onHome}
      onChange={(update: (table: Seat[]) => Seat[]) => setTable((before) => {
        const next = update(before)
        saveHub(me.id, { game, table: next })
        return next
      })}
      onFinish={(winnerId) => {
        const at = Date.now()
        enqueue({ gameId: game.id, result: { winnerId, finalTurn: null, finishedAt: at } })
        onOver()
        setFinished({ game: { ...game, status: 'finished', winnerId }, at })
      }}
      onAbandon={() => {
        enqueue({ gameId: game.id, result: null })
        onOver()
        onHome()
      }}
    />
  )
}
