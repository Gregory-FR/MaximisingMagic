import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'

export type Row = Record<string, unknown>
export type Query = (text: string, params?: unknown[]) => Promise<Row[]>
interface Database {
  query: Query
  transaction<T>(run: (query: Query) => Promise<T>): Promise<T>
  close(): Promise<void>
}

const url = process.env.DATABASE_URL || 'file:data/postgres'

async function openHosted(): Promise<Database> {
  const { default: pg } = await import('pg')
  const pool = new pg.Pool({
    connectionString: url, max: 10, connectionTimeoutMillis: 15_000, statement_timeout: 10_000,
  })
  // Without a listener, a dropped idle connection would crash the server.
  pool.on('error', (error) => console.error('Database connection lost:', error.message))
  return {
    query: async (text, params) => (await pool.query(text, params)).rows,
    async transaction(run) {
      const client = await pool.connect()
      let broken: Error | undefined
      try {
        await client.query('BEGIN')
        const result = await run(async (text, params) => (await client.query(text, params)).rows)
        await client.query('COMMIT')
        return result
      } catch (error) {
        await client.query('ROLLBACK').catch((e: Error) => { broken = e })
        throw error
      } finally {
        client.release(broken)
      }
    },
    close: () => pool.end(),
  }
}

/** PGlite loses data if two processes open one folder. The system drops this lock even after a crash. */
async function lock(folder: string) {
  const { DatabaseSync } = await import('node:sqlite')
  const file = new DatabaseSync(`${folder}.lock`)
  try {
    file.exec('PRAGMA busy_timeout = 3000; BEGIN EXCLUSIVE')
  } catch {
    file.close()
    throw new Error(`The database in ${folder} is already open. Is the server running in another window?`)
  }
  return () => file.close()
}

async function openLocal(): Promise<Database> {
  const folder = url.startsWith('file:') ? url.slice('file:'.length) : null
  if (folder) mkdirSync(dirname(folder), { recursive: true })
  const unlock = folder ? await lock(folder) : () => {}
  const { PGlite } = await import('@electric-sql/pglite')
  const local = await PGlite.create(folder ?? 'memory://')
  return {
    query: async (text, params) => (await local.query<Row>(text, params)).rows,
    transaction: (run) => local.transaction((tx) => run(async (text, params) => (await tx.query<Row>(text, params)).rows)),
    close: async () => { await local.close(); unlock() },
  }
}

if (!/^(postgres(ql)?|file|memory):/.test(url)) {
  throw new Error('DATABASE_URL must start with postgres:// or file:')
}
export const db = /^postgres/.test(url) ? await openHosted() : await openLocal()

const MIGRATIONS = new URL('./migrations/', import.meta.url)

await db.transaction(async (query) => {
  await query('SELECT pg_advisory_xact_lock(727401)')
  await query('CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())')
  const applied = new Set((await query('SELECT name FROM migrations')).map((row) => row.name))
  for (const name of readdirSync(MIGRATIONS).filter((file) => file.endsWith('.sql')).sort()) {
    if (applied.has(name)) continue
    const statements = readFileSync(new URL(name, MIGRATIONS), 'utf8').split(/;\s*$/m).filter((s) => s.trim())
    for (const statement of statements) await query(statement)
    await query('INSERT INTO migrations (name) VALUES ($1)', [name])
  }
})

const removeExpiredSessions = () => db.query('DELETE FROM sessions WHERE expires_at < now()')
  .catch((error: Error) => console.error('Could not remove old sessions:', error.message))
await removeExpiredSessions()
setInterval(removeExpiredSessions, 24 * 60 * 60 * 1000).unref()
