import { NextResponse } from "next/server"
import { z } from "zod"
import { Prisma } from "@prisma/client"

import { clearSessionTokenCache, getSessionFromCookies } from "@/lib/auth/session"
import { hashPassword } from "@/lib/auth/password"
import {
  generateTemporaryPassword,
  validateNewPassword,
} from "@/lib/auth/password-policy"
import { db } from "@/lib/db"
import { accessOnJoin, accessToggleBlockReason } from "@/lib/domain/access"
import { getAllowedRankingIds } from "@/lib/domain/collaborator-access"
import { removeRankingMembership } from "@/lib/domain/memberships"
import { syncManualBlueRecord } from "@/lib/domain/blue-point-record"
import { POSITION_EDIT_REFUSED_MESSAGE, readPositions } from "@/lib/domain/admin-log"
import { logUserPatch, readUserState } from "@/lib/domain/user-patch-log"
import { categoriesToLock } from "@/lib/domain/user-patch-actions"
import { lockCategory } from "@/lib/domain/round-lifecycle"
import { hasStaffAccess } from "@/lib/domain/permissions"

type MembershipUpdate = {
  ranking_id?: number
  is_blue_point?: boolean
  is_access_challenge?: boolean
  is_suspended?: boolean
  license_position?: number | null
  position?: number | null
  // Volta da licença marcada pelo jogador: some quando a equipe troca a categoria.
  return_mode?: null
  return_requested_at?: null
}

const membershipSchema = z.object({
  id: z.number().int().positive().optional(),
  ranking_id: z.number().int().positive().optional(),
  move_to_ranking_id: z.number().int().positive().optional(),
  is_blue_point: z.boolean().optional(),
  is_access_challenge: z.boolean().optional(),
  is_suspended: z.boolean().optional(),
  license_position: z.number().int().min(1).optional().nullable(),
  position: z.number().int().min(1).optional().nullable(),
  remove: z.boolean().optional(),
  // Desfazer a volta da licença marcada pelo jogador; ele continua de licença.
  clear_return: z.literal(true).optional(),
})

const updateSchema = z.object({
  first_name: z.string().min(1).max(100).optional(),
  last_name: z.string().min(1).max(100).optional(),
  nickname: z.string().max(100).optional().nullable(),
  email: z.string().email().optional(),
  phone: z.string().max(30).optional().nullable(),
  birth_date: z.string().optional().nullable(),
  password: z.string().max(100).optional(),
  generate_temporary_password: z.literal(true).optional(),
  active: z.boolean().optional(),
  role: z.enum(["admin", "player", "collaborator", "member"]).optional(),
  avatarUrl: z.string().max(255).optional().nullable(),
  player_ranking_ids: z.array(z.number().int().positive()).optional(),
  collaborator_ranking_ids: z.array(z.number().int().positive()).optional(),
  membership: membershipSchema.optional(),
})

const membershipResultSelect = {
  id: true,
  ranking_id: true,
  is_blue_point: true,
  is_access_challenge: true,
  is_suspended: true,
  position: true,
  license_position: true,
} satisfies Prisma.ranking_membershipsSelect

type TransactionClient = Prisma.TransactionClient
type MembershipResult = Prisma.ranking_membershipsGetPayload<{
  select: typeof membershipResultSelect
}>
type ManagedMembership = MembershipResult & {
  user_id: number
}

const clampPosition = (value: number, max: number) => {
  const upperBound = Math.max(max, 1)
  return Math.min(Math.max(Math.trunc(value), 1), upperBound)
}

const resolveStoredLicensePosition = (
  requestedPosition: number | null | undefined,
  fallbackPosition: number,
  maxPosition: number
) => {
  if (typeof requestedPosition === "number" && Number.isFinite(requestedPosition)) {
    return clampPosition(requestedPosition, maxPosition)
  }
  return clampPosition(fallbackPosition, maxPosition)
}

