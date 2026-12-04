import { NextResponse } from "next/server"
import { Prisma } from "@prisma/client"
import { z } from "zod"

import { getSessionFromCookies } from "@/lib/auth/session"
import { hashPassword } from "@/lib/auth/password"
import {
  generateTemporaryPassword,
  validateNewPassword,
} from "@/lib/auth/password-policy"
import { db } from "@/lib/db"
import { logAction } from "@/lib/domain/admin-log"
import { accessOnJoin } from "@/lib/domain/access"
import { getAllowedRankingIds } from "@/lib/domain/collaborator-access"
import { hasStaffAccess } from "@/lib/domain/permissions"

const formatName = (
  first?: string | null,
  last?: string | null,
  nickname?: string | null
) => {
  const full = `${first ?? ""} ${last ?? ""}`.trim()
  const nick = (nickname ?? "").trim()

  if (!full && !nick) return "Jogador"
  if (nick && full) return `${full} "${nick}"`
  return nick || full
}

const createSchema = z.object({
  first_name: z.string().min(1).max(100),
  last_name: z.string().min(1).max(100),
  nickname: z.string().max(100).optional().nullable(),
  email: z.string().email(),
  phone: z.string().max(30).optional().nullable(),
  birth_date: z.string().optional().nullable(),
  role: z.enum(["admin", "player", "collaborator", "member"]).optional(),
  ranking_id: z.number().int().positive().optional(),
  ranking_ids: z.array(z.number().int().positive()).optional(),
  collaborator_ranking_ids: z.array(z.number().int().positive()).optional(),
  password: z.string().max(100).optional(),
})

