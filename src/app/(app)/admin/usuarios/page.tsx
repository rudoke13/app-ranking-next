"use client"

import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import { Eye, EyeOff } from "lucide-react"

import ActionsMenu from "@/components/admin/ActionsMenu"
import TemporaryPasswordDialog from "@/components/admin/TemporaryPasswordDialog"
import SectionTitle from "@/components/app/SectionTitle"
import { useDialog } from "@/components/app/DialogProvider"
import UserAvatar from "@/components/app/UserAvatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { apiGet, apiPatch, apiPost } from "@/lib/http"
import {
  deleteChallengeConfirm,
  filterAdminUsers,
  pageOf,
  removeMembershipConfirm,
  USER_SITUATIONS,
  type UserSituation,
} from "@/lib/ui/admin-users-list"

const roleLabel = (role: string) =>
  role === "admin"
    ? "Admin"
    : role === "collaborator"
    ? "Colaborador"
    : "Jogador"

const roleValue = (role: string) =>
  role === "admin"
    ? "admin"
    : role === "collaborator"
    ? "collaborator"
    : "player"

const toDateInputValue = (value?: string | null) => {
  if (!value) return ""
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return ""
  return parsed.toISOString().split("T")[0]
}

const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/

// "Masculino Geral · 16º" / "· de licença (saiu em 12º)" (6.6).
const membershipPlace = (membership: Membership) => {
  if (membership.isSuspended) {
    return membership.licensePosition ? `de licença (saiu em ${membership.licensePosition}º)` : "de licença"
  }
  return membership.position ? `${membership.position}º` : "sem posição"
}

type Membership = {
  id: number
  rankingId: number
  rankingName: string
  position: number | null
  licensePosition?: number | null
  // Volta da licença marcada pelo jogador
  returnMode?: string | null
  isBluePoint: boolean
  isAccessChallenge: boolean
  isSuspended: boolean
}

type RankingItem = {
  id: number
  name: string
  slug: string
}

type AdminUser = {
  id: number
  name: string
  firstName: string
  lastName: string
  nickname: string | null
  email: string
  birthDate: string | null
  phone: string | null
  role: string
  avatarUrl: string | null
  memberships: Membership[]
  collaboratorRankings: { id: number; name: string }[]
}

type UsersPayload = {
  users: AdminUser[]
  viewer: {
    id: number
    role: string
    allowedRankingIds: number[] | null
  }
}

type TemporaryPasswordInfo = {
  user: { firstName: string; email: string; phone: string | null }
  password: string
}

type ChallengeLockSummary = {
  id: number
  status: "scheduled" | "accepted" | "completed" | "cancelled" | "declined"
  scheduled_for: string
  played_at: string | null
  challenger_id: number
  challenger_name: string
  challenged_id: number
  challenged_name: string
  is_user_challenger: boolean
  is_user_challenged: boolean
}

type ChallengeLockInspectData = {
  user_id: number
  ranking_id: number
  month: string
  round_label: string
  blocked: boolean
  pending_count: number
  completed_count: number
  blockers: ChallengeLockSummary[]
}

type ChallengeLockActionData = {
  action: "cancel_pending" | "delete_challenge"
  user_id: number
  ranking_id: number
  month: string
  round_label?: string
  affected?: number
  challenge_ids?: number[]
  deleted_challenge_id?: number
}