const suspendMembership = async (
  tx: TransactionClient,
  membership: ManagedMembership,
  options?: {
    licensePosition?: number | null
    updates?: Omit<Prisma.ranking_membershipsUncheckedUpdateInput, "is_suspended" | "license_position" | "position">
  }
): Promise<MembershipResult> => {
  const activeMembersExcludingCurrent = await tx.ranking_memberships.count({
    where: {
      ranking_id: membership.ranking_id,
      NOT: { is_suspended: true },
      id: { not: membership.id },
    },
  })
  const activeMembersBeforeSuspension =
    activeMembersExcludingCurrent + (membership.is_suspended ? 0 : 1)
  const fallbackPosition =
    membership.position ?? Math.max(activeMembersBeforeSuspension, 1)
  const storedLicensePosition = resolveStoredLicensePosition(
    options?.licensePosition,
    fallbackPosition,
    Math.max(activeMembersBeforeSuspension, 1)
  )

  if (!membership.is_suspended && membership.position && membership.position > 0) {
    await tx.ranking_memberships.updateMany({
      where: {
        ranking_id: membership.ranking_id,
        NOT: { is_suspended: true },
        id: { not: membership.id },
        position: { gt: membership.position },
      },
      data: {
        position: { decrement: 1 },
      },
    })
  }

  return tx.ranking_memberships.update({
    where: { id: membership.id },
    data: {
      ...options?.updates,
      is_suspended: true,
      license_position: storedLicensePosition,
      position: storedLicensePosition,
      // Licença ligada pela equipe: a volta marcada antes não vale mais.
      return_mode: null,
      return_requested_at: null,
    },
    select: membershipResultSelect,
  })
}