export async function POST(request: Request) {
  const session = await getSessionFromCookies()
  if (!session) {
    return NextResponse.json(
      { ok: false, message: "Não autorizado." },
      { status: 401 }
    )
  }

  if (!hasStaffAccess(session)) {
    return NextResponse.json(
      { ok: false, message: "Acesso restrito." },
      { status: 403 }
    )
  }

  const body = await request.json().catch(() => null)
  const parsed = createSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Dados inválidos.", issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  const firstName = parsed.data.first_name.trim()
  const lastName = parsed.data.last_name.trim()
  const nickname = parsed.data.nickname?.trim() ?? ""
  const email = parsed.data.email.trim().toLowerCase()
  const phone = parsed.data.phone?.trim() ?? ""
  const birthDateInput = parsed.data.birth_date?.trim() ?? ""
  const role = parsed.data.role ?? "player"
  const rankingId = parsed.data.ranking_id
  const rankingIds = parsed.data.ranking_ids ?? []
  const collaboratorRankingIds = parsed.data.collaborator_ranking_ids ?? []
  // Toda senha definida pela equipe é provisória: digitada ou gerada aqui, a
  // pessoa cria a própria no primeiro acesso.
  let passwordValue: string
  if (parsed.data.password?.trim()) {
    const validation = validateNewPassword(parsed.data.password)
    if (!validation.ok) {
      return NextResponse.json(
        { ok: false, message: validation.message },
        { status: 400 }
      )
    }
    passwordValue = validation.value
  } else {
    passwordValue = generateTemporaryPassword()
  }
  const uniquePlayerRankings = Array.from(
    new Set(
      (rankingIds.length ? rankingIds : rankingId ? [rankingId] : []).filter(
        Number.isFinite
      )
    )
  )

  const allowedRankingIds = await getAllowedRankingIds(session)
  const isCollaborator = allowedRankingIds !== null
  if (isCollaborator) {
    if (!allowedRankingIds.length) {
      return NextResponse.json(
        { ok: false, message: "Colaborador sem categorias liberadas." },
        { status: 403 }
      )
    }
    if (role !== "player" && role !== "member") {
      return NextResponse.json(
        { ok: false, message: "Colaborador não pode criar admins." },
        { status: 403 }
      )
    }
    if (!rankingId) {
      return NextResponse.json(
        { ok: false, message: "Informe a categoria do ranking." },
        { status: 422 }
      )
    }
    if (!allowedRankingIds.includes(rankingId)) {
      return NextResponse.json(
        { ok: false, message: "Sem permissão para este ranking." },
        { status: 403 }
      )
    }
    if (rankingIds.length > 1) {
      return NextResponse.json(
        {
          ok: false,
          message: "Somente admin pode vincular jogador em multiplas categorias.",
        },
        { status: 403 }
      )
    }
  }

  if (!firstName || !lastName) {
    return NextResponse.json(
      { ok: false, message: "Nome e sobrenome são obrigatorios." },
      { status: 400 }
    )
  }

  if (role === "player" || role === "member") {
    if (isCollaborator && rankingId === undefined) {
      return NextResponse.json(
        { ok: false, message: "Informe a categoria do ranking." },
        { status: 422 }
      )
    }
    if (!isCollaborator && uniquePlayerRankings.length === 0) {
      return NextResponse.json(
        { ok: false, message: "Selecione ao menos uma categoria do ranking." },
        { status: 422 }
      )
    }
  }

  const birthDate = birthDateInput ? new Date(birthDateInput) : null
  if (birthDateInput && (!birthDate || Number.isNaN(birthDate.getTime()))) {
    return NextResponse.json(
      { ok: false, message: "Data de nascimento inválida." },
      { status: 400 }
    )
  }

  const existing = await db.users.findUnique({ where: { email } })
  if (existing) {
    return NextResponse.json(
      { ok: false, message: "Email já cadastrado." },
      { status: 409 }
    )
  }

  if (role === "player" || role === "member") {
    const targetRankingIds = isCollaborator
      ? rankingId
        ? [rankingId]
        : []
      : uniquePlayerRankings

    if (targetRankingIds.length) {
      const rankingCount = await db.rankings.count({
        where: { id: { in: targetRankingIds } },
      })
      if (rankingCount !== targetRankingIds.length) {
        return NextResponse.json(
          { ok: false, message: "Ranking não encontrado." },
          { status: 404 }
        )
      }
    }
  }

  if (isCollaborator && rankingId !== undefined) {
    const ranking = await db.rankings.findUnique({
      where: { id: rankingId },
      select: { id: true },
    })
    if (!ranking) {
      return NextResponse.json(
        { ok: false, message: "Ranking não encontrado." },
        { status: 404 }
      )
    }
  }

  const uniqueCollaboratorRankings = Array.from(
    new Set(collaboratorRankingIds)
  )
  if (role === "collaborator" && uniqueCollaboratorRankings.length) {
    const rankingCount = await db.rankings.count({
      where: { id: { in: uniqueCollaboratorRankings } },
    })
    if (rankingCount !== uniqueCollaboratorRankings.length) {
      return NextResponse.json(
        { ok: false, message: "Categoria do ranking não encontrada." },
        { status: 404 }
      )
    }
  }

  try {
    const passwordHash = await hashPassword(passwordValue)

    const result = await db.$transaction(async (tx) => {
      const user = await tx.users.create({
        data: {
          first_name: firstName,
          last_name: lastName,
          nickname: nickname ? nickname : null,
          email,
          phone: phone ? phone : null,
          birth_date: birthDate,
          role,
          password_hash: passwordHash,
          must_reset_password: true,
        },
      })

      const createdMemberships: {
        id: number
        ranking_id: number
        position: number | null
        license_position: number | null
        is_blue_point: boolean | null
        is_access_challenge: boolean
        is_suspended: boolean | null
        ranking_name: string
      }[] = []

      const targetRankingIds =
        role === "player" || role === "member"
          ? isCollaborator
            ? rankingId
              ? [rankingId]
              : []
            : uniquePlayerRankings
          : []

      for (const targetRankingId of targetRankingIds) {
        const maxPosition = await tx.ranking_memberships.aggregate({
          where: { ranking_id: targetRankingId },
          _max: { position: true },
        })
        const nextPosition = (maxPosition._max.position ?? 0) + 1

        const createdMembership = await tx.ranking_memberships.create({
          data: {
            ranking_id: targetRankingId,
            user_id: user.id,
            position: nextPosition,
            // R9/R10: jogador novo entra com o desafio de acesso (categoria com regra).
            is_access_challenge: await accessOnJoin(targetRankingId, user.id, tx),
          },
          select: {
            id: true,
            ranking_id: true,
            position: true,
            license_position: true,
            is_blue_point: true,
            is_access_challenge: true,
            is_suspended: true,
            rankings: { select: { name: true } },
          },
        })

        createdMemberships.push({
          id: createdMembership.id,
          ranking_id: createdMembership.ranking_id,
          position: createdMembership.position ?? null,
          license_position: createdMembership.license_position ?? null,
          is_blue_point: createdMembership.is_blue_point,
          is_access_challenge: createdMembership.is_access_challenge,
          is_suspended: createdMembership.is_suspended,
          ranking_name: createdMembership.rankings.name,
        })
      }

      if (role === "collaborator" && uniqueCollaboratorRankings.length) {
        await tx.collaborator_rankings.createMany({
          data: uniqueCollaboratorRankings.map((rankingId) => ({
            ranking_id: rankingId,
            user_id: user.id,
          })),
          skipDuplicates: true,
        })
      }

      // Registro (spec 2026-12-04-historico-acoes): cadastro e entrada em cada
      // categoria, no fim da lista (ninguém mais muda de posição).
      const actorId = Number(session.userId) || null
      await logAction(tx, {
        action: "user_created",
        actorId,
        targetUserId: user.id,
        rankingIds: createdMemberships.map((row) => row.ranking_id),
      })
      for (const row of createdMemberships) {
        await logAction(tx, {
          action: "member_added",
          actorId,
          rankingId: row.ranking_id,
          targetUserId: user.id,
          details: { to: row.position },
          positions: [{ rankingId: row.ranking_id, userId: user.id, from: null, to: row.position }],
        })
      }

      return { user, memberships: createdMemberships }
    })

    return NextResponse.json(
      {
        ok: true,
        data: {
          id: result.user.id,
          name: formatName(
            result.user.first_name,
            result.user.last_name,
            result.user.nickname
          ),
          firstName: result.user.first_name,
          lastName: result.user.last_name,
          nickname: result.user.nickname,
          email: result.user.email,
          phone: result.user.phone ?? null,
          birthDate: result.user.birth_date
            ? result.user.birth_date.toISOString()
            : null,
          role: result.user.role,
          avatarUrl: result.user.avatarUrl ?? null,
          memberships: result.memberships.map((membership) => ({
            id: membership.id,
            rankingId: membership.ranking_id,
            rankingName: membership.ranking_name,
            position: membership.position,
            licensePosition: membership.license_position ?? null,
            isBluePoint: Boolean(membership.is_blue_point),
            isAccessChallenge: Boolean(membership.is_access_challenge),
            isSuspended: Boolean(membership.is_suspended),
          })),
          temporaryPassword: passwordValue,
        },
      },
      { status: 201 }
    )
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        return NextResponse.json(
          { ok: false, message: "Email já cadastrado." },
          { status: 409 }
        )
      }
    }
    return NextResponse.json(
      { ok: false, message: "Falha ao criar usuário." },
      { status: 500 }
    )
  }
}

