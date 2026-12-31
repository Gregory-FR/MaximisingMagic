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
    PRIMARY KEY (game_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS game_players_user ON game_players(user_id);
`)

async function hasColumn(table: string, column: string) {
  const { rows } = await db.execute(`PRAGMA table_info(${table})`)
  return rows.some((row) => row.name === column)
}
if (!await hasColumn('games', 'final_turn')) await db.execute('ALTER TABLE games ADD COLUMN final_turn INTEGER')
for (const column of ['life', 'poison', 'commander_damage']) {
  if (await hasColumn('game_players', column)) await db.execute(`ALTER TABLE game_players DROP COLUMN ${column}`)
}