const reactivateMembership = async (
  tx: TransactionClient,
  membership: ManagedMembership,
  options?: {
    updates?: Omit<Prisma.ranking_membershipsUncheckedUpdateInput, "is_suspended" | "license_position" | "position">
  }
): Promise<MembershipResult> => {
  const activeMembersExcludingCurrent = await tx.ranking_memberships.count({
    where: {
      ranking_id: membership.ranking_id,
      NOT: { is_suspended: true },
      id: { not: membership.id },
    },
  })
  const storedLicensePosition =
    membership.license_position ?? membership.position ?? activeMembersExcludingCurrent
  const insertionPosition = Math.min(
    clampPosition(storedLicensePosition + 1, activeMembersExcludingCurrent + 1),
    activeMembersExcludingCurrent + 1
  )

  await tx.ranking_memberships.updateMany({
    where: {
      ranking_id: membership.ranking_id,
      NOT: { is_suspended: true },
      id: { not: membership.id },
      position: { gte: insertionPosition },
    },
    data: {
      position: { increment: 1 },
    },
  })

  return tx.ranking_memberships.update({
    where: { id: membership.id },
    data: {
      ...options?.updates,
      is_suspended: false,
      position: insertionPosition,
      license_position: null,
      // A equipe tirou a licença: a volta marcada pelo jogador não vale mais.
      return_mode: null,
      return_requested_at: null,
    },
    select: membershipResultSelect,
  })
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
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

  const { id } = await params
  const userId = Number(id)
  if (!Number.isFinite(userId)) {
    return NextResponse.json(
      { ok: false, message: "Usuário inválido." },
      { status: 400 }
    )
  }

  const body = await request.json().catch(() => null)
  const parsed = updateSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Dados inválidos.", issues: parsed.error.flatten() },
      { status: 400 }
    )
  }
  // R5 (spec 2026-12-04-historico-acoes): mexer na posição na mão só pela
  // Ordenação manual, que pede o motivo. Nenhuma tela manda este campo.
  if (parsed.data.membership?.position !== undefined) {
    return NextResponse.json(
      { ok: false, message: POSITION_EDIT_REFUSED_MESSAGE },
      { status: 422 }
    )
  }

  const allowedRankingIds = await getAllowedRankingIds(session)
  const isCollaborator = allowedRankingIds !== null

  const existing = await db.users.findUnique({
    where: { id: userId },
    include: {
      ranking_memberships: {
        select: { id: true, ranking_id: true },
      },
    },
  })
  if (!existing) {
    return NextResponse.json(
      { ok: false, message: "Usuário não encontrado." },
      { status: 404 }
    )
  }

  if (isCollaborator) {
    if (!allowedRankingIds.length) {
      return NextResponse.json(
        { ok: false, message: "Colaborador sem categorias liberadas." },
        { status: 403 }
      )
    }
    if (existing.role === "admin" || existing.role === "collaborator") {
      return NextResponse.json(
        { ok: false, message: "Não é permitido editar este usuário." },
        { status: 403 }
      )
    }
    const hasAllowedMembership = existing.ranking_memberships.some((member) =>
      allowedRankingIds.includes(member.ranking_id)
    )
    if (!hasAllowedMembership) {
      return NextResponse.json(
        { ok: false, message: "Sem permissão para editar este jogador." },
        { status: 403 }
      )
    }
    if (parsed.data.role) {
      return NextResponse.json(
        { ok: false, message: "Colaborador não pode alterar permissão." },
        { status: 403 }
      )
    }
  }

  // A própria senha/e-mail só mudam em Minha conta, que pede a senha atual.
  const isSelf = userId === Number(session.userId)
  const wantsPassword =
    Boolean(parsed.data.password?.trim()) ||
    parsed.data.generate_temporary_password === true
  const requestedEmail = parsed.data.email?.trim().toLowerCase()
  const wantsEmailChange =
    requestedEmail !== undefined && requestedEmail !== existing.email
  if (isSelf && (wantsPassword || wantsEmailChange)) {
    return NextResponse.json(
      {
        ok: false,
        message: "Para alterar sua própria senha ou e-mail, use Minha conta.",
      },
      { status: 400 }
    )
  }

  const updates: Record<string, unknown> = {}
  const playerRankingIds = parsed.data.player_ranking_ids
  const uniquePlayerRankingIds =
    playerRankingIds !== undefined ? Array.from(new Set(playerRankingIds)) : null
  const collaboratorRankingIds = parsed.data.collaborator_ranking_ids
  const uniqueCollaboratorRankings = collaboratorRankingIds
    ? Array.from(new Set(collaboratorRankingIds))
    : null
  const shouldClearCollaboratorAccess =
    session.role === "admin" &&
    parsed.data.role &&
    parsed.data.role !== "collaborator" &&
    existing.role === "collaborator"

  if (uniqueCollaboratorRankings) {
    if (session.role !== "admin") {
      return NextResponse.json(
        { ok: false, message: "Apenas admin pode ajustar colaborador." },
        { status: 403 }
      )
    }
    const nextRole = parsed.data.role ?? existing.role
    if (nextRole !== "collaborator") {
      return NextResponse.json(
        { ok: false, message: "Usuário não é colaborador." },
        { status: 422 }
      )
    }
    if (uniqueCollaboratorRankings.length) {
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
  }

  if (uniquePlayerRankingIds !== null) {
    if (session.role !== "admin") {
      return NextResponse.json(
        { ok: false, message: "Apenas admin pode ajustar categorias do jogador." },
        { status: 403 }
      )
    }
    if (uniquePlayerRankingIds.length === 0) {
      return NextResponse.json(
        { ok: false, message: "Selecione ao menos uma categoria do ranking." },
        { status: 422 }
      )
    }
    const nextRole = parsed.data.role ?? existing.role
    if (nextRole !== "player" && nextRole !== "member") {
      return NextResponse.json(
        { ok: false, message: "Somente jogadores podem ter categorias de ranking." },
        { status: 422 }
      )
    }
    const rankingCount = await db.rankings.count({
      where: { id: { in: uniquePlayerRankingIds } },
    })
    if (rankingCount !== uniquePlayerRankingIds.length) {
      return NextResponse.json(
        { ok: false, message: "Categoria do ranking não encontrada." },
        { status: 404 }
      )
    }
  }

  if (parsed.data.first_name) updates.first_name = parsed.data.first_name.trim()
  if (parsed.data.last_name) updates.last_name = parsed.data.last_name.trim()
  if (parsed.data.nickname !== undefined) {
    const value = parsed.data.nickname?.trim() ?? ""
    updates.nickname = value ? value : null
  }
  if (parsed.data.email) updates.email = parsed.data.email.trim().toLowerCase()
  if (parsed.data.phone !== undefined) {
    const value = parsed.data.phone?.trim() ?? ""
    updates.phone = value ? value : null
  }
  if (parsed.data.birth_date !== undefined) {
    const value = parsed.data.birth_date?.trim() ?? ""
    if (!value) {
      updates.birth_date = null
    } else {
      const parsedDate = new Date(value)
      if (Number.isNaN(parsedDate.getTime())) {
        return NextResponse.json(
          { ok: false, message: "Data de nascimento inválida." },
          { status: 400 }
        )
      }
      updates.birth_date = parsedDate
    }
  }
  // Senha definida pela equipe é provisória: troca obrigatória no próximo
  // acesso e as sessões abertas do jogador caem.
  let temporaryPassword: string | null = null
  if (wantsPassword) {
    if (parsed.data.generate_temporary_password) {
      temporaryPassword = generateTemporaryPassword()
    } else {
      const validation = validateNewPassword(parsed.data.password ?? "")
      if (!validation.ok) {
        return NextResponse.json(
          { ok: false, message: validation.message },
          { status: 400 }
        )
      }
      temporaryPassword = validation.value
    }
    updates.password_hash = await hashPassword(temporaryPassword)
    updates.must_reset_password = true
    updates.sessionToken = null
  }
  if (parsed.data.role) {
    updates.role = parsed.data.role
    // Novo papel exige novo login (o cookie carrega o papel usado no proxy).
    if (parsed.data.role !== existing.role) updates.sessionToken = null
  }
  const revokesSessions = updates.sessionToken === null
  if (parsed.data.avatarUrl !== undefined) {
    updates.avatarUrl = parsed.data.avatarUrl
  }

  const membershipInput = parsed.data.membership
  let membershipUpdates: MembershipUpdate = {}
  const moveToRankingId = membershipInput?.move_to_ranking_id
  const activeInput = parsed.data.active

  if (membershipInput) {
    if (!membershipInput.id && !membershipInput.ranking_id) {
      return NextResponse.json(
        { ok: false, message: "Informe o vínculo a ser atualizado." },
        { status: 400 }
      )
    }
    if (membershipInput.is_blue_point !== undefined) {
      membershipUpdates.is_blue_point = membershipInput.is_blue_point
    }
    if (membershipInput.is_access_challenge !== undefined) {
      membershipUpdates.is_access_challenge = membershipInput.is_access_challenge
    }
    if (membershipInput.is_suspended !== undefined) {
      membershipUpdates.is_suspended = membershipInput.is_suspended
    }
    if (membershipInput.license_position !== undefined) {
      membershipUpdates.license_position = membershipInput.license_position
    }
    if (membershipInput.position !== undefined) {
      membershipUpdates.position = membershipInput.position
    }
    if (membershipInput.clear_return) {
      membershipUpdates.return_mode = null
      membershipUpdates.return_requested_at = null
    }
  }

  if (isCollaborator && membershipInput) {
    if (membershipInput.id) {
      const targetMembership = existing.ranking_memberships.find(
        (member) => member.id === membershipInput.id
      )
      if (!targetMembership) {
        return NextResponse.json(
          { ok: false, message: "Vínculo de ranking não encontrado." },
          { status: 404 }
        )
      }
      if (!allowedRankingIds.includes(targetMembership.ranking_id)) {
        return NextResponse.json(
          { ok: false, message: "Sem permissão para este ranking." },
          { status: 403 }
        )
      }
    }

    if (
      membershipInput.ranking_id &&
      !allowedRankingIds.includes(membershipInput.ranking_id)
    ) {
      return NextResponse.json(
        { ok: false, message: "Sem permissão para este ranking." },
        { status: 403 }
      )
    }

    if (moveToRankingId && !allowedRankingIds.includes(moveToRankingId)) {
      return NextResponse.json(
        { ok: false, message: "Sem permissão para este ranking." },
        { status: 403 }
      )
    }
  }

  // Na troca de categoria o acesso vem da categoria nova (accessOnJoin, abaixo).
  if (membershipInput?.is_access_challenge === true && moveToRankingId === undefined) {
    // R10: acesso de novo so depois de 6 meses sem jogar naquele ranking, e so
    // quando o acesso esta sendo ligado agora (o salvar manda as marcacoes sempre).
    const currentMembership = await db.ranking_memberships.findFirst({
      where: membershipInput.id
        ? { id: membershipInput.id, user_id: userId }
        : { ranking_id: membershipInput.ranking_id, user_id: userId },
      select: { ranking_id: true, is_access_challenge: true },
    })
    const accessRankingId = currentMembership?.ranking_id ?? membershipInput.ranking_id
    const accessReason = accessRankingId
      ? await accessToggleBlockReason({
          rankingId: accessRankingId,
          userId,
          current: Boolean(currentMembership?.is_access_challenge),
          requested: membershipInput.is_access_challenge,
        })
      : null
    if (accessReason) {
      return NextResponse.json({ ok: false, message: accessReason }, { status: 422 })
    }
  }

  if (uniquePlayerRankingIds !== null && membershipInput) {
    return NextResponse.json(
      {
        ok: false,
        message:
          "Não é possível enviar ajuste individual de vínculo e lista de categorias ao mesmo tempo.",
      },
      { status: 400 }
    )
  }

  const hasMembershipIntent = Boolean(membershipInput)
  const actorId = Number(session.userId) || null
  if (
    Object.keys(updates).length === 0 &&
    uniquePlayerRankingIds === null &&
    Object.keys(membershipUpdates).length === 0 &&
    moveToRankingId === undefined &&
    activeInput === undefined &&
    !hasMembershipIntent
  ) {
    return NextResponse.json(
      { ok: false, message: "Nenhuma alteração enviada." },
      { status: 400 }
    )
  }

  const hasSimpleUserUpdateOnly =
    Object.keys(updates).length > 0 &&
    uniquePlayerRankingIds === null &&
    !uniqueCollaboratorRankings &&
    activeInput === undefined &&
    !hasMembershipIntent &&
    Object.keys(membershipUpdates).length === 0 &&
    moveToRankingId === undefined &&
    !shouldClearCollaboratorAccess

  try {
    if (hasSimpleUserUpdateOnly) {
      const updatedUser = await db.$transaction(async (tx) => {
        const before = await readUserState(tx, userId)
        const positionsBefore = await readPositions(tx, [])
        const user = await tx.users.update({
          where: { id: userId },
          data: updates,
          include: {
            ranking_memberships: {
              select: { id: true, ranking_id: true },
            },
          },
        })
        await logUserPatch(tx, {
          actorId: actorId,
          userId,
          before,
          positionsBefore,
          rankingScope: [],
          opts: { tempPassword: wantsPassword, movedFrom: null },
        })
        return user
      })
      // Só depois da escrita efetivada (ver session.ts).
      if (revokesSessions) clearSessionTokenCache(userId)

      return NextResponse.json({
        ok: true,
        data: {
          id: updatedUser.id,
          role: updatedUser.role,
          avatarUrl: updatedUser.avatarUrl ?? null,
          membership: null,
          temporaryPassword,
        },
      })
    }

    const result = await db.$transaction(async (tx) => {
      // B1 (spec 2026-12-04-blocos-6-7): mesma trava da abertura da rodada e da
      // volta marcada pelo jogador, antes de ler o jogador.
      for (const rankingId of categoriesToLock({
        current: existing.ranking_memberships.map((row) => row.ranking_id),
        moveTo: moveToRankingId,
        membershipRanking: membershipInput?.ranking_id,
        playerRankings: uniquePlayerRankingIds,
      })) {
        await lockCategory(tx, rankingId)
      }
      // Registro (spec 2026-12-04-historico-acoes): estado e posições antes.
      const before = await readUserState(tx, userId)
      const rankingScope = Array.from(
        new Set(
          [
            ...before.memberships.map((row) => row.rankingId),
            moveToRankingId,
            membershipInput?.ranking_id,
            ...(uniquePlayerRankingIds ?? []),
          ].filter((value): value is number => typeof value === "number")
        )
      )
      const positionsBefore = await readPositions(tx, rankingScope)
      let movedFromRankingId: number | null = null
      let updatedUser = existing
      if (Object.keys(updates).length > 0) {
        updatedUser = await tx.users.update({
          where: { id: userId },
          data: updates,
          include: {
            ranking_memberships: {
              select: { id: true, ranking_id: true },
            },
          },
        })
      }

      let updatedMembership = null as null | {
        id: number
        ranking_id: number
        is_blue_point: boolean | null
        is_access_challenge: boolean
        is_suspended: boolean | null
        position: number | null
        license_position: number | null
      }
      let removedMembership: { id: number; ranking_id: number } | null = null

      const shouldHandleMembership =
        Boolean(membershipInput) &&
        (Object.keys(membershipUpdates).length > 0 ||
          moveToRankingId !== undefined ||
          (membershipInput?.ranking_id && !membershipInput?.id))

      if (shouldHandleMembership && membershipInput) {
        const membership = await tx.ranking_memberships.findFirst({
          where: {
            user_id: userId,
            ...(membershipInput.id
              ? { id: membershipInput.id }
              : membershipInput.ranking_id
              ? { ranking_id: membershipInput.ranking_id }
              : {}),
          },
        })

        if (!membership) {
          if (membershipInput.ranking_id && !membershipInput.id) {
            const maxPosition = await tx.ranking_memberships.aggregate({
              where: { ranking_id: membershipInput.ranking_id },
              _max: { position: true },
            })
            const nextPosition = (maxPosition._max.position ?? 0) + 1
            const createData: Prisma.ranking_membershipsUncheckedCreateInput = {
              ranking_id: membershipInput.ranking_id,
              user_id: userId,
              position: nextPosition,
            }

            if (membershipUpdates.is_blue_point !== undefined) {
              createData.is_blue_point = membershipUpdates.is_blue_point
            }
            if (membershipUpdates.is_access_challenge !== undefined) {
              createData.is_access_challenge = membershipUpdates.is_access_challenge
            } else {
              // R9/R10: quem entra na categoria ja entra com o desafio de acesso.
              createData.is_access_challenge = await accessOnJoin(
                membershipInput.ranking_id,
                userId,
                tx
              )
            }
            if (membershipUpdates.is_suspended !== undefined) {
              createData.is_suspended = membershipUpdates.is_suspended
            } else if (activeInput !== undefined) {
              createData.is_suspended = !activeInput
            }
            if (membershipUpdates.license_position !== undefined) {
              createData.license_position = membershipUpdates.license_position
            }

            updatedMembership = await tx.ranking_memberships.create({
              data: createData,
              select: membershipResultSelect,
            })
          } else {
            throw new Error("membership_not_found")
          }
        } else {
          if (
            membershipUpdates.is_suspended === true &&
            membershipUpdates.license_position === undefined
          ) {
            membershipUpdates.license_position = membership.position ?? null
          }

          if (moveToRankingId !== undefined) {
            if (membership.ranking_id === moveToRankingId) {
              throw new Error("membership_same_ranking")
            }

            const targetMembership = await tx.ranking_memberships.findFirst({
              where: { ranking_id: moveToRankingId, user_id: userId },
              select: { id: true },
            })

            if (targetMembership && targetMembership.id !== membership.id) {
              throw new Error("membership_target_exists")
            }

            const nextSuspended =
              membershipUpdates.is_suspended !== undefined
                ? Boolean(membershipUpdates.is_suspended)
                : Boolean(membership.is_suspended)

            // R6 (spec 2026-12-04-historico-acoes): quem estava abaixo na
            // categoria antiga sobe 1, como na saída; na nova, entra no fim.
            if (!membership.is_suspended && membership.position && membership.position > 0) {
              await tx.ranking_memberships.updateMany({
                where: {
                  ranking_id: membership.ranking_id,
                  NOT: { is_suspended: true },
                  id: { not: membership.id },
                  position: { gt: membership.position },
                },
                data: { position: { decrement: 1 } },
              })
            }
            const targetMax = await tx.ranking_memberships.aggregate({
              where: { ranking_id: moveToRankingId },
              _max: { position: true },
            })
            movedFromRankingId = membership.ranking_id

            membershipUpdates = {
              ...membershipUpdates,
              ranking_id: moveToRankingId,
              position: (targetMax._max.position ?? 0) + 1,
              is_blue_point: false,
              // R10 (02/12/2026): quem muda de categoria entra na nova como quem
              // e cadastrado: com acesso, se nao jogou nela nos ultimos 6 meses.
              is_access_challenge: await accessOnJoin(moveToRankingId, userId, tx),
              is_suspended: nextSuspended,
              // A volta marcada era para a categoria antiga.
              return_mode: null,
              return_requested_at: null,
            }
          }

          if (Object.keys(membershipUpdates).length > 0) {
            const {
              is_suspended: nextSuspendedFlag,
              license_position: requestedLicensePosition,
              ...remainingMembershipUpdates
            } = membershipUpdates

            if (
              moveToRankingId === undefined &&
              nextSuspendedFlag === true
            ) {
              updatedMembership = await suspendMembership(
                tx,
                membership,
                {
                  licensePosition: requestedLicensePosition,
                  updates: remainingMembershipUpdates,
                }
              )
            } else if (
              moveToRankingId === undefined &&
              nextSuspendedFlag === false &&
              Boolean(membership.is_suspended)
            ) {
              updatedMembership = await reactivateMembership(
                tx,
                membership,
                {
                  updates: remainingMembershipUpdates,
                }
              )
            } else {
              updatedMembership = await tx.ranking_memberships.update({
                where: { id: membership.id },
                data: membershipUpdates,
                select: membershipResultSelect,
              })
            }
          } else {
            updatedMembership = {
              id: membership.id,
              ranking_id: membership.ranking_id,
              is_blue_point: membership.is_blue_point,
              is_access_challenge: membership.is_access_challenge,
              is_suspended: membership.is_suspended,
              position: membership.position,
              license_position: membership.license_position ?? null,
            }
          }
        }
      }

      const removeMembershipIntent = membershipInput?.remove === true
      if (removeMembershipIntent && membershipInput) {
        const removed = await removeRankingMembership(tx, {
          userId,
          membershipId: membershipInput.id,
          rankingId: membershipInput.ranking_id,
        })
        if (!removed) {
          throw new Error("membership_not_found")
        }
        removedMembership = removed
      }

      if (uniquePlayerRankingIds !== null) {
        const currentMemberships = await tx.ranking_memberships.findMany({
          where: { user_id: userId },
          select: { id: true, ranking_id: true, is_suspended: true },
        })

        const currentRankingSet = new Set(
          currentMemberships.map((membership) => membership.ranking_id)
        )
        const desiredRankingSet = new Set(uniquePlayerRankingIds)

        const membershipIdsToDelete = currentMemberships
          .filter((membership) => !desiredRankingSet.has(membership.ranking_id))
          .map((membership) => membership.id)

        // R6: sair pela lista de categorias fecha o buraco, como a saída.
        for (const membershipId of membershipIdsToDelete) {
          await removeRankingMembership(tx, { userId, membershipId })
        }

        const rankingIdsToCreate = uniquePlayerRankingIds.filter(
          (rankingId) => !currentRankingSet.has(rankingId)
        )
        const defaultSuspended =
          activeInput !== undefined
            ? !activeInput
            : currentMemberships.length > 0
            ? currentMemberships.every((membership) =>
                Boolean(membership.is_suspended)
              )
            : false

        for (const rankingId of rankingIdsToCreate) {
          const maxPosition = await tx.ranking_memberships.aggregate({
            where: { ranking_id: rankingId },
            _max: { position: true },
          })
          const nextPosition = (maxPosition._max.position ?? 0) + 1
          await tx.ranking_memberships.create({
            data: {
              ranking_id: rankingId,
              user_id: userId,
              position: nextPosition,
              is_suspended: defaultSuspended,
              // R9/R10: quem entra na categoria ja entra com o desafio de acesso.
              is_access_challenge: await accessOnJoin(rankingId, userId, tx),
            },
          })
        }
      }

      if (activeInput !== undefined) {
        const where: Prisma.ranking_membershipsWhereInput = {
          user_id: userId,
        }
        if (isCollaborator) {
          where.ranking_id = { in: allowedRankingIds }
        }
        const membershipsToToggle = await tx.ranking_memberships.findMany({
          where,
          select: {
            ...membershipResultSelect,
            user_id: true,
          },
          orderBy: [
            { ranking_id: "asc" },
            { license_position: "asc" },
            { position: "asc" },
            { id: "asc" },
          ],
        })

        if (activeInput) {
          const suspendedMemberships = membershipsToToggle.filter((membership) =>
            Boolean(membership.is_suspended)
          )
          for (const membership of suspendedMemberships) {
            await reactivateMembership(tx, membership)
          }
        } else {
          const activeMemberships = membershipsToToggle.filter(
            (membership) => !membership.is_suspended
          )
          for (const membership of activeMemberships) {
            await suspendMembership(tx, membership, {
              licensePosition:
                membership.position ?? membership.license_position ?? null,
            })
          }
        }
      }

      if (uniqueCollaboratorRankings) {
        await tx.collaborator_rankings.deleteMany({
          where: { user_id: userId },
        })
        if (uniqueCollaboratorRankings.length) {
          await tx.collaborator_rankings.createMany({
            data: uniqueCollaboratorRankings.map((rankingId) => ({
              ranking_id: rankingId,
              user_id: userId,
            })),
            skipDuplicates: true,
          })
        }
      }

      if (shouldClearCollaboratorAccess && !uniqueCollaboratorRankings) {
        await tx.collaborator_rankings.deleteMany({
          where: { user_id: userId },
        })
      }

      // Ponto azul dado ou tirado com a rodada aberta, antes do Salvar: grava ou
      // apaga a linha "manual" do registro da rodada (spec 2026-12-04-blocos-6-7, A2).
      const blueChanged = updatedMembership
      if (blueChanged && membershipUpdates.is_blue_point !== undefined && moveToRankingId === undefined) {
        await syncManualBlueRecord(tx, {
          rankingId: blueChanged.ranking_id,
          userId,
          before: Boolean(before.memberships.find((row) => row.rankingId === blueChanged.ranking_id)?.bluePoint),
          after: Boolean(blueChanged.is_blue_point),
        })
      }

      await logUserPatch(tx, {
        actorId,
        userId,
        before,
        positionsBefore,
        rankingScope,
        opts: { tempPassword: wantsPassword, movedFrom: movedFromRankingId, active: activeInput },
      })

      return { updatedUser, updatedMembership, removedMembership }
    })
    // Só depois da transação efetivada (ver session.ts).
    if (revokesSessions) clearSessionTokenCache(userId)

    return NextResponse.json({
      ok: true,
      data: {
        id: result.updatedUser.id,
        role: result.updatedUser.role,
        avatarUrl: result.updatedUser.avatarUrl ?? null,
        membership: result.updatedMembership
          ? {
              ...result.updatedMembership,
              is_blue_point: Boolean(result.updatedMembership.is_blue_point),
              is_access_challenge: Boolean(
                result.updatedMembership.is_access_challenge
              ),
              is_suspended: Boolean(result.updatedMembership.is_suspended),
              license_position: result.updatedMembership.license_position ?? null,
            }
          : null,
        removed: Boolean(result.removedMembership),
        removedMembershipId: result.removedMembership?.id ?? null,
        temporaryPassword,
      },
    })
  } catch (error) {
    if (error instanceof Error && error.message === "membership_not_found") {
      return NextResponse.json(
        { ok: false, message: "Vínculo de ranking não encontrado." },
        { status: 404 }
      )
    }
    if (error instanceof Error && error.message === "membership_target_exists") {
      return NextResponse.json(
        { ok: false, message: "Usuário já está vinculado a este ranking." },
        { status: 409 }
      )
    }
    if (error instanceof Error && error.message === "membership_same_ranking") {
      return NextResponse.json(
        { ok: false, message: "Selecione uma categoria diferente." },
        { status: 422 }
      )
    }

    return NextResponse.json(
      { ok: false, message: "Falha ao atualizar usuário." },
      { status: 500 }
    )
  }
}
