import { NextResponse } from "next/server"
import { z } from "zod"

import { verifyCurrentPassword } from "@/lib/auth/current-password"
import { getClientIp } from "@/lib/auth/login-rate-limit"
import { getSessionFromCookies } from "@/lib/auth/session"
import { db } from "@/lib/db"
import {
  SHOW_OTHER_RANKINGS_COOKIE,
  serializeShowOtherRankingsValue,
  VISIBLE_RANKING_IDS_COOKIE,
  serializeVisibleRankingIdsValue,
} from "@/lib/preferences/ranking-visibility"

const updateSchema = z.object({
  firstName: z.string().max(100).optional(),
  lastName: z.string().max(100).optional(),
  nickname: z.string().max(100).optional().nullable(),
  email: z.string().email().optional(),
  phone: z.string().max(30).optional().nullable(),
  birthDate: z.string().optional().nullable(),
  // A troca de senha é feita em /api/auth/change-password.
  currentPassword: z.string().max(100).optional(),
  showOtherRankings: z.boolean().optional(),
  visibleRankingIds: z.array(z.number().int().positive()).max(200).optional(),
})

const parseDate = (value: string) => {
  const parsed = new Date(`${value}T00:00:00`)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export async function POST(request: Request) {
  const session = await getSessionFromCookies()
  if (!session?.userId) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  const userId = Number(session.userId)
  if (!Number.isFinite(userId)) {
    return NextResponse.json({ ok: false }, { status: 400 })
  }

  const payload = await request.json().catch(() => null)
  const parsed = updateSchema.safeParse(payload)

  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Dados inválidos." },
      { status: 400 }
    )
  }

  const user = await db.users.findUnique({ where: { id: userId } })
  if (!user) {
    return NextResponse.json(
      { ok: false, message: "Usuário não encontrado." },
      { status: 404 }
    )
  }

  const updates: Record<string, unknown> = {}
  const hasVisibilityPreference =
    parsed.data.showOtherRankings !== undefined ||
    parsed.data.visibleRankingIds !== undefined

  if (parsed.data.firstName !== undefined) {
    const value = parsed.data.firstName.trim()
    if (value) {
      updates.first_name = value
    }
  }

  if (parsed.data.lastName !== undefined) {
    const value = parsed.data.lastName.trim()
    if (value) {
      updates.last_name = value
    }
  }

  if (parsed.data.nickname !== undefined) {
    const value = parsed.data.nickname?.trim() ?? ""
    updates.nickname = value ? value : null
  }

  if (parsed.data.email !== undefined) {
    const value = parsed.data.email.trim().toLowerCase()
    if (value && value !== user.email) {
      // Trocar o e-mail muda o login e o destino do "esqueci a senha": pede a
      // senha atual, para uma sessão esquecida aberta não bastar.
      const currentPassword = parsed.data.currentPassword ?? ""
      if (!currentPassword.trim()) {
        return NextResponse.json(
          { ok: false, message: "Informe sua senha atual para alterar o e-mail." },
          { status: 400 }
        )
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
      const existing = await db.users.findUnique({ where: { email: value } })
      if (existing && existing.id !== user.id) {
        return NextResponse.json(
          { ok: false, message: "E-mail já cadastrado." },
          { status: 409 }
        )
      }
      updates.email = value
    }
  }

  if (parsed.data.phone !== undefined) {
    const value = parsed.data.phone?.trim() ?? ""
    updates.phone = value ? value : null
  }

  if (parsed.data.birthDate !== undefined) {
    if (!parsed.data.birthDate) {
      updates.birth_date = null
    } else {
      const parsedDate = parseDate(parsed.data.birthDate)
      if (!parsedDate) {
        return NextResponse.json(
          { ok: false, message: "Data inválida." },
          { status: 400 }
        )
      }
      updates.birth_date = parsedDate
    }
  }

  if (Object.keys(updates).length > 0) {
    await db.users.update({
      where: { id: userId },
      data: updates,
    })
  } else if (!hasVisibilityPreference) {
    return NextResponse.json({
      ok: true,
      data: { message: "Nada para atualizar." },
    })
  }

  const response = NextResponse.json({
    ok: true,
    data: {
      message: Object.keys(updates).length
        ? "Perfil atualizado."
        : "Preferências atualizadas.",
    },
  })

  if (parsed.data.showOtherRankings !== undefined) {
    response.cookies.set({
      name: SHOW_OTHER_RANKINGS_COOKIE,
      value: serializeShowOtherRankingsValue(
        parsed.data.showOtherRankings
      ),
      path: "/",
      sameSite: "lax",
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      maxAge: 60 * 60 * 24 * 365,
    })
  }

  if (parsed.data.visibleRankingIds !== undefined) {
    response.cookies.set({
      name: VISIBLE_RANKING_IDS_COOKIE,
      value: serializeVisibleRankingIdsValue(parsed.data.visibleRankingIds),
      path: "/",
      sameSite: "lax",
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      maxAge: 60 * 60 * 24 * 365,
    })
  }

  return response
}
