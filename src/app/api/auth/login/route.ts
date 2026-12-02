import { NextResponse } from "next/server"
import { z } from "zod"
import { buildDisplayName, issueSession } from "@/lib/auth/issue-session"
import {
  formatRetryMessage,
  getClientIp,
  loginRateLimiter,
} from "@/lib/auth/login-rate-limit"
import { hashPassword, isBcryptHash, verifyPassword } from "@/lib/auth/password"
import { isBlockedPassword } from "@/lib/auth/password-policy"
import type { Role } from "@/lib/auth/types"
import { db } from "@/lib/db"

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
})

/**
 * Hash bcrypt de um valor aleatório descartado. Usado quando o e-mail não
 * existe, para a resposta levar o mesmo tempo de uma senha errada (não revela
 * quais e-mails têm conta).
 */
const DUMMY_BCRYPT_HASH =
  "$2b$10$kktMB7x2zOwrz3TH2m2kYukYJ6NXBG97MSyeKPh3cISsq2ED2Hkbm"

const invalidCredentials = () =>
  NextResponse.json({ ok: false, message: "Credenciais inválidas" }, { status: 401 })

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const parsed = loginSchema.safeParse(body)

  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Dados inválidos" },
      { status: 400 }
    )
  }

  const email = parsed.data.email.trim().toLowerCase()
  const password = parsed.data.password
  const attempt = { email, ip: getClientIp(request.headers) }

  // Conta a tentativa já na entrada, antes de qualquer await: pedidos
  // simultâneos não passam todos do limite enquanto o bcrypt roda.
  const limit = loginRateLimiter.registerAttempt(attempt)
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, message: formatRetryMessage(limit.retryAfterMs) },
      { status: 429 }
    )
  }

  // A antiga senha padrão era pública: recusada antes de procurar a conta, com
  // a mesma resposta exista ou não o e-mail.
  if (isBlockedPassword(password)) {
    return NextResponse.json(
      {
        ok: false,
        code: "default_password_disabled",
        message:
          "A senha padrão foi desativada. Use “Esqueci minha senha” ou peça uma senha provisória ao administrador.",
      },
      { status: 401 }
    )
  }

  const user = await db.users.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      password_hash: true,
      role: true,
      nickname: true,
      first_name: true,
      last_name: true,
      avatarUrl: true,
      must_reset_password: true,
    },
  })

  if (!user) {
    await verifyPassword(password, DUMMY_BCRYPT_HASH)
    return invalidCredentials()
  }

  const passwordMatches = await verifyPassword(password, user.password_hash)
  if (!passwordMatches) {
    return invalidCredentials()
  }

  loginRateLimiter.recordSuccess(attempt)

  const role: Role =
    user.role === "admin" || user.role === "collaborator"
      ? user.role
      : user.role === "member"
      ? "member"
      : "player"

  const response = NextResponse.json({
    ok: true,
    user: { name: buildDisplayName(user), role },
    mustResetPassword: user.must_reset_password,
  })

  // Senha legada em texto puro: regrava como bcrypt na mesma escrita do token.
  const extraUserData = isBcryptHash(user.password_hash)
    ? undefined
    : { password_hash: await hashPassword(password) }

  await issueSession(
    response,
    { ...user, role, avatarUrl: user.avatarUrl ?? null },
    { mustResetPassword: user.must_reset_password, extraUserData }
  )

  return response
}
