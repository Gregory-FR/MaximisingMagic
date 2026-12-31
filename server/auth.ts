import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { User } from '../shared/types.ts'
import { db } from './db.ts'
import { HttpError } from './errors.ts'
import { claimLogIn, claimSignUp } from './limits.ts'

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>
const SESSION_MS = 180 * 24 * 60 * 60 * 1000

/** Matches names whatever their capitals or accent encoding. */
export const usernameKey = (username: string) => username.normalize('NFKC').toLowerCase()

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

async function hashPassword(password: string) {
  const salt = randomBytes(16)
  return `${salt.toString('hex')}:${(await derive(password, salt, 64)).toString('hex')}`
}

async function checkPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(':').map((part) => Buffer.from(part, 'hex'))
  return timingSafeEqual(await derive(password, salt, 64), hash)
}

async function openSession(user: User) {
  const token = randomBytes(32).toString('base64url')
  await db.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)',
    [hashToken(token), user.id, new Date(Date.now() + SESSION_MS)])
  return { token, user }
}

function credentials(body: unknown) {
  const { username, password } = (body ?? {}) as Record<string, unknown>
  if (typeof username !== 'string' || typeof password !== 'string' || username.includes('\0')) {
    throw new HttpError(400, 'Enter a username and password.')
  }
  // Bounded so nobody can make the server hash megabytes.
  if (password.length > 200) throw new HttpError(400, 'That password is too long.')
  return { username: username.trim(), password }
}

export async function signUp(body: unknown, address: string) {
  const { username, password } = credentials(body)
  if (!/^[\p{L}\p{N}_-]{2,20}$/u.test(username)) {
    throw new HttpError(400, 'Usernames are 2–20 letters, numbers, dashes or underscores.')
  }
  if (password.length < 8) throw new HttpError(400, 'Use at least 8 characters for your password.')
  claimSignUp(address)
  const user = { id: randomUUID(), username }
  const [added] = await db.query(
    `INSERT INTO users (id, username, username_key, password_hash) VALUES ($1, $2, $3, $4)
     ON CONFLICT (username_key) DO NOTHING RETURNING id`,
    [user.id, username, usernameKey(username), await hashPassword(password)])
  if (!added) throw new HttpError(409, 'That username is taken.')
  return openSession(user)
}

export async function logIn(body: unknown, address: string) {
  const { username, password } = credentials(body)
  const undo = claimLogIn(address, usernameKey(username))
  const [row] = await db.query('SELECT id, username, password_hash FROM users WHERE username_key = $1', [usernameKey(username)])
  if (!row || !(await checkPassword(password, String(row.password_hash)))) {
    throw new HttpError(401, 'Wrong username or password.')
  }
  undo()
  return openSession({ id: String(row.id), username: String(row.username) })
}

export async function userForToken(token: unknown): Promise<User | null> {
  if (typeof token !== 'string' || !token) return null
  const [row] = await db.query(
    `SELECT u.id, u.username FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`, [hashToken(token)])
  return row ? { id: String(row.id), username: String(row.username) } : null
}

export async function logOut(token: string) {
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)])
}
