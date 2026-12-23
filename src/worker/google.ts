import { LIMITS } from '../shared/contract'
import { base64UrlDecode } from './crypto'
import { HttpError } from './errors'

const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com'])
const CLOCK_SKEW_SECONDS = 60
const DEFAULT_TTL_SECONDS = 3600

type Jwk = JsonWebKey & { kid?: string }

type KeyCache = { keys: Map<string, CryptoKey>; expiresAt: number }

export type GoogleProfile = { sub: string; email: string; name: string | null; picture: string | null }

let cache: KeyCache | null = null

export function resetGoogleKeys(): void {
  cache = null
}

function invalidToken(): HttpError {
  return new HttpError(401, 'invalid_google_token', 'Não foi possível validar o login do Google. Tente de novo.')
}

function ttlFrom(response: Response): number {
  const match = /max-age=(\d+)/.exec(response.headers.get('Cache-Control') ?? '')
  return match ? Number(match[1]) : DEFAULT_TTL_SECONDS
}

async function loadKeys(now: number): Promise<KeyCache> {
  let response: Response
  try {
    response = await fetch(JWKS_URL)
  } catch {
    throw new HttpError(503, 'google_unavailable', 'Não foi possível falar com o Google agora. Tente de novo.')
  }
  if (!response.ok) throw new HttpError(503, 'google_unavailable', 'Não foi possível falar com o Google agora. Tente de novo.')
  const body = (await response.json()) as { keys?: Jwk[] }
  const keys = new Map<string, CryptoKey>()
  for (const jwk of body.keys ?? []) {
    if (!jwk.kid || jwk.kty !== 'RSA') continue
    keys.set(jwk.kid, await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']))
  }
  cache = { keys, expiresAt: now + ttlFrom(response) }
  return cache
}

async function keyFor(kid: string, now: number): Promise<CryptoKey | undefined> {
  if (cache && cache.expiresAt > now && cache.keys.has(kid)) return cache.keys.get(kid)
  return (await loadKeys(now)).keys.get(kid)
}

function decodeJson<T>(part: string): T {
  return JSON.parse(new TextDecoder().decode(base64UrlDecode(part))) as T
}

export async function verifyGoogleToken(token: string, clientId: string, now: number): Promise<GoogleProfile> {
  const parts = token.split('.')
  if (parts.length !== 3 || parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) throw invalidToken()
  const [head, body, signature] = parts as [string, string, string]

  let header: { alg?: string; kid?: string }
  let claims: Record<string, unknown>
  try {
    header = decodeJson(head)
    claims = decodeJson(body)
  } catch {
    throw invalidToken()
  }
  if (header.alg !== 'RS256' || !header.kid) throw invalidToken()

  const key = await keyFor(header.kid, now)
  if (!key) throw invalidToken()
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, base64UrlDecode(signature), new TextEncoder().encode(`${head}.${body}`))
  if (!valid) throw invalidToken()

  const verified = claims.email_verified === true || claims.email_verified === 'true'
  const exp = typeof claims.exp === 'number' ? claims.exp : 0
  if (typeof claims.iss !== 'string' || !ISSUERS.has(claims.iss)) throw invalidToken()
  if (claims.aud !== clientId) throw invalidToken()
  if (exp + CLOCK_SKEW_SECONDS < now) throw invalidToken()
  if (typeof claims.sub !== 'string' || typeof claims.email !== 'string' || !verified) throw invalidToken()

  return {
    sub: claims.sub,
    email: claims.email.toLowerCase(),
    name: typeof claims.name === 'string' ? claims.name : null,
    picture: typeof claims.picture === 'string' ? claims.picture : null,
  }
}

function photoUrl(picture: string, size: number): string | null {
  let url: URL
  try {
    url = new URL(picture)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.googleusercontent.com')) return null
  const sized = /=s\d+(?:-c)?$/.test(url.pathname) ? url.pathname.replace(/=s\d+(?:-c)?$/, `=s${size}-c`) : `${url.pathname}=s${size}-c`
  return `${url.origin}${sized}`
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

async function downloadPhoto(url: string, maxChars: number): Promise<string | null> {
  const response = await fetch(url)
  if (!response.ok) return null
  const type = (response.headers.get('Content-Type') ?? '').split(';')[0]!.trim()
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(type)) return null
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.length === 0 || bytes.length > maxChars) return null
  const dataUrl = `data:${type};base64,${toBase64(bytes)}`
  return dataUrl.length <= maxChars ? dataUrl : null
}

async function fetchSized(picture: string | null, sizes: number[], maxChars: number): Promise<string | null> {
  if (!picture) return null
  for (const size of sizes) {
    const url = photoUrl(picture, size)
    if (!url) return null
    try {
      const photo = await downloadPhoto(url, maxChars)
      if (photo) return photo
    } catch {
      return null
    }
  }
  return null
}

export function fetchGooglePhoto(picture: string | null): Promise<string | null> {
  return fetchSized(picture, [128, 96], LIMITS.avatarMaxChars)
}

export function fetchGoogleFullPhoto(picture: string | null): Promise<string | null> {
  return fetchSized(picture, [640, 384], LIMITS.avatarFullMaxChars)
}
