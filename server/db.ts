import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { createClient } from '@libsql/client'

// A local SQLite file by default; point DATABASE_URL at a hosted libSQL
// database (e.g. Turso) when the host has no permanent disk.
const url = process.env.DATABASE_URL || 'file:data/magic.db'
if (url.startsWith('file:')) mkdirSync(dirname(url.slice('file:'.length)), { recursive: true })

export const db = createClient({ url, authToken: process.env.DATABASE_AUTH_TOKEN || undefined })

await db.executeMultiple(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS decks (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    commander_name TEXT NOT NULL,
    commander_image TEXT,
    commander_artist TEXT,
    archived INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS decks_user ON decks(user_id);
  CREATE TABLE IF NOT EXISTS games (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    host_id TEXT NOT NULL REFERENCES users(id),
    status TEXT NOT NULL,
    starting_life INTEGER NOT NULL,
    winner_id TEXT REFERENCES users(id),
    final_turn INTEGER,
    created_at INTEGER NOT NULL,
    started_at INTEGER,
    finished_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS games_host ON games(host_id);
  CREATE TABLE IF NOT EXISTS game_players (
    game_id TEXT NOT NULL REFERENCES games(id),
    user_id TEXT NOT NULL REFERENCES users(id),
    deck_id TEXT NOT NULL REFERENCES decks(id),
    seat INTEGER NOT NULL,
    life INTEGER NOT NULL,
    poison INTEGER NOT NULL DEFAULT 0,
    commander_damage TEXT NOT NULL DEFAULT '{}',
    PRIMARY KEY (game_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS game_players_user ON game_players(user_id);
`)

/** Adds a column to databases created before it existed. */
async function addColumn(table: string, column: string, type: string) {
  const { rows } = await db.execute(`PRAGMA table_info(${table})`)
  if (!rows.some((row) => row.name === column)) await db.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
}
await addColumn('game_players', 'poison', 'INTEGER NOT NULL DEFAULT 0')
await addColumn('game_players', 'commander_damage', `TEXT NOT NULL DEFAULT '{}'`)
await addColumn('games', 'final_turn', 'INTEGER')
