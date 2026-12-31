import { HttpError } from './errors.ts'

const WINDOW_MS = 10 * 60_000

/** An event venue puts hundreds of players behind one address, so that limit has to be generous. */
export const LIMITS = { guessesFromOnePlace: 10, guessesPerAccount: 100, perAddress: 2000 }

let counts = new Map<string, number>()
setInterval(() => { counts = new Map() }, WINDOW_MS).unref()

/** Counts an attempt before it runs, so parallel guesses cannot slip through. Returns an undo. */
function claim(limits: [key: string, max: number][]) {
  if (limits.some(([key, max]) => (counts.get(key) ?? 0) >= max)) {
    throw new HttpError(429, 'Too many attempts. Wait 10 minutes and try again.')
  }
  const claimed = counts
  for (const [key] of limits) claimed.set(key, (claimed.get(key) ?? 0) + 1)
  return () => { for (const [key] of limits) claimed.set(key, claimed.get(key)! - 1) }
}

export const claimSignUp = (address: string) => claim([[`signup ${address}`, LIMITS.perAddress]])

export function claimLogIn(address: string, username: string) {
  const account = username.toLowerCase().slice(0, 40)
  return claim([
    [`login ${address}`, LIMITS.perAddress],
    [`account ${account}`, LIMITS.guessesPerAccount],
    [`account ${account} ${address}`, LIMITS.guessesFromOnePlace],
  ])
}