export default function AdminUsuariosPage() {
  const dialog = useDialog()
  const [users, setUsers] = useState<AdminUser[]>([])
  const [rankings, setRankings] = useState<RankingItem[]>([])
  const [viewerRole, setViewerRole] = useState<string>("player")
  const [viewerId, setViewerId] = useState<number | null>(null)
  const [temporaryPasswordInfo, setTemporaryPasswordInfo] =
    useState<TemporaryPasswordInfo | null>(null)
  const [generatingPassword, setGeneratingPassword] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [editingId, setEditingId] = useState<number | null>(null)
  const [draft, setDraft] = useState<{
    firstName: string
    lastName: string
    nickname: string
    email: string
    birthDate: string
    phone: string
    role: string
    status: "active" | "inactive"
    password: string
    passwordConfirm: string
    rankingId: string
    rankingIds: string[]
    collaboratorRankingIds: string[]
  } | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [createDraft, setCreateDraft] = useState({
    firstName: "",
    lastName: "",
    nickname: "",
    email: "",
    birthDate: "",
    phone: "",
    role: "player",
    rankingId: "",
    rankingIds: [] as string[],
    collaboratorRankingIds: [] as string[],
    password: "",
    passwordConfirm: "",
  })
  const [createError, setCreateError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [showCreatePassword, setShowCreatePassword] = useState(false)
  const [showCreatePasswordConfirm, setShowCreatePasswordConfirm] =
    useState(false)
  const [showEditPassword, setShowEditPassword] = useState(false)
  const [showEditPasswordConfirm, setShowEditPasswordConfirm] = useState(false)
  const [editingHasMembership, setEditingHasMembership] = useState<boolean | null>(
    null
  )
  const [draftStatusInitial, setDraftStatusInitial] = useState<
    "active" | "inactive" | null
  >(null)
  const [saving, setSaving] = useState(false)
  // Filtros e páginas da lista (6.6).
  const [rankingFilter, setRankingFilter] = useState("all")
  const [situation, setSituation] = useState<UserSituation>("todos")
  const [page, setPage] = useState(1)
  // "Alterar categoria" abre um diálogo com a lista de categorias.
  const [moveTarget, setMoveTarget] = useState<{
    userId: number
    userName: string
    membership: Membership
  } | null>(null)
  const [moveRankingId, setMoveRankingId] = useState("")
  // Ferramentas (recolhida, no fim): jogador e categoria escolhidos.
  const [toolsOpen, setToolsOpen] = useState(false)
  const [toolUserId, setToolUserId] = useState("")
  const [toolMembershipId, setToolMembershipId] = useState("")
  // Pedidos de saída pendentes, no botão "Notificações" (6.8).
  const [pendingRemovals, setPendingRemovals] = useState(0)
  const [adminLockActionKey, setAdminLockActionKey] = useState<string | null>(
    null
  )

  const loadUsers = async () => {
    setLoading(true)
    setLoadError(null)
    const [usersResponse, rankingsResponse, notificationsResponse] = await Promise.all([
      apiGet<UsersPayload>("/api/admin/users"),
      apiGet<RankingItem[]>("/api/rankings"),
      apiGet<{ pendingRemovals?: number }>("/api/notifications", { fresh: true }),
    ])
    setPendingRemovals(notificationsResponse.ok ? (notificationsResponse.data.pendingRemovals ?? 0) : 0)
    if (!usersResponse.ok) {
      setLoadError(usersResponse.message)
      setLoading(false)
      return
    }

    setUsers(usersResponse.data.users)
    setViewerRole(usersResponse.data.viewer.role)
    setViewerId(usersResponse.data.viewer.id ?? null)
    if (rankingsResponse.ok) {
      const nextRankings = rankingsResponse.data
      if (
        usersResponse.data.viewer.role === "collaborator" &&
        usersResponse.data.viewer.allowedRankingIds
      ) {
        setRankings(
          nextRankings.filter((ranking) =>
            usersResponse.data.viewer.allowedRankingIds?.includes(ranking.id)
          )
        )
      } else {
        setRankings(nextRankings)
      }
    }
    setLoading(false)
  }

  useEffect(() => {
    loadUsers()
  }, [])

  const filteredUsers = useMemo(
    () =>
      filterAdminUsers(users, {
        query: search,
        rankingId: rankingFilter === "all" ? null : Number(rankingFilter),
        situation,
      }),
    [search, rankingFilter, situation, users]
  )
  const paged = useMemo(() => pageOf(filteredUsers, page), [filteredUsers, page])

  const toolUsers = useMemo(
    () =>
      users
        .filter((user) => user.memberships.length > 0)
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    [users]
  )
  const toolUser = users.find((user) => String(user.id) === toolUserId)
  const toolMembership =
    toolUser?.memberships.find((membership) => String(membership.id) === toolMembershipId) ??
    (toolUser?.memberships.length === 1 ? toolUser.memberships[0] : undefined)

  const startEdit = (user: AdminUser) => {
    const isActive = user.memberships.some((membership) => !membership.isSuspended)
    const statusValue: "active" | "inactive" = isActive ? "active" : "inactive"
    setEditingId(user.id)
    setShowEditPassword(false)
    setShowEditPasswordConfirm(false)
    setEditingHasMembership(user.memberships.length > 0)
    setDraft({
      firstName: user.firstName,
      lastName: user.lastName,
      nickname: user.nickname ?? "",
      email: user.email,
      birthDate: toDateInputValue(user.birthDate),
      phone: user.phone ?? "",
      role: roleValue(user.role),
      status: statusValue,
      password: "",
      passwordConfirm: "",
      rankingId: user.memberships[0]?.rankingId
        ? String(user.memberships[0].rankingId)
        : "",
      rankingIds: user.memberships.map((membership) =>
        String(membership.rankingId)
      ),
      collaboratorRankingIds: user.collaboratorRankings.map((entry) =>
        String(entry.id)
      ),
    })
    setDraftStatusInitial(statusValue)
  }

  const openCreate = () => {
    setShowCreate(true)
    setCreateError(null)
    setCreateDraft({
      firstName: "",
      lastName: "",
      nickname: "",
      email: "",
      birthDate: "",
      phone: "",
      role: "player",
      rankingId: "",
      rankingIds: [],
      collaboratorRankingIds: [],
      password: "",
      passwordConfirm: "",
    })
    setEditingId(null)
    setDraft(null)
  }

  const closeCreate = () => {
    setShowCreate(false)
    setCreateError(null)
  }

  const handleCreate = async () => {
    const firstName = createDraft.firstName.trim()
    const lastName = createDraft.lastName.trim()
    const email = createDraft.email.trim()
    const rankingId = createDraft.rankingId
    const rankingIds = createDraft.rankingIds
    const collaboratorRankingIds = createDraft.collaboratorRankingIds
    const password = createDraft.password.trim()
    const passwordConfirm = createDraft.passwordConfirm.trim()

    if (createDraft.role === "player" || createDraft.role === "member") {
      if (viewerRole === "admin") {
        if (rankingIds.length === 0) {
          setCreateError("Selecione ao menos uma categoria do ranking.")
          return
        }
      } else if (!rankingId) {
        setCreateError("Selecione a categoria do ranking.")
        return
      }
    }

    if (createDraft.role === "collaborator" && collaboratorRankingIds.length === 0) {
      setCreateError("Selecione ao menos uma categoria para o colaborador.")
      return
    }

    if (!firstName || !lastName || !email) {
      setCreateError("Preencha nome, sobrenome e email.")
      return
    }

    if (password || passwordConfirm) {
      if (password !== passwordConfirm) {
        setCreateError("Senha e confirmação não conferem.")
        return
      }
    }

    setCreating(true)
    setCreateError(null)

    const response = await apiPost<{ temporaryPassword?: string }>("/api/admin/users", {
      first_name: firstName,
      last_name: lastName,
      nickname: createDraft.nickname.trim() || null,
      email,
      birth_date: createDraft.birthDate.trim() || null,
      phone: createDraft.phone.trim() || null,
      role: createDraft.role,
      ranking_id: rankingId ? Number(rankingId) : undefined,
      ranking_ids:
        viewerRole === "admin" &&
        (createDraft.role === "player" || createDraft.role === "member")
          ? rankingIds.map((id) => Number(id))
          : undefined,
      collaborator_ranking_ids:
        createDraft.role === "collaborator"
          ? collaboratorRankingIds.map((id) => Number(id))
          : undefined,
      password: password || undefined,
    })

    if (!response.ok) {
      setCreateError(response.message)
      setCreating(false)
      return
    }

    setCreating(false)
    setShowCreate(false)
    if (response.data?.temporaryPassword) {
      setTemporaryPasswordInfo({
        user: {
          firstName,
          email: email.toLowerCase(),
          phone: createDraft.phone.trim() || null,
        },
        password: response.data.temporaryPassword,
      })
    }
    setCreateDraft({
      firstName: "",
      lastName: "",
      nickname: "",
      email: "",
      birthDate: "",
      phone: "",
      role: "player",
      rankingId: "",
      rankingIds: [],
      collaboratorRankingIds: [],
      password: "",
      passwordConfirm: "",
    })
    loadUsers()
  }

  const handleSave = async () => {
    if (!editingId || !draft) return
    setSaving(true)
    setActionError(null)

    const password = draft.password.trim()
    const passwordConfirm = draft.passwordConfirm.trim()

    if (password || passwordConfirm) {
      if (password !== passwordConfirm) {
        setActionError("Senha e confirmação não conferem.")
        setSaving(false)
        return
      }
    }

    const isPlayerOrMember = draft.role === "player" || draft.role === "member"

    if (isPlayerOrMember) {
      if (viewerRole === "admin") {
        if (draft.rankingIds.length === 0) {
          setActionError("Selecione ao menos uma categoria do ranking.")
          setSaving(false)
          return
        }
      } else if (
        editingHasMembership === false &&
        draft.status === "active" &&
        !draft.rankingId
      ) {
        setActionError("Selecione a categoria do ranking para ativar o jogador.")
        setSaving(false)
        return
      }
    }

    if (
      viewerRole === "admin" &&
      draft.role === "collaborator" &&
      draft.collaboratorRankingIds.length === 0
    ) {
      setActionError("Selecione ao menos uma categoria para o colaborador.")
      setSaving(false)
      return
    }

    const currentUser = users.find((entry) => entry.id === editingId)
    if (!currentUser) {
      setActionError("Usuário não encontrado para atualização.")
      setSaving(false)
      return
    }

    const payload: Record<string, unknown> = {}
    const normalize = (value: string) => value.trim()
    const normalizeNullable = (value: string) => {
      const trimmed = value.trim()
      return trimmed.length > 0 ? trimmed : null
    }
    const equalNumberSets = (left: number[], right: number[]) => {
      if (left.length !== right.length) return false
      return left.every((value, index) => value === right[index])
    }

    const nextFirstName = normalize(draft.firstName)
    const nextLastName = normalize(draft.lastName)
    const nextNickname = normalizeNullable(draft.nickname)
    const nextEmail = normalize(draft.email).toLowerCase()
    const nextBirthDate = normalizeNullable(draft.birthDate)
    const nextPhone = normalizeNullable(draft.phone)

    if (nextFirstName !== currentUser.firstName) payload.first_name = nextFirstName
    if (nextLastName !== currentUser.lastName) payload.last_name = nextLastName
    if ((currentUser.nickname ?? null) !== nextNickname) {
      payload.nickname = nextNickname
    }
    const editingSelf = currentUser.id === viewerId
    if (!editingSelf && currentUser.email.toLowerCase() !== nextEmail) {
      payload.email = nextEmail
    }
    const currentBirthDate = currentUser.birthDate
      ? toDateInputValue(currentUser.birthDate)
      : null
    if (currentBirthDate !== nextBirthDate) {
      payload.birth_date = nextBirthDate
    }
    if ((currentUser.phone ?? null) !== nextPhone) payload.phone = nextPhone

    if (viewerRole === "admin") {
      if (roleValue(currentUser.role) !== draft.role) {
        payload.role = draft.role
      }
      if (draft.role === "collaborator") {
        const nextCollaboratorRankingIds = Array.from(
          new Set(
            draft.collaboratorRankingIds
              .map((id) => Number(id))
              .filter((id) => Number.isFinite(id))
          )
        ).sort((a, b) => a - b)
        const currentCollaboratorRankingIds = currentUser.collaboratorRankings
          .map((entry) => entry.id)
          .sort((a, b) => a - b)
        if (
          !equalNumberSets(nextCollaboratorRankingIds, currentCollaboratorRankingIds)
        ) {
          payload.collaborator_ranking_ids = nextCollaboratorRankingIds
        }
      } else if (isPlayerOrMember) {
        const nextPlayerRankingIds = Array.from(
          new Set(
            draft.rankingIds
              .map((id) => Number(id))
              .filter((id) => Number.isFinite(id))
          )
        ).sort((a, b) => a - b)
        const currentPlayerRankingIds = currentUser.memberships
          .map((membership) => membership.rankingId)
          .sort((a, b) => a - b)
        if (!equalNumberSets(nextPlayerRankingIds, currentPlayerRankingIds)) {
          payload.player_ranking_ids = nextPlayerRankingIds
        }
      }
    }

    if (password && !editingSelf) {
      payload.password = password
    }

    if (viewerRole !== "admin" && editingHasMembership === false && draft.rankingId) {
      payload.membership = {
        ranking_id: Number(draft.rankingId),
        is_suspended: draft.status === "inactive",
      }
    }

    if (draftStatusInitial && draft.status !== draftStatusInitial) {
      payload.active = draft.status === "active"
    }

    if (Object.keys(payload).length === 0) {
      setActionError("Nenhuma alteração para salvar.")
      setSaving(false)
      return
    }

    const response = await apiPatch<{ temporaryPassword?: string | null }>(
      `/api/admin/users/${editingId}`,
      payload
    )

    if (!response.ok) {
      setActionError(response.message)
      setSaving(false)
      return
    }

    if (response.data?.temporaryPassword) {
      setTemporaryPasswordInfo({
        user: { firstName: nextFirstName, email: nextEmail, phone: nextPhone },
        password: response.data.temporaryPassword,
      })
    }

    setEditingId(null)
    setDraft(null)
    setEditingHasMembership(null)
    setDraftStatusInitial(null)
    setSaving(false)
    loadUsers()
  }

  const handleGenerateTemporaryPassword = async () => {
    if (!editingId) return
    const target = users.find((entry) => entry.id === editingId)
    if (!target) return
    const confirmed = await dialog.confirm({
      title: "Gerar senha provisória?",
      description: `A senha atual de ${target.firstName} deixa de valer e a pessoa sai do app. No próximo acesso ela entra com a provisória e cria a própria senha.`,
      confirmLabel: "Gerar",
    })
    if (!confirmed) return

    setGeneratingPassword(true)
    setActionError(null)
    const response = await apiPatch<{ temporaryPassword?: string | null }>(
      `/api/admin/users/${target.id}`,
      { generate_temporary_password: true }
    )
    setGeneratingPassword(false)
    if (!response.ok) {
      setActionError(response.message)
      return
    }
    if (response.data?.temporaryPassword) {
      setTemporaryPasswordInfo({
        user: { firstName: target.firstName, email: target.email, phone: target.phone },
        password: response.data.temporaryPassword,
      })
    }
  }

  const handleToggleMembership = async (
    userId: number,
    membership: Membership,
    field: "is_blue_point" | "is_access_challenge" | "is_suspended",
    value: boolean
  ) => {
    if (field === "is_suspended" && value) {
      const defaultPosition =
        membership.position ?? membership.licensePosition ?? null
      const input = await dialog.prompt({
        title: "Colocar em licença",
        description: "Informe a posição que o jogador saiu para a licença.",
        defaultValue: defaultPosition ? String(defaultPosition) : "",
        placeholder: "Ex.: 12",
        inputMode: "numeric",
        confirmLabel: "Confirmar",
        validate: (value) => {
          const parsedValue = Number(value)
          return Number.isFinite(parsedValue) && parsedValue >= 1
            ? null
            : "Posição de licença inválida."
        },
      })
      if (input === null) {
        return
      }
      const parsed = Number(input)
      setSaving(true)
      setActionError(null)
      const response = await apiPatch(`/api/admin/users/${userId}`, {
        membership: {
          id: membership.id,
          is_suspended: true,
          license_position: parsed,
        },
      })

      if (!response.ok) {
        setActionError(response.message)
        setSaving(false)
        return
      }

      setSaving(false)
      loadUsers()
      return
    }

    setSaving(true)
    setActionError(null)
    const response = await apiPatch(`/api/admin/users/${userId}`, {
      membership: {
        id: membership.id,
        [field]: value,
      },
    })

    if (!response.ok) {
      setActionError(response.message)
      setSaving(false)
      return
    }

    setSaving(false)
    loadUsers()
  }

  const handleMoveMembership = async (
    userId: number,
    membershipId: number,
    targetRankingId: number
  ) => {
    setSaving(true)
    setActionError(null)
    const response = await apiPatch(`/api/admin/users/${userId}`, {
      membership: {
        id: membershipId,
        move_to_ranking_id: targetRankingId,
      },
    })

    if (!response.ok) {
      setActionError(response.message)
      setSaving(false)
      return
    }

    setSaving(false)
    loadUsers()
  }

  // Volta da licença (revisão final, opção A do usuário): a equipe desfaz a
  // volta marcada pelo jogador; ele continua de licença e pode marcar de novo.
  const handleClearReturn = async (
    userId: number,
    userName: string,
    membership: Membership
  ) => {
    const confirmed = await dialog.confirm({
      title: "Desfazer a volta marcada?",
      description: `Desfazer a volta marcada de ${userName} em "${membership.rankingName}"? Ele continua de licença e pode marcar a volta de novo.`,
      confirmLabel: "Desfazer volta",
    })
    if (!confirmed) return

    setSaving(true)
    setActionError(null)
    const response = await apiPatch(`/api/admin/users/${userId}`, {
      membership: {
        id: membership.id,
        clear_return: true,
      },
    })

    if (!response.ok) {
      setActionError(response.message)
      setSaving(false)
      return
    }

    setSaving(false)
    loadUsers()
  }

  const handleRemoveMembership = async (
    userId: number,
    userName: string,
    membership: Membership
  ) => {
    const confirmed = await dialog.confirm({
      ...removeMembershipConfirm(
        userName,
        membership.rankingName,
        Boolean(membership.position && membership.position > 0)
      ),
      confirmLabel: "Remover",
      destructive: true,
    })
    if (!confirmed) return

    setSaving(true)
    setActionError(null)
    const response = await apiPatch(`/api/admin/users/${userId}`, {
      membership: {
        id: membership.id,
        remove: true,
      },
    })

    if (!response.ok) {
      setActionError(response.message)
      setSaving(false)
      return
    }

    setSaving(false)
    loadUsers()
  }

  const getCurrentMonthKey = () => {
    const now = new Date()
    const year = now.getFullYear()
    const month = String(now.getMonth() + 1).padStart(2, "0")
    return `${year}-${month}`
  }

  const promptMonthKey = async () => {
    const suggested = getCurrentMonthKey()
    const rawValue = await dialog.prompt({
      title: "Mês de referência",
      description: "Use o formato YYYY-MM. Ex.: 2026-03.",
      defaultValue: suggested,
      placeholder: "2026-03",
      validate: (value) => {
        const month = value || suggested
        return monthPattern.test(month)
          ? null
          : "Mês inválido. Use o formato YYYY-MM."
      },
    })
    if (rawValue === null) return null
    return rawValue || suggested
  }

  // Rodada aberta da categoria; sem rodada aberta, a última (a rota decide).
  const inspectChallengeLocks = async (userId: number, membership: Membership) => {
    const actionKey = `inspect-${userId}-${membership.id}`
    setAdminLockActionKey(actionKey)
    setActionError(null)

    const params = new URLSearchParams({
      ranking_id: String(membership.rankingId),
    })

    const response = await apiGet<ChallengeLockInspectData>(
      `/api/admin/users/${userId}/challenge-lock?${params.toString()}`,
      { fresh: true }
    )

    setAdminLockActionKey(null)

    if (!response.ok) {
      setActionError(response.message)
      return
    }

    const data = response.data
    const preview = data.blockers
      .slice(0, 8)
      .map((blocker) => {
        const userPerspective = blocker.is_user_challenger
          ? "desafiante"
          : blocker.is_user_challenged
          ? "desafiado"
          : "-"
        return `#${blocker.id} | ${blocker.status} | ${userPerspective} | ${blocker.challenger_name} x ${blocker.challenged_name}`
      })
      .join("\n")

    const summary = [
      `Ranking: ${membership.rankingName}`,
      `Rodada: ${data.round_label}`,
      `Bloqueado: ${data.blocked ? "Sim" : "Não"}`,
      `Pendentes: ${data.pending_count}`,
      `Concluídos: ${data.completed_count}`,
      `Total de bloqueios: ${data.blockers.length}`,
      preview ? `\nDesafios:\n${preview}` : "\nNenhum desafio bloqueando.",
    ].join("\n")

    await dialog.alert({
      title: "Bloqueios do jogador",
      description: (
        <span className="block whitespace-pre-line font-mono text-xs">
          {summary}
        </span>
      ),
    })
  }

  const unlockPendingChallenges = async (userId: number, membership: Membership) => {
    const confirmed = await dialog.confirm({
      title: "Destravar pendentes?",
      description: `Cancelar os desafios pendentes deste jogador em "${membership.rankingName}", na rodada aberta (ou na última rodada, se nenhuma estiver aberta)?`,
      confirmLabel: "Destravar",
    })
    if (!confirmed) return

    const actionKey = `unlock-${userId}-${membership.id}`
    setAdminLockActionKey(actionKey)
    setActionError(null)

    const response = await apiPost<ChallengeLockActionData>(
      `/api/admin/users/${userId}/challenge-lock`,
      {
        action: "cancel_pending",
        ranking_id: membership.rankingId,
      }
    )

    setAdminLockActionKey(null)

    if (!response.ok) {
      setActionError(response.message)
      return
    }

    const affected = response.data.affected ?? 0
    const ids = response.data.challenge_ids ?? []
    await dialog.alert({
      title: "Destrave concluído",
      description:
        affected > 0
          ? `${response.data.round_label ?? response.data.month}: desafios cancelados: ${affected}. IDs: ${ids.join(", ")}`
          : `${response.data.round_label ?? response.data.month}: nenhum desafio pendente encontrado para destravar.`,
    })
    loadUsers()
  }

  const deleteBlockingChallenge = async (
    userId: number,
    userName: string,
    membership: Membership
  ) => {
    const month = await promptMonthKey()
    if (!month) return

    const challengeRaw = await dialog.prompt({
      title: "Excluir desafio",
      description: "Informe o ID do desafio que deseja EXCLUIR.",
      placeholder: "Ex.: 1234",
      inputMode: "numeric",
      confirmLabel: "Continuar",
      validate: (value) => {
        const parsedValue = Number(value)
        return Number.isFinite(parsedValue) && parsedValue > 0
          ? null
          : "ID do desafio inválido."
      },
    })
    if (challengeRaw === null) return
    const challengeId = Number(challengeRaw)

    const confirmed = await dialog.confirm({
      ...deleteChallengeConfirm(userName, membership.rankingName, challengeId),
      confirmLabel: "Excluir",
      destructive: true,
    })
    if (!confirmed) return

    const actionKey = `delete-${userId}-${membership.id}`
    setAdminLockActionKey(actionKey)
    setActionError(null)

    const response = await apiPost<ChallengeLockActionData>(
      `/api/admin/users/${userId}/challenge-lock`,
      {
        action: "delete_challenge",
        ranking_id: membership.rankingId,
        month,
        challenge_id: challengeId,
      }
    )

    setAdminLockActionKey(null)

    if (!response.ok) {
      setActionError(response.message)
      return
    }

    await dialog.alert({
      title: "Desafio removido",
      description: `Desafio #${response.data.deleted_challenge_id ?? challengeId} removido com sucesso.`,
    })
    loadUsers()
  }

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Administração de usuários"
        subtitle="Gerencie acessos e permissões"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline">
              <Link href="/admin/rodadas">Rodadas</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/admin/historico">Histórico de ações</Link>
            </Button>
            {viewerRole === "admin" ? (
              <Button asChild variant="outline">
                <Link href="/admin/notificacoes">
                  Notificações
                  {pendingRemovals > 0 ? (
                    <span
                      className="ml-1 rounded-full bg-destructive px-1.5 text-[10px] font-semibold leading-4 text-white"
                      aria-label={`${pendingRemovals} pendentes`}
                    >
                      {pendingRemovals}
                    </span>
                  ) : null}
                </Link>
              </Button>
            ) : null}
            {viewerRole === "admin" ? (
              <Button asChild variant="outline">
                <Link href="/admin/ponto-azul">Ponto azul</Link>
              </Button>
            ) : null}
            {viewerRole === "admin" ? (
              <Button asChild variant="outline">
                <Link href="/admin/configuracoes">Configurações</Link>
              </Button>
            ) : null}
            <Button onClick={showCreate ? closeCreate : openCreate}>
              {showCreate ? "Fechar cadastro" : "Novo usuário"}
            </Button>
          </div>
        }
      />

      {showCreate ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Cadastrar usuário</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {createError ? (
              <p className="text-sm text-destructive">{createError}</p>
            ) : null}
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-2">
                <Label>Nome</Label>
                <Input
                  value={createDraft.firstName}
                  onChange={(event) =>
                    setCreateDraft((current) => ({
                      ...current,
                      firstName: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>Sobrenome</Label>
                <Input
                  value={createDraft.lastName}
                  onChange={(event) =>
                    setCreateDraft((current) => ({
                      ...current,
                      lastName: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>Apelido</Label>
                <Input
                  value={createDraft.nickname}
                  onChange={(event) =>
                    setCreateDraft((current) => ({
                      ...current,
                      nickname: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>E-mail</Label>
                <Input
                  type="email"
                  value={createDraft.email}
                  onChange={(event) =>
                    setCreateDraft((current) => ({
                      ...current,
                      email: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>Celular</Label>
                <Input
                  type="tel"
                  value={createDraft.phone}
                  onChange={(event) =>
                    setCreateDraft((current) => ({
                      ...current,
                      phone: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>Data de nascimento</Label>
                <Input
                  type="date"
                  value={createDraft.birthDate}
                  onChange={(event) =>
                    setCreateDraft((current) => ({
                      ...current,
                      birthDate: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>Permissão</Label>
                <Select
                  value={createDraft.role}
                  onValueChange={(value) =>
                    setCreateDraft((current) => ({ ...current, role: value }))
                  }
                  disabled={viewerRole !== "admin"}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {viewerRole === "admin" ? (
                      <>
                        <SelectItem value="admin">Admin</SelectItem>
                        <SelectItem value="collaborator">Colaborador</SelectItem>
                        <SelectItem value="player">Jogador</SelectItem>
                      </>
                    ) : (
                      <SelectItem value="player">Jogador</SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>
              {createDraft.role === "player" || createDraft.role === "member" ? (
                viewerRole === "admin" ? (
                  <div className="space-y-2 md:col-span-2">
                    <Label>Categorias do ranking</Label>
                    <div className="flex flex-wrap gap-2">
                      {rankings.map((ranking) => {
                        const value = String(ranking.id)
                        const selected = createDraft.rankingIds.includes(value)
                        return (
                          <label
                            key={ranking.id}
                            className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
                          >
                            <input
                              type="checkbox"
                              checked={selected}
                              onChange={() =>
                                setCreateDraft((current) => ({
                                  ...current,
                                  rankingIds: selected
                                    ? current.rankingIds.filter(
                                        (item) => item !== value
                                      )
                                    : [...current.rankingIds, value],
                                }))
                              }
                            />
                            <span>{ranking.name}</span>
                          </label>
                        )
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <Label>Categoria do ranking</Label>
                    <Select
                      value={createDraft.rankingId}
                      onValueChange={(value) =>
                        setCreateDraft((current) => ({
                          ...current,
                          rankingId: value,
                        }))
                      }
                      disabled={rankings.length === 0}
                    >
                      <SelectTrigger>
                        <SelectValue
                          placeholder={
                            rankings.length === 0 ? "Carregando..." : "Selecione"
                          }
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {rankings.map((ranking) => (
                          <SelectItem key={ranking.id} value={String(ranking.id)}>
                            {ranking.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )
              ) : null}
              {viewerRole === "admin" && createDraft.role === "collaborator" ? (
                <div className="space-y-2 md:col-span-2">
                  <Label>Categorias permitidas</Label>
                  <div className="flex flex-wrap gap-2">
                    {rankings.map((ranking) => {
                      const value = String(ranking.id)
                      const selected =
                        createDraft.collaboratorRankingIds.includes(value)
                      return (
                        <label
                          key={ranking.id}
                          className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
                        >
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() =>
                              setCreateDraft((current) => ({
                                ...current,
                                collaboratorRankingIds: selected
                                  ? current.collaboratorRankingIds.filter(
                                      (item) => item !== value
                                    )
                                  : [...current.collaboratorRankingIds, value],
                              }))
                            }
                          />
                          <span>{ranking.name}</span>
                        </label>
                      )
                    })}
                  </div>
                </div>
              ) : null}
              <div className="space-y-2">
                <Label>Senha inicial</Label>
                <div className="relative">
                  <Input
                    type={showCreatePassword ? "text" : "password"}
                    value={createDraft.password}
                    onChange={(event) =>
                      setCreateDraft((current) => ({
                        ...current,
                        password: event.target.value,
                      }))
                    }
                    placeholder="Deixe em branco para gerar"
                    className="pr-12"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    onClick={() => setShowCreatePassword((prev) => !prev)}
                    aria-label={
                      showCreatePassword ? "Ocultar senha" : "Mostrar senha"
                    }
                  >
                    {showCreatePassword ? (
                      <EyeOff className="size-4" />
                    ) : (
                      <Eye className="size-4" />
                    )}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Se deixar em branco, o sistema gera uma senha provisória.
                </p>
              </div>
              <div className="space-y-2">
                <Label>Confirmar senha</Label>
                <div className="relative">
                  <Input
                    type={showCreatePasswordConfirm ? "text" : "password"}
                    value={createDraft.passwordConfirm}
                    onChange={(event) =>
                      setCreateDraft((current) => ({
                        ...current,
                        passwordConfirm: event.target.value,
                      }))
                    }
                    placeholder="Digite novamente"
                    className="pr-12"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    onClick={() =>
                      setShowCreatePasswordConfirm((prev) => !prev)
                    }
                    aria-label={
                      showCreatePasswordConfirm
                        ? "Ocultar senha"
                        : "Mostrar senha"
                    }
                  >
                    {showCreatePasswordConfirm ? (
                      <EyeOff className="size-4" />
                    ) : (
                      <Eye className="size-4" />
                    )}
                  </Button>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button onClick={handleCreate} disabled={creating}>
                {creating ? "Salvando..." : "Cadastrar"}
              </Button>
              <Button variant="ghost" onClick={closeCreate} disabled={creating}>
                Cancelar
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {loading ? (
        <Card>
          <CardContent className="space-y-4 py-6">
            {Array.from({ length: 3 }).map((_, index) => (
              <Skeleton key={`user-skeleton-${index}`} className="h-24" />
            ))}
          </CardContent>
        </Card>
      ) : loadError ? (
        <Card>
          <CardContent className="py-6 text-sm text-destructive">
            {loadError}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="text-base">Usuários cadastrados</CardTitle>
            </div>
            <div className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr]">
              <div>
                <Label htmlFor="user-search" className="sr-only">
                  Buscar por nome
                </Label>
                <Input
                  id="user-search"
                  placeholder="Buscar por nome ou email"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value)
                    setPage(1)
                  }}
                />
              </div>
              <div>
                <Label htmlFor="user-ranking-filter" className="sr-only">
                  Categoria
                </Label>
                <Select
                  value={rankingFilter}
                  onValueChange={(value) => {
                    setRankingFilter(value)
                    setPage(1)
                  }}
                >
                  <SelectTrigger id="user-ranking-filter" className="w-full">
                    <SelectValue placeholder="Categoria" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todas as categorias</SelectItem>
                    {rankings.map((ranking) => (
                      <SelectItem key={ranking.id} value={String(ranking.id)}>
                        {ranking.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="user-situation-filter" className="sr-only">
                  Situação
                </Label>
                <Select
                  value={situation}
                  onValueChange={(value) => {
                    setSituation(value as UserSituation)
                    setPage(1)
                  }}
                >
                  <SelectTrigger id="user-situation-filter" className="w-full">
                    <SelectValue placeholder="Situação" />
                  </SelectTrigger>
                  <SelectContent>
                    {USER_SITUATIONS.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {actionError ? (
              <p className="text-sm text-destructive">{actionError}</p>
            ) : null}
            {paged.items.length ? (
              paged.items.map((user) => {
                const isActive = user.memberships.some(
                  (membership) => !membership.isSuspended
                )

                return (
                  <div
                    key={user.id}
                    className="flex flex-col gap-4 rounded-lg border bg-muted/40 p-4"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-center gap-3">
                        <UserAvatar name={user.name} src={user.avatarUrl} size={40} />
                        <div>
                          <p className="text-sm font-semibold text-foreground">
                            {user.name}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {user.email}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant="outline"
                          className={
                            user.role === "admin" || user.role === "collaborator"
                              ? "border-primary/30 bg-primary/10 text-primary"
                              : "border-border bg-muted text-muted-foreground"
                          }
                        >
                          {roleLabel(user.role)}
                        </Badge>
                        <Badge variant={isActive ? "secondary" : "outline"}>
                          {isActive ? "Ativo" : "Inativo"}
                        </Badge>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => startEdit(user)}
                        >
                          Editar
                        </Button>
                      </div>
                    </div>

                  {editingId === user.id && draft ? (
                    <div className="grid gap-3 rounded-lg border bg-background/60 p-3 md:grid-cols-2">
                      <div className="space-y-2">
                        <Label>Nome</Label>
                        <Input
                          value={draft.firstName}
                          onChange={(event) =>
                            setDraft((current) =>
                              current
                                ? { ...current, firstName: event.target.value }
                                : current
                            )
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Sobrenome</Label>
                        <Input
                          value={draft.lastName}
                          onChange={(event) =>
                            setDraft((current) =>
                              current
                                ? { ...current, lastName: event.target.value }
                                : current
                            )
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Apelido</Label>
                        <Input
                          value={draft.nickname}
                          onChange={(event) =>
                            setDraft((current) =>
                              current
                                ? { ...current, nickname: event.target.value }
                                : current
                            )
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>E-mail</Label>
                        <Input
                          type="email"
                          value={draft.email}
                          disabled={editingId === viewerId}
                          onChange={(event) =>
                            setDraft((current) =>
                              current
                                ? { ...current, email: event.target.value }
                                : current
                            )
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Celular</Label>
                        <Input
                          type="tel"
                          value={draft.phone}
                          onChange={(event) =>
                            setDraft((current) =>
                              current
                                ? { ...current, phone: event.target.value }
                                : current
                            )
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Data de nascimento</Label>
                        <Input
                          type="date"
                          value={draft.birthDate}
                          onChange={(event) =>
                            setDraft((current) =>
                              current
                                ? { ...current, birthDate: event.target.value }
                                : current
                            )
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Status</Label>
                        <Select
                          value={draft.status}
                          onValueChange={(value) =>
                            setDraft((current) =>
                              current
                                ? {
                                    ...current,
                                    status: value as "active" | "inactive",
                                  }
                                : current
                            )
                          }
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Selecione" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="active">Ativo</SelectItem>
                            <SelectItem value="inactive">Inativo</SelectItem>
                          </SelectContent>
                        </Select>
                        {editingHasMembership === false &&
                        (draft.role === "player" || draft.role === "member") ? (
                          <p className="text-xs text-muted-foreground">
                            Para ativar, escolha uma categoria de ranking abaixo.
                          </p>
                        ) : null}
                      </div>
                      {draft.role === "player" || draft.role === "member" ? (
                        viewerRole === "admin" ? (
                          <div className="space-y-2 md:col-span-2">
                            <Label>Categorias do ranking</Label>
                            <div className="flex flex-wrap gap-2">
                              {rankings.map((ranking) => {
                                const value = String(ranking.id)
                                const selected = draft.rankingIds.includes(value)
                                return (
                                  <label
                                    key={ranking.id}
                                    className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={selected}
                                      onChange={() =>
                                        setDraft((current) =>
                                          current
                                            ? {
                                                ...current,
                                                rankingIds: selected
                                                  ? current.rankingIds.filter(
                                                      (item) => item !== value
                                                    )
                                                  : [...current.rankingIds, value],
                                              }
                                            : current
                                        )
                                      }
                                    />
                                    <span>{ranking.name}</span>
                                  </label>
                                )
                              })}
                            </div>
                          </div>
                        ) : editingHasMembership === false ? (
                          <div className="space-y-2">
                            <Label>Categoria do ranking</Label>
                            <Select
                              value={draft.rankingId}
                              onValueChange={(value) =>
                                setDraft((current) =>
                                  current ? { ...current, rankingId: value } : current
                                )
                              }
                              disabled={rankings.length === 0}
                            >
                              <SelectTrigger>
                                <SelectValue
                                  placeholder={
                                    rankings.length === 0
                                      ? "Carregando..."
                                      : "Selecione"
                                  }
                                />
                              </SelectTrigger>
                              <SelectContent>
                                {rankings.map((ranking) => (
                                  <SelectItem
                                    key={ranking.id}
                                    value={String(ranking.id)}
                                  >
                                    {ranking.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        ) : null
                      ) : null}
                      <div className="space-y-2">
                        <Label>Permissão</Label>
                        <Select
                          value={draft.role}
                          onValueChange={(value) =>
                            setDraft((current) =>
                              current ? { ...current, role: value } : current
                            )
                          }
                          disabled={viewerRole !== "admin"}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Selecione" />
                          </SelectTrigger>
                          <SelectContent>
                            {viewerRole === "admin" ? (
                              <>
                                <SelectItem value="admin">Admin</SelectItem>
                                <SelectItem value="collaborator">
                                  Colaborador
                                </SelectItem>
                                <SelectItem value="player">Jogador</SelectItem>
                              </>
                            ) : (
                              <SelectItem value={draft.role}>
                                {roleLabel(draft.role)}
                              </SelectItem>
                            )}
                          </SelectContent>
                        </Select>
                      </div>
                      {viewerRole === "admin" && draft.role === "collaborator" ? (
                        <div className="space-y-2 md:col-span-2">
                          <Label>Categorias permitidas</Label>
                          <div className="flex flex-wrap gap-2">
                            {rankings.map((ranking) => {
                              const value = String(ranking.id)
                              const selected =
                                draft.collaboratorRankingIds.includes(value)
                              return (
                                <label
                                  key={ranking.id}
                                  className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
                                >
                                  <input
                                    type="checkbox"
                                    checked={selected}
                                    onChange={() =>
                                      setDraft((current) =>
                                        current
                                          ? {
                                              ...current,
                                              collaboratorRankingIds: selected
                                                ? current.collaboratorRankingIds.filter(
                                                    (item) => item !== value
                                                  )
                                                : [
                                                    ...current.collaboratorRankingIds,
                                                    value,
                                                  ],
                                            }
                                          : current
                                      )
                                    }
                                  />
                                  <span>{ranking.name}</span>
                                </label>
                              )
                            })}
                          </div>
                        </div>
                      ) : null}
                      {editingId === viewerId ? (
                        <p className="text-xs text-muted-foreground md:col-span-2">
                          Para alterar sua própria senha ou e-mail, use a tela Perfil.
                        </p>
                      ) : (
                        <>
                      <div className="space-y-2">
                        <Label>Nova senha</Label>
                        <div className="relative">
                          <Input
                            type={showEditPassword ? "text" : "password"}
                            value={draft.password}
                            onChange={(event) =>
                              setDraft((current) =>
                                current
                                  ? { ...current, password: event.target.value }
                                  : current
                              )
                            }
                            placeholder="Digite a nova senha"
                            className="pr-12"
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                            onClick={() => setShowEditPassword((prev) => !prev)}
                            aria-label={
                              showEditPassword
                                ? "Ocultar senha"
                                : "Mostrar senha"
                            }
                          >
                            {showEditPassword ? (
                              <EyeOff className="size-4" />
                            ) : (
                              <Eye className="size-4" />
                            )}
                          </Button>
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Label>Confirmar senha</Label>
                        <div className="relative">
                          <Input
                            type={showEditPasswordConfirm ? "text" : "password"}
                            value={draft.passwordConfirm}
                            onChange={(event) =>
                              setDraft((current) =>
                                current
                                  ? {
                                      ...current,
                                      passwordConfirm: event.target.value,
                                    }
                                  : current
                              )
                            }
                            placeholder="Digite novamente"
                            className="pr-12"
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                            onClick={() =>
                              setShowEditPasswordConfirm((prev) => !prev)
                            }
                            aria-label={
                              showEditPasswordConfirm
                                ? "Ocultar senha"
                                : "Mostrar senha"
                            }
                          >
                            {showEditPasswordConfirm ? (
                              <EyeOff className="size-4" />
                            ) : (
                              <Eye className="size-4" />
                            )}
                          </Button>
                        </div>
                      </div>
                          <div className="space-y-2 md:col-span-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={handleGenerateTemporaryPassword}
                              disabled={saving || generatingPassword}
                            >
                              {generatingPassword
                                ? "Gerando..."
                                : "Gerar senha provisória"}
                            </Button>
                            <p className="text-xs text-muted-foreground">
                              Senha definida aqui é provisória: a pessoa cria a
                              própria no próximo acesso.
                            </p>
                          </div>
                        </>
                      )}
                      <div className="flex items-end gap-2">
                        <Button
                          size="sm"
                          onClick={handleSave}
                          disabled={saving}
                        >
                          {saving ? "Salvando..." : "Salvar"}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setEditingId(null)
                            setDraft(null)
                            setEditingHasMembership(null)
                            setDraftStatusInitial(null)
                          }}
                          disabled={saving}
                        >
                          Cancelar
                        </Button>
                      </div>
                    </div>
                  ) : null}

                  {user.memberships.length ? (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-muted-foreground">
                        Categorias
                      </p>
                      {user.memberships.map((membership) => (
                        <div
                          key={membership.id}
                          className="flex flex-col gap-2 rounded-lg border bg-background/80 p-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="space-y-1">
                            <p className="text-sm text-foreground">
                              <span className="font-semibold">{membership.rankingName}</span>
                              <span className="text-muted-foreground"> · {membershipPlace(membership)}</span>
                            </p>
                            {membership.isBluePoint || membership.isAccessChallenge || membership.isSuspended ? (
                              <div className="flex flex-wrap gap-1">
                                {membership.isBluePoint ? <Badge>Ponto azul</Badge> : null}
                                {membership.isAccessChallenge ? <Badge variant="secondary">Acesso</Badge> : null}
                                {membership.isSuspended ? <Badge variant="destructive">Licença</Badge> : null}
                              </div>
                            ) : null}
                            {membership.licensePosition && membership.returnMode ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-xs font-medium text-foreground">
                                  Volta marcada: {membership.returnMode === "challenge" ? "desafio" : "abaixo"}
                                </p>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2 text-xs"
                                  onClick={() => handleClearReturn(user.id, user.name, membership)}
                                  disabled={saving}
                                >
                                  Desfazer volta
                                </Button>
                              </div>
                            ) : null}
                          </div>
                          <ActionsMenu
                            disabled={saving}
                            items={[
                              {
                                label: "Alterar categoria",
                                onSelect: () => {
                                  setMoveTarget({ userId: user.id, userName: user.name, membership })
                                  setMoveRankingId("")
                                },
                                disabled: rankings.length < 2,
                              },
                              {
                                label: membership.isBluePoint ? "Tirar ponto azul" : "Dar ponto azul",
                                onSelect: () =>
                                  handleToggleMembership(user.id, membership, "is_blue_point", !membership.isBluePoint),
                              },
                              {
                                label: membership.isAccessChallenge ? "Remover acesso" : "Dar acesso",
                                onSelect: () =>
                                  handleToggleMembership(
                                    user.id,
                                    membership,
                                    "is_access_challenge",
                                    !membership.isAccessChallenge
                                  ),
                              },
                              {
                                label: membership.isSuspended ? "Reativar" : "Colocar em licença",
                                onSelect: () =>
                                  handleToggleMembership(user.id, membership, "is_suspended", !membership.isSuspended),
                              },
                              { kind: "separator" },
                              {
                                label: "Remover do ranking…",
                                destructive: true,
                                onSelect: () => handleRemoveMembership(user.id, user.name, membership),
                              },
                            ]}
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Sem categoria.
                    </p>
                  )}
                </div>
                )
              })
            ) : (
              <p className="text-sm text-muted-foreground">
                Nenhum usuário encontrado para essa busca.
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>{paged.label}</span>
              {paged.pages > 1 ? (
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setPage(paged.page - 1)}
                    disabled={paged.page <= 1}
                    aria-label="Página anterior"
                  >
                    ‹
                  </Button>
                  <span>
                    Página {paged.page} de {paged.pages}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setPage(paged.page + 1)}
                    disabled={paged.page >= paged.pages}
                    aria-label="Próxima página"
                  >
                    ›
                  </Button>
                </div>
              ) : null}
            </div>
            {viewerRole === "admin" ? (
              <div className="rounded-lg border bg-muted/30 p-3">
                <button
                  type="button"
                  className="flex w-full items-center justify-between text-left text-sm font-semibold text-foreground"
                  onClick={() => setToolsOpen((value) => !value)}
                  aria-expanded={toolsOpen}
                >
                  <span>Ferramentas</span>
                  <span aria-hidden>{toolsOpen ? "▾" : "▸"}</span>
                </button>
                {toolsOpen ? (
                  <div className="mt-3 space-y-3">
                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor="tool-user" className="text-xs">
                          Jogador
                        </Label>
                        <Select
                          value={toolUserId}
                          onValueChange={(value) => {
                            setToolUserId(value)
                            setToolMembershipId("")
                          }}
                        >
                          <SelectTrigger id="tool-user" className="w-full">
                            <SelectValue placeholder="Selecione" />
                          </SelectTrigger>
                          <SelectContent>
                            {toolUsers.map((user) => (
                              <SelectItem key={user.id} value={String(user.id)}>
                                {user.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="tool-ranking" className="text-xs">
                          Categoria
                        </Label>
                        <Select
                          value={toolMembership ? String(toolMembership.id) : ""}
                          onValueChange={setToolMembershipId}
                          disabled={!toolUser}
                        >
                          <SelectTrigger id="tool-ranking" className="w-full">
                            <SelectValue placeholder="Selecione" />
                          </SelectTrigger>
                          <SelectContent>
                            {(toolUser?.memberships ?? []).map((membership) => (
                              <SelectItem key={membership.id} value={String(membership.id)}>
                                {membership.rankingName}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          toolUser && toolMembership ? inspectChallengeLocks(toolUser.id, toolMembership) : undefined
                        }
                        disabled={!toolUser || !toolMembership || adminLockActionKey !== null}
                      >
                        {adminLockActionKey?.startsWith("inspect-") ? "Verificando..." : "Verificar bloqueio"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          toolUser && toolMembership ? unlockPendingChallenges(toolUser.id, toolMembership) : undefined
                        }
                        disabled={!toolUser || !toolMembership || adminLockActionKey !== null}
                      >
                        {adminLockActionKey?.startsWith("unlock-") ? "Destravando..." : "Destravar pendentes"}
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() =>
                          toolUser && toolMembership
                            ? deleteBlockingChallenge(toolUser.id, toolUser.name, toolMembership)
                            : undefined
                        }
                        disabled={!toolUser || !toolMembership || adminLockActionKey !== null}
                      >
                        {adminLockActionKey?.startsWith("delete-") ? "Excluindo..." : "Excluir desafio (ID)"}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Verificar bloqueio · Destravar pendentes · Excluir desafio (ID)
                  </p>
                )}
              </div>
            ) : null}
          </CardContent>
        </Card>
      )}
      <Dialog
        open={moveTarget !== null}
        onOpenChange={(open) => {
          if (!open) setMoveTarget(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Alterar categoria</DialogTitle>
            <DialogDescription>
              {moveTarget
                ? `${moveTarget.userName} está no ${moveTarget.membership.rankingName}. Para qual categoria vai?`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label htmlFor="move-ranking" className="text-xs">
              Nova categoria
            </Label>
            <Select value={moveRankingId} onValueChange={setMoveRankingId}>
              <SelectTrigger id="move-ranking" className="w-full">
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                {rankings
                  .filter((ranking) => ranking.id !== moveTarget?.membership.rankingId)
                  .map((ranking) => (
                    <SelectItem key={ranking.id} value={String(ranking.id)}>
                      {ranking.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setMoveTarget(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button
              onClick={async () => {
                if (!moveTarget || !moveRankingId) return
                const target = moveTarget
                setMoveTarget(null)
                await handleMoveMembership(target.userId, target.membership.id, Number(moveRankingId))
              }}
              disabled={saving || !moveRankingId}
            >
              Alterar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <TemporaryPasswordDialog
        open={temporaryPasswordInfo !== null}
        onClose={() => setTemporaryPasswordInfo(null)}
        user={
          temporaryPasswordInfo?.user ?? { firstName: "", email: "", phone: null }
        }
        password={temporaryPasswordInfo?.password ?? ""}
      />
    </div>
  )
}
