import { randomBytes } from "crypto"
import type { Prisma } from "@prisma/client"
import type { NextResponse } from "next/server"

import { signSession } from "@/lib/auth/jwt"
import { primeSessionCache, setSessionCookie } from "@/lib/auth/session"
import type { Role, SessionPayload } from "@/lib/auth/types"
import { db } from "@/lib/db"

export type SessionUser = {
  id: number
  email: string
  role: Role
  nickname: string | null
  first_name: string
  last_name: string
  avatarUrl: string | null
}

/** Nome exibido no app: apelido, se houver, senão nome completo. */
export function buildDisplayName(
  user: Pick<SessionUser, "nickname" | "first_name" | "last_name">
): string {
  return user.nickname?.trim()
    ? user.nickname
    : `${user.first_name} ${user.last_name}`.trim()
}

/**
 * Emite uma sessão nova para o usuário: gera o token, grava (junto com
 * `extraUserData`, numa única escrita), aquece o cache e põe o cookie na
 * resposta. Gerar um token novo derruba o aparelho anterior (uma sessão por
 * usuário).
 */
export async function issueSession(
  response: NextResponse,
  user: SessionUser,
  options: { mustResetPassword: boolean; extraUserData?: Prisma.usersUpdateInput }
): Promise<void> {
  const sessionToken = randomBytes(32).toString("hex")
  await db.users.update({
    where: { id: user.id },
    data: { ...options.extraUserData, sessionToken },
  })
  primeSessionCache(user.id, {
    sessionToken,
    role: user.role,
    mustResetPassword: options.mustResetPassword,
  })

  const session: SessionPayload = {
    userId: String(user.id),
    name: buildDisplayName(user),
    email: user.email,
    role: user.role,
    sessionToken,
    avatarUrl: user.avatarUrl ?? null,
  }

  setSessionCookie(response, await signSession(session))
}
