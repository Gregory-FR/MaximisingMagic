# Architecture

Status: **built**, apart from the items under "Known problems".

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
3. **Results wait on the hub until the server confirms them.** Every
   retry carries the same game ID, and the server never records an ID twice or
   changes its winner. Only a final turn can be added later.
4. **The server stores each game once**: one `games` row and one `game_players` row
   per player, written in one transaction. There are no per-player copies.
5. **History is a query**: games where I am a player, newest first. A phone asks when
   the app opens or returns to the screen, and keeps the last answer for offline use.

### Result

| Field | Notes |
| --- | --- |
| `id` | Created by the server when the game is hosted |
| `finishedAt` | Hub clock, sanity-checked by the server |
| `players[]` | Already on the server from joining, so the hub does not resend them |
| `winnerId` | Null for a draw |
| `finalTurn` | Optional, may arrive later |

Life, poison and commander damage are not kept after the game.

### Locking

Finished games are new rows that do not touch each other, so tables do not compete.
Never add a shared counter such as `users.wins`: calculate wins from results.

## Sign-in limits

Per 10 minutes: 10 wrong guesses at an account from one address, 100 from anywhere,
and 2,000 sign-ins or sign-ups per address. Keep the address limit high, as a venue's
Wi-Fi is usually one address. The server must sit behind exactly one proxy, or the
address it sees can be faked.

## Database

Postgres everywhere, with the same schema and queries:

- **On your own PC and in tests:** PGlite, a Postgres that runs inside the server and
  saves to `data/postgres`. One process only: two would lose data, so `server/db.ts`
  locks the folder and refuses the second.
- **Public:** a hosted Postgres, chosen by setting `DATABASE_URL`.

| Table | One row per | Notes |
| --- | --- | --- |
| `users` | account | `username_key` keeps names unique whatever their capitals |
| `sessions` | signed-in device | Token hash only. Expired rows are removed daily |
| `decks` | deck | Archived, never deleted, so past games keep their commander |
| `games` | game | Status, winner, final turn, start and finish times |
| `game_players` | player in a game | Deck and seat |

The database itself refuses a winner who did not play, a deck owned by someone else,
two players in one seat, a finished game with no finish time, and two open games for
one host.

Joining, leaving, starting and finishing lock that one `games` row, so changes to a
table take turns and tables never wait for each other.

To change the schema, add the next numbered file to `server/migrations/`. Never edit
one that is on `main`. Each runs once, in order, when the server starts.

## Measured

Local test, 4 cores, 200 tables of 4. No network delay, so these show that nothing
fails or blocks, not what players will see in production.

| Scenario | Failures | Postgres 16: median, slowest | Built-in: median, slowest |
| --- | --- | --- | --- |
| 200 hubs send results at once | 0 of 200 | 263 ms, 326 ms | 483 ms, 771 ms |
| The same 200 sent again | 0 of 200 | 142 ms, 167 ms | 290 ms, 547 ms |
| 800 players open history at once | 0 of 800 | 314 ms, 456 ms | 856 ms, 1,631 ms |

Afterwards every player had exactly one correct game. With 100,000 games stored, one
player's history took 1.7 ms and standings 2.2 ms.

## Known problems to fix

- **Lobby updates and sign-in limits are held in one server's memory**, which
  prevents a second server.
- Hosting, joining and starting a game need a connection.
- If the hub's storage is lost mid-game, its life totals are lost too.

## Constraints

- iOS has no Background Sync, so an iPhone hub sends waiting results only while the
  app is open. Say so on screen until they are sent.
- Scryfall forbids paywalling its data, and its guidelines limit request rates.
- Wizards' Fan Content Policy requires free access to fan content.

## Open questions

- How do players join: scan the hub, or does the hub scan each player's deck code?
- Can a player dispute or remove a result the hub reported?
- What would be paid for, given the constraints above?
