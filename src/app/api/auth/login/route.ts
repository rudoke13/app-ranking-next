import { NextResponse } from "next/server"
import { z } from "zod"
import { buildDisplayName, issueSession } from "@/lib/auth/issue-session"
import { verifyPassword } from "@/lib/auth/password"
import type { Role } from "@/lib/auth/types"
import { db } from "@/lib/db"

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
})

export async function POST(request: Request) {
  const startedAt = performance.now()
  const body = await request.json().catch(() => null)
  const parsed = loginSchema.safeParse(body)

  const buildTimingHeader = (timings: Array<[string, number]>) =>
    timings.map(([name, duration]) => `${name};dur=${duration.toFixed(1)}`).join(", ")

  if (!parsed.success) {
    const response = NextResponse.json(
      { ok: false, message: "Dados inválidos" },
      { status: 400 }
    )
    response.headers.set(
      "Server-Timing",
      buildTimingHeader([["total", performance.now() - startedAt]])
    )
    return response
  }

  const email = parsed.data.email.trim().toLowerCase()
  const findUserStartedAt = performance.now()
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
  const findUserMs = performance.now() - findUserStartedAt

  if (!user) {
    const response = NextResponse.json(
      { ok: false, message: "Credenciais inválidas" },
      { status: 401 }
    )
    response.headers.set(
      "Server-Timing",
      buildTimingHeader([
        ["db_user", findUserMs],
        ["total", performance.now() - startedAt],
      ])
    )
    return response
  }

  const passwordMatches = await verifyPassword(
    parsed.data.password,
    user.password_hash
  )

  if (!passwordMatches) {
    const response = NextResponse.json(
      { ok: false, message: "Credenciais inválidas" },
      { status: 401 }
    )
    response.headers.set(
      "Server-Timing",
      buildTimingHeader([
        ["db_user", findUserMs],
        ["total", performance.now() - startedAt],
      ])
    )
    return response
  }

  const role: Role =
    user.role === "admin" || user.role === "collaborator"
      ? user.role
      : user.role === "member"
      ? "member"
      : "player"

  const response = NextResponse.json({
    ok: true,
    user: { name: buildDisplayName(user), role },
  })
  const updateTokenStartedAt = performance.now()
  await issueSession(
    response,
    { ...user, role, avatarUrl: user.avatarUrl ?? null },
    { mustResetPassword: user.must_reset_password }
  )
  const updateTokenMs = performance.now() - updateTokenStartedAt

  response.headers.set(
    "Server-Timing",
    buildTimingHeader([
      ["db_user", findUserMs],
      ["db_update", updateTokenMs],
      ["total", performance.now() - startedAt],
    ])
  )

  return response
}
