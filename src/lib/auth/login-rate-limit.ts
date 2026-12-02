/**
 * Limite de tentativas de login, em memória do processo (o app roda com uma
 * réplica). Conta só falhas: por e-mail (protege uma conta) e por IP (protege
 * contra testar uma senha em muitos e-mails).
 */

type Counter = { count: number; windowStart: number; blockedUntil: number }

type CheckResult = { allowed: true } | { allowed: false; retryAfterMs: number }

const MINUTE_MS = 60_000

const normalizeEmail = (email: string) => email.trim().toLowerCase()

export function createLoginRateLimiter(config?: {
  maxPerEmail?: number
  maxPerIp?: number
  windowMs?: number
  blockMs?: number
  maxEntries?: number
  now?: () => number
}) {
  const maxPerEmail = config?.maxPerEmail ?? 5
  const maxPerIp = config?.maxPerIp ?? 30
  const windowMs = config?.windowMs ?? 15 * MINUTE_MS
  const blockMs = config?.blockMs ?? 15 * MINUTE_MS
  const maxEntries = config?.maxEntries ?? 5000
  const now = config?.now ?? Date.now

  const byEmail = new Map<string, Counter>()
  const byIp = new Map<string, Counter>()

  const prune = (map: Map<string, Counter>, at: number) => {
    for (const [key, counter] of map) {
      if (counter.blockedUntil <= at && counter.windowStart + windowMs <= at) {
        map.delete(key)
      }
    }
    while (map.size > maxEntries) {
      const oldestKey = map.keys().next().value
      if (oldestKey === undefined) break
      map.delete(oldestKey)
    }
  }

  const fail = (map: Map<string, Counter>, key: string, max: number, at: number) => {
    let counter = map.get(key)
    if (!counter || counter.windowStart + windowMs <= at) {
      counter = { count: 0, windowStart: at, blockedUntil: counter?.blockedUntil ?? 0 }
    }
    counter.count += 1
    if (counter.count >= max) {
      counter.blockedUntil = at + blockMs
    }
    map.delete(key)
    map.set(key, counter)
  }

  const retryAfter = (counter: Counter | undefined, at: number) =>
    counter && counter.blockedUntil > at ? counter.blockedUntil - at : 0

  return {
    check(input: { email: string; ip: string }): CheckResult {
      const at = now()
      const waitMs = Math.max(
        retryAfter(byEmail.get(normalizeEmail(input.email)), at),
        retryAfter(byIp.get(input.ip), at)
      )
      return waitMs > 0 ? { allowed: false, retryAfterMs: waitMs } : { allowed: true }
    },
    recordFailure(input: { email: string; ip: string }) {
      const at = now()
      fail(byEmail, normalizeEmail(input.email), maxPerEmail, at)
      fail(byIp, input.ip, maxPerIp, at)
      prune(byEmail, at)
      prune(byIp, at)
    },
    recordSuccess(input: { email: string }) {
      byEmail.delete(normalizeEmail(input.email))
    },
  }
}

export type LoginRateLimiter = ReturnType<typeof createLoginRateLimiter>

type RateLimitGlobal = typeof globalThis & { __loginRateLimiter?: LoginRateLimiter }
const rateLimitGlobal = globalThis as RateLimitGlobal

export const loginRateLimiter =
  rateLimitGlobal.__loginRateLimiter ?? createLoginRateLimiter()
if (!rateLimitGlobal.__loginRateLimiter) {
  rateLimitGlobal.__loginRateLimiter = loginRateLimiter
}

/**
 * IP de quem fez o pedido. Premissa: o app fica atrás só do Traefik (sem CDN),
 * que põe o IP real do cliente no início do x-forwarded-for.
 */
export function getClientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim()
  if (forwarded) return forwarded
  const realIp = headers.get("x-real-ip")?.trim()
  if (realIp) return realIp
  return "unknown"
}

export function formatRetryMessage(retryAfterMs: number): string {
  const minutes = Math.max(1, Math.ceil(retryAfterMs / MINUTE_MS))
  return `Muitas tentativas. Tente novamente em ${minutes} ${
    minutes === 1 ? "minuto" : "minutos"
  }.`
}
