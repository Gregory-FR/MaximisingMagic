import { buildServer } from './app.ts'
import { db } from './db.ts'

const port = Number(process.env.PORT) || 3000
const server = buildServer().listen(port, () => console.log(`Maximising Magic on http://localhost:${port}`))

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    setTimeout(() => process.exit(1), 5000).unref()
    server.close()
    server.closeAllConnections()
    await db.close()
    process.exit()
  })
}
