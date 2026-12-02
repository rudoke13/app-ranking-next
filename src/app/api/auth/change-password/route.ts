import { NextResponse } from "next/server"
import { z } from "zod"

import { verifyCurrentPassword } from "@/lib/auth/current-password"
import { issueSession } from "@/lib/auth/issue-session"
import { getClientIp } from "@/lib/auth/login-rate-limit"
import { hashPassword, verifyPassword } from "@/lib/auth/password"
import { validateNewPassword } from "@/lib/auth/password-policy"
import { getSessionFromCookies } from "@/lib/auth/session"
import type { Role } from "@/lib/auth/types"
import { db } from "@/lib/db"

const bodySchema = z.object({
  currentPassword: z.string().max(100).optional(),
  newPassword: z.string().max(200),
})

const badRequest = (message: string) =>
  NextResponse.json({ ok: false, message }, { status: 400 })

/**
 * Troca da própria senha. Com troca pendente (senha provisória recém-usada no
 * login) a senha atual não é pedida; nos demais casos é obrigatória.
 */
export async function POST(request: Request) {
  const session = await getSessionFromCookies({ allowPendingPasswordReset: true })
  const userId = session ? Number(session.userId) : NaN
  if (!session || !Number.isFinite(userId)) {
    return NextResponse.json(
      { ok: false, message: "Sessão inválida." },
      { status: 401 }
    )
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Dados inválidos.")
  }

  const validation = validateNewPassword(parsed.data.newPassword)
  if (!validation.ok) {
    return badRequest(validation.message)
  }

  const user = await db.users.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      role: true,
      nickname: true,
      first_name: true,
      last_name: true,
      avatarUrl: true,
      password_hash: true,
    },
  })
  if (!user) {
    return NextResponse.json(
      { ok: false, message: "Sessão inválida." },
      { status: 401 }
    )
  }

  if (!session.mustResetPassword) {
    const currentPassword = parsed.data.currentPassword ?? ""
    if (!currentPassword) {
      return badRequest("Senha atual incorreta.")
    }
    const current = await verifyCurrentPassword({
      email: user.email,
      ip: getClientIp(request.headers),
      password: currentPassword,
      passwordHash: user.password_hash,
    })
    if (!current.ok) {
      return NextResponse.json(
        { ok: false, message: current.message },
        { status: current.status }
      )
    }
  }

  if (await verifyPassword(validation.value, user.password_hash)) {
    return badRequest("A nova senha precisa ser diferente da atual.")
  }

  const response = NextResponse.json({ ok: true })
  await issueSession(
    response,
    { ...user, role: user.role as Role, avatarUrl: user.avatarUrl ?? null },
    {
      mustResetPassword: false,
      extraUserData: {
        password_hash: await hashPassword(validation.value),
        must_reset_password: false,
        password_reset_token: null,
        password_reset_expires_at: null,
        updated_at: new Date(),
      },
    }
  )
  return response
}
