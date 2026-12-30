# Architecture

Status: **proposed**, not built. "Today" describes the code on `main`.

## Goal

One phone, the hub, sits on the table and everyone taps it. When the game ends,
every player's history shows the date, opponents' handles, the decks played, the
winner and the final turn if it was entered. It must hold up at 200 tables (800
players) finishing at about the same time on bad venue Wi-Fi.

## Design

1. **The hub owns the live game.** State is saved on the hub's own storage. Taps
   never wait for the network, and a reload or lost signal does not lose the game.
2. **The hub sends one result when the game ends.** Only the hub reports, so 200
   tables means 200 requests, not 800, and players cannot send conflicting results.
3. **Results wait on the hub until the server confirms them.** The hub creates the
   game's ID at the start and reuses it on every retry. The server ignores an ID it
   already has, so retrying never records a game twice.
4. **The server stores each game once**: one `games` row and one `game_players` row
   per player, written in one transaction. There are no per-player copies.
5. **History is a query**: games where I am a player, newest first. A phone asks when
   the app opens or returns to the screen, and keeps the last answer for offline use.

### Result

| Field | Notes |
| --- | --- |
| `id` | Created by the hub |
| `finishedAt` | Hub clock, sanity-checked by the server |
| `players[]` | User ID, deck ID, and deck and commander names as played |
| `winnerId` | Null for a draw |
| `finalTurn` | Optional, may arrive later |

Life, poison and commander damage are not kept after the game.

### Locking

Finished games are new rows that do not touch each other, so tables do not compete.
Never add a shared counter such as `users.wins`: calculate wins from results.

## Database

- **Testing:** the current SQLite file. One server process only.
- **Launch:** hosted Postgres. It allows many writers and more than one server.

## Measured today

Local test, 4 cores, SQLite file, 200 tables, 800 live connections. No network
delay, so compare the figures with each other rather than with production.

| Scenario | Failures | Median | Slowest |
| --- | --- | --- | --- |
| Each table changes life once a second | 0 of 1,600 | 4 ms | 47 ms |
| All 200 tables finish at once | 0 of 200 | 292 ms | 575 ms |
| All 800 players open standings at once | 0 of 800 | 486 ms | 1,195 ms |
| Proposed: 200 results written at once (database only) | 0 of 200 | 141 ms | 225 ms |

## Known problems to fix

- **Sign-in is limited to 30 attempts per address per 10 minutes.** A venue's Wi-Fi
  is usually one address, so a tournament would be locked out.
- **A second process using the SQLite file can crash the server** with
  `database is locked`.
- **Live updates are held in one server's memory**, which prevents a second server.
- Starting and finishing a game need a connection.

## Constraints

- iOS has no Background Sync, so an iPhone hub sends waiting results only while the
  app is open. Say so on screen until they are sent.
- Scryfall forbids paywalling its data, and its guidelines limit request rates.
- Wizards' Fan Content Policy requires free access to fan content.

## Open questions

- Do other phones need live life totals during a game?
- How do players join: scan the hub, or does the hub scan each player's deck code?
- Can a player dispute or remove a result the hub reported?
- What would be paid for, given the constraints above?
