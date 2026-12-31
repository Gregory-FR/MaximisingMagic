import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { User } from '../shared/types.ts'
import { db } from './db.ts'
import { HttpError } from './errors.ts'
import { claimLogIn, claimSignUp } from './limits.ts'

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>
const SESSION_MS = 180 * 24 * 60 * 60 * 1000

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
  await db.execute({
    sql: 'INSERT INTO sessions (token_hash, user_id, created_at) VALUES (?, ?, ?)',
    args: [hashToken(token), user.id, Date.now()],
  })
  return { token, user }
}

function credentials(body: unknown) {
  const { username, password } = (body ?? {}) as Record<string, unknown>
  if (typeof username !== 'string' || typeof password !== 'string') {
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
  const { rowsAffected } = await db.execute({
    sql: 'INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
    args: [user.id, username, await hashPassword(password), Date.now()],
  })
  if (!rowsAffected) throw new HttpError(409, 'That username is taken.')
  return openSession(user)
}

export async function logIn(body: unknown, address: string) {
  const { username, password } = credentials(body)
  const undo = claimLogIn(address, username)
  const { rows: [row] } = await db.execute({
    sql: 'SELECT id, username, password_hash FROM users WHERE username = ?', args: [username],
  })
  if (!row || !(await checkPassword(password, String(row.password_hash)))) {
    throw new HttpError(401, 'Wrong username or password.')
  }
  undo()
  return openSession({ id: String(row.id), username: String(row.username) })
}

export async function userForToken(token: unknown): Promise<User | null> {
  if (typeof token !== 'string' || !token) return null
  const { rows: [row] } = await db.execute({
    sql: `SELECT u.id, u.username FROM sessions s JOIN users u ON u.id = s.user_id
          WHERE s.token_hash = ? AND s.created_at > ?`,
    args: [hashToken(token), Date.now() - SESSION_MS],
  })
  return row ? { id: String(row.id), username: String(row.username) } : null
}

export async function logOut(token: string) {
  await db.execute({ sql: 'DELETE FROM sessions WHERE token_hash = ?', args: [hashToken(token)] })
}
