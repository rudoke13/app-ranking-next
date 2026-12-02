import {
  formatRetryMessage,
  loginRateLimiter,
  type LoginRateLimiter,
} from "./login-rate-limit"
import { verifyPassword } from "./password"

export type CurrentPasswordResult =
  | { ok: true }
  | { ok: false; status: 400 | 429; message: string }

/**
 * Confere a senha atual (Perfil: trocar e-mail ou senha) com o mesmo limite do
 * login, pela conta: uma sessão esquecida aberta não serve para descobrir a
 * senha por tentativa e erro.
 */
export async function verifyCurrentPassword(input: {
  email: string
  ip: string
  password: string
  passwordHash: string
  limiter?: LoginRateLimiter
}): Promise<CurrentPasswordResult> {
  const limiter = input.limiter ?? loginRateLimiter
  const attempt = { email: input.email, ip: input.ip }

  const limit = limiter.registerAttempt(attempt)
  if (!limit.allowed) {
    return { ok: false, status: 429, message: formatRetryMessage(limit.retryAfterMs) }
  }

  if (!(await verifyPassword(input.password, input.passwordHash))) {
    return { ok: false, status: 400, message: "Senha atual incorreta." }
  }

  limiter.recordSuccess(attempt)
  return { ok: true }
}
