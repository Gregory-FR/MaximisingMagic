# Maximising Magic

A Magic: The Gathering life tracker for 2–4 players that remembers who wins the most.

1. Everyone has an account and adds their decks. The commander's art is their icon.
2. One player picks a deck and taps **Host game**. Their device becomes the hub and shows a QR code.
3. Everyone else picks a deck, taps **Scan to join** and scans it.
4. The hub lies on the table and tracks life: tap for 1, hold for 10.
   Tap your icon to add commander damage (which also comes off your life) and poison. The hub keeps the game on the device, so it works without a signal. The result is sent when the game ends, or once you're back online.
5. The host records the winner. The winner (or host) can add the turn it ended on, or skip it. **Standings** then updates for everyone.

## Run it locally

Needs Node 22.18 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173. Browsers only allow the camera on `https://` or
`localhost`, so on other devices on your network type the game code instead.

Data is kept in `data/postgres` by a built-in Postgres, so there is nothing else to
install. To back it up, stop the server and copy that folder. An older
`data/magic.db` is no longer used and is left alone.

`npm test` type-checks and tests the server. `npm run build && npm start` runs the production version on port 3000.

## Put it online

The `Dockerfile` runs on any host that supports containers and WebSockets, and
gives you the `https://` address the camera and home-screen install need.
Run a single instance: live updates are held in that server's memory.

Data must live somewhere permanent. Either:

- set `DATABASE_URL` to a hosted Postgres database (`postgres://…`), the choice for going public, or
- mount a disk at `/app/data` to use the built-in database, for testing.

## iPhone

Open the website in Safari, then Share → **Add to Home Screen**. Join games with
**Scan to join** inside the app. The iPhone's own camera opens Safari instead,
which has a separate login.

## Android

The app is built with [Capacitor](https://capacitorjs.com) from the same code,
with its screens bundled in. It needs your website's address at build time.

**On GitHub:** add a repository variable `APP_URL` (Settings → Secrets and
variables → Actions → Variables), run the **Android app** workflow, download the
APK and open it on the phone. Each run signs with a new debug key, so uninstall
the old version before installing a newer one.

**On your computer**, with Android Studio:

```bash
VITE_SERVER_URL=https://your-site.example npm run android:sync
npx cap open android
```

## Layout

| Folder | What it is |
| --- | --- |
| `server/` | API, live updates and database |
| `shared/` | Types used by both sides |
| `web/` | The app's screens |
| `android/` | Android wrapper |

---

Maximising Magic is unofficial Fan Content permitted under the Fan Content
Policy. Not approved/endorsed by Wizards. Portions of the materials used are
property of Wizards of the Coast. ©Wizards of the Coast LLC. Card data and
images come from [Scryfall](https://scryfall.com).