export async function GET() {
  const session = await getSessionFromCookies()
  if (!session) {
    return NextResponse.json(
      { ok: false, message: "Não autorizado." },
      { status: 401 }
    )
  }

  if (!hasStaffAccess(session)) {
    return NextResponse.json(
      { ok: false, message: "Acesso restrito." },
      { status: 403 }
    )
  }

  const allowedRankingIds = await getAllowedRankingIds(session)
  if (allowedRankingIds !== null && allowedRankingIds.length === 0) {
    return NextResponse.json({
      ok: true,
      data: {
        users: [],
        viewer: {
          id: Number(session.userId),
          role: session.role,
          allowedRankingIds,
        },
      },
    })
  }

  const users = await db.users.findMany({
    orderBy: { id: "asc" },
    where:
      allowedRankingIds === null
        ? undefined
        : {
            role: { in: ["player", "member"] },
            ranking_memberships: {
              some: { ranking_id: { in: allowedRankingIds } },
            },
          },
    select: {
      id: true,
      first_name: true,
      last_name: true,
      nickname: true,
      email: true,
      phone: true,
      birth_date: true,
      role: true,
      avatarUrl: true,
      ranking_memberships: {
        select: {
          id: true,
          ranking_id: true,
          position: true,
          license_position: true,
          return_mode: true,
          is_blue_point: true,
          is_access_challenge: true,
          is_suspended: true,
          rankings: { select: { name: true } },
        },
        orderBy: { ranking_id: "asc" },
      },
      collaborator_rankings: {
        select: {
          ranking_id: true,
          rankings: { select: { name: true } },
        },
        orderBy: { ranking_id: "asc" },
      },
    },
  })

  return NextResponse.json({
    ok: true,
    data: {
      users: users.map((user) => ({
        id: user.id,
        name: formatName(user.first_name, user.last_name, user.nickname),
        firstName: user.first_name,
        lastName: user.last_name,
        nickname: user.nickname,
        email: user.email,
        phone: user.phone ?? null,
        birthDate: user.birth_date ? user.birth_date.toISOString() : null,
        role: user.role,
        avatarUrl: user.avatarUrl ?? null,
        memberships: user.ranking_memberships.map((membership) => ({
          id: membership.id,
          rankingId: membership.ranking_id,
          rankingName: membership.rankings.name,
          position: membership.position ?? null,
          licensePosition: membership.license_position ?? null,
          // Volta da licença marcada pelo jogador ("below" | "challenge")
          returnMode: membership.return_mode ?? null,
          isBluePoint: Boolean(membership.is_blue_point),
          isAccessChallenge: Boolean(membership.is_access_challenge),
          isSuspended: Boolean(membership.is_suspended),
        })),
        collaboratorRankings: user.collaborator_rankings.map((entry) => ({
          id: entry.ranking_id,
          name: entry.rankings.name,
        })),
      })),
      viewer: {
        id: Number(session.userId),
        role: session.role,
        allowedRankingIds,
      },
    },
  })
}
