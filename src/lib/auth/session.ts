import { cookies } from "next/headers"
import type { NextResponse } from "next/server"

import { verifySession } from "@/lib/auth/jwt"
import {
  createSessionRecordCache,
  resolveSession,
  type SessionOptions,
  type SessionRecord,
  type SessionRecordCache,
} from "@/lib/auth/session-state"
import { db } from "@/lib/db"
import {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE,
  type Role,
  type SessionPayload,
} from "@/lib/auth/types"

type SessionCacheGlobal = typeof globalThis & {
  __sessionRecordCache?: SessionRecordCache
  __sessionRecordInFlight?: Map<number, Promise<SessionRecord | null>>
}

const SESSION_TOKEN_CACHE_TTL_MS = Math.max(
  0,
  Number(process.env.SESSION_TOKEN_CACHE_TTL_MS ?? "300000") || 0
)
const MAX_SESSION_TOKEN_CACHE_ENTRIES = 500

const sessionCacheGlobal = globalThis as SessionCacheGlobal
const sessionRecordCache =
  sessionCacheGlobal.__sessionRecordCache ??
  createSessionRecordCache({
    ttlMs: SESSION_TOKEN_CACHE_TTL_MS,
    maxEntries: MAX_SESSION_TOKEN_CACHE_ENTRIES,
  })
const sessionRecordInFlight =
  sessionCacheGlobal.__sessionRecordInFlight ??
  new Map<number, Promise<SessionRecord | null>>()

if (!sessionCacheGlobal.__sessionRecordCache) {
  sessionCacheGlobal.__sessionRecordCache = sessionRecordCache
}

if (!sessionCacheGlobal.__sessionRecordInFlight) {
  sessionCacheGlobal.__sessionRecordInFlight = sessionRecordInFlight
}

const readSessionRecordFromDb = (userId: number) => {
  const pending = sessionRecordInFlight.get(userId)
  if (pending) {
    return pending
  }

  // Geração capturada antes da leitura: se um clear acontecer no meio, o
  // resultado (talvez com o token antigo) não entra no cache.
  const generation = sessionRecordCache.generation(userId)
  const fetchPromise: Promise<SessionRecord | null> = db.users
    .findUnique({
      where: { id: userId },
      select: { sessionToken: true, role: true, must_reset_password: true },
    })
    .then((user) => {
      if (!user) return null
      const record: SessionRecord = {
        sessionToken: user.sessionToken ?? null,
        role: user.role as Role,
        mustResetPassword: user.must_reset_password,
      }
      sessionRecordCache.set(userId, record, generation)
      return record
    })
    .finally(() => {
      if (sessionRecordInFlight.get(userId) === fetchPromise) {
        sessionRecordInFlight.delete(userId)
      }
    })

  sessionRecordInFlight.set(userId, fetchPromise)
  return fetchPromise
}

export function primeSessionCache(userId: number, record: SessionRecord) {
  if (!Number.isFinite(userId) || userId <= 0 || !record.sessionToken) return
  sessionRecordCache.set(userId, record)
}

/**
 * Esquece o que se sabe da sessão do usuário. Chamar DEPOIS que a escrita que
 * muda token, papel, senha ou marcação de troca tiver sido efetivada.
 */
export function clearSessionTokenCache(userId: number) {
  if (!Number.isFinite(userId) || userId <= 0) return
  sessionRecordInFlight.delete(userId)
  sessionRecordCache.clear(userId)
}

export async function getSessionFromCookies(
  options?: SessionOptions
): Promise<SessionPayload | null> {
  const cookieStore = await cookies()
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value

  if (!token) {
    return null
  }

  const session = await verifySession(token)
  if (!session?.sessionToken) {
    return null
  }

  const userId = Number(session.userId)
  if (!Number.isFinite(userId)) {
    return null
  }

  const cached = sessionRecordCache.get(userId)
  if (cached && cached.sessionToken === session.sessionToken) {
    return resolveSession(session, cached, options)
  }

  // Sem cache, ou cache com outro token (pode estar stale entre instancias):
  // o banco decide.
  const record = await readSessionRecordFromDb(userId)
  return resolveSession(session, record, options)
}

export function setSessionCookie(response: NextResponse, token: string) {
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  })
}

export function clearSessionCookie(response: NextResponse) {
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  })
}
