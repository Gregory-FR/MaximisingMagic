import { CODE_ALPHABET, CODE_LENGTH } from '../../shared/types.ts'
import { SERVER_URL } from './api.ts'

const link = new RegExp(`/join/([${CODE_ALPHABET}]{${CODE_LENGTH}})/?$`, 'i')

/** The game code in a scanned QR code or link, or null if it is something else. */
export const codeFrom = (text: string) => link.exec(text.trim())?.[1].toUpperCase() ?? null

export const joinLink = (code: string) => `${SERVER_URL}/join/${code}`
