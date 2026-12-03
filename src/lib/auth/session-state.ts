import type { Role, SessionPayload } from "@/lib/auth/types"

/** O que o banco diz sobre a sessão de um usuário. */
export type SessionRecord = {
  sessionToken: string | null
  role: Role
  mustResetPassword: boolean
}

export type SessionOptions = {
  /** Aceita quem ainda precisa trocar a senha provisória (logout, /criar-senha). */
  allowPendingPasswordReset?: boolean
}

/**
 * Decide a sessão a partir do JWT e do registro do banco. O papel e a marcação
 * de troca de senha vêm sempre do banco: o cookie dura 1 ano e não pode
 * manter um acesso que o admin já retirou.
 */
export function resolveSession(
  payload: SessionPayload,
  record: SessionRecord | null,
  options?: SessionOptions
): SessionPayload | null {
  if (!record?.sessionToken || record.sessionToken !== payload.sessionToken) {
    return null
  }
  if (record.mustResetPassword && !options?.allowPendingPasswordReset) {
    return null
  }
  return {
    ...payload,
    role: record.role,
    mustResetPassword: record.mustResetPassword,
  }
}

type CacheEntry = { record: SessionRecord; expiresAt: number }

/**
 * Cache em memória do registro de sessão por usuário. `clear` incrementa uma
 * geração por usuário: uma leitura do banco iniciada antes do `clear` (que pode
 * ter visto o token antigo) é descartada ao tentar gravar com a geração velha.
 */
export function createSessionRecordCache(config: {
  ttlMs: number
  maxEntries: number
  now?: () => number
}) {
  const now = config.now ?? Date.now
  const entries = new Map<number, CacheEntry>()
  const generations = new Map<number, number>()

  const generation = (userId: number) => generations.get(userId) ?? 0

  return {
    get(userId: number): SessionRecord | null {
      if (config.ttlMs <= 0) return null
      const entry = entries.get(userId)
      if (!entry) return null
      if (entry.expiresAt <= now()) {
        entries.delete(userId)
        return null
      }
      return entry.record
    },
    set(userId: number, record: SessionRecord, expectedGeneration?: number) {
      if (expectedGeneration !== undefined && expectedGeneration !== generation(userId)) {
        return
      }
      entries.delete(userId)
      if (config.ttlMs <= 0 || !record.sessionToken) return
      entries.set(userId, { record, expiresAt: now() + config.ttlMs })
      while (entries.size > config.maxEntries) {
        const oldestKey = entries.keys().next().value
        if (oldestKey === undefined) break
        entries.delete(oldestKey)
      }
    },
    clear(userId: number) {
      entries.delete(userId)
      generations.set(userId, generation(userId) + 1)
    },
    generation,
  }
}

export type SessionRecordCache = ReturnType<typeof createSessionRecordCache>
