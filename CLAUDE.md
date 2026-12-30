# Development rules

These apply to all work in this repository.

## Branches

- Set up new projects on the `main` branch.
- Give each new feature request its own branch, created from the latest `main`.
- Never commit feature work directly to `main`.
- Merge a branch into `main` only when the owner explicitly asks. Finished work or passing tests are not permission to merge.

## Comments

- Keep code comments to an absolute minimum. Add one only when the code would be misread without it.

## Project context

- Magic: The Gathering life tracker for 2–4 players. One phone is the hub on the table.
- Web only for now. Leave `android/` alone.
- Read `docs/architecture.md` before changing joining, game storage, history or the database.
- `server/` API and database, `shared/` types, `web/` screens. Run `npm test` and `npm run build` before pushing.
