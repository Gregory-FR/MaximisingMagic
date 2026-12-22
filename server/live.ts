import type { Server } from 'node:http'
import { WebSocketServer, type WebSocket } from 'ws'
import { userForToken } from './auth.ts'
import { getGame, getGameFor } from './games.ts'

const watchers = new Map<string, Set<WebSocket>>()
const alive = new WeakSet<WebSocket>()

/** Sends the game's latest state to every device watching it. */
export async function broadcast(gameId: string) {
  const sockets = watchers.get(gameId)
  if (!sockets?.size) return
  const message = JSON.stringify(await getGame(gameId))
  for (const socket of sockets) socket.send(message)
}

export function attachLive(server: Server) {
  const wss = new WebSocketServer({ server, path: '/live', maxPayload: 2048 })

  // Clients open with { token, gameId } — in the message, not the URL, so
  // tokens stay out of access logs — and from then on only listen.
  wss.on('connection', (socket) => {
    alive.add(socket)
    socket.on('pong', () => alive.add(socket))
    socket.on('error', () => socket.terminate())
    const timeout = setTimeout(() => socket.close(4001), 10_000)
    socket.on('close', () => clearTimeout(timeout))
    socket.once('message', async (data) => {
      clearTimeout(timeout)
      try {
        const { token, gameId } = JSON.parse(String(data))
        const user = await userForToken(token)
        if (!user) return socket.close(4001)
        await getGameFor(user.id, String(gameId))
        const sockets = watchers.get(gameId) ?? new Set()
        watchers.set(gameId, sockets.add(socket))
        const forget = () => {
          sockets.delete(socket)
          if (!sockets.size && watchers.get(gameId) === sockets) watchers.delete(gameId)
        }
        socket.on('close', forget)
        if (socket.readyState !== socket.OPEN) return forget()
        // Read after subscribing, so no change can slip between the two.
        socket.send(JSON.stringify(await getGame(gameId)))
      } catch {
        socket.close(4000)
      }
    })
  })

  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (!alive.has(socket)) { socket.terminate(); continue }
      alive.delete(socket)
      socket.ping()
    }
  }, 30_000)
  heartbeat.unref()
  return wss
}
