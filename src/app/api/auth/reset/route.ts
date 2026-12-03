import { NextResponse } from "next/server"
import { z } from "zod"
import { createHash } from "crypto"

import { hashPassword } from "@/lib/auth/password"
import { validateNewPassword } from "@/lib/auth/password-policy"
import { clearSessionTokenCache } from "@/lib/auth/session"
import { db } from "@/lib/db"

const bodySchema = z.object({
  token: z.string().min(10),
  password: z.string().max(200),
})

const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex")

export async function POST(request: Request) {
  const payload = await request.json().catch(() => null)
  const parsed = bodySchema.safeParse(payload)

  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Dados inválidos." },
      { status: 400 }
    )
  }

  const validation = validateNewPassword(parsed.data.password)
  if (!validation.ok) {
    return NextResponse.json(
      { ok: false, message: validation.message },
      { status: 400 }
    )
  }

  const hashed = hashToken(parsed.data.token)
  const now = new Date()

  const user = await db.users.findFirst({
    where: {
      password_reset_token: hashed,
      password_reset_expires_at: { gt: now },
    },
  })

  if (!user) {
    return NextResponse.json(
      { ok: false, message: "Token inválido ou expirado." },
      { status: 422 }
    )
  }

  const passwordHash = await hashPassword(validation.value)

  await db.users.update({
    where: { id: user.id },
    data: {
      password_hash: passwordHash,
      password_reset_token: null,
      password_reset_expires_at: null,
      must_reset_password: false,
      sessionToken: null,
    },
  })
  // Depois da escrita: derruba de imediato as sessões abertas com a senha antiga.
  clearSessionTokenCache(user.id)

  return NextResponse.json({ ok: true, data: { message: "Senha atualizada." } })
}
