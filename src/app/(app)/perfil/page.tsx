import SectionTitle from "@/components/app/SectionTitle"
import AvatarUploader from "@/components/profile/AvatarUploader"
import LinkedRankingsManager from "@/components/profile/LinkedRankingsManager"
import ProfileForm from "@/components/profile/ProfileForm"
import RankingVisibilityToggle from "@/components/profile/RankingVisibilityToggle"
import { listUserPendingRemovalRankingIds } from "@/lib/domain/removal-requests"
import Link from "next/link"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { getSessionFromCookies } from "@/lib/auth/session"
import { db } from "@/lib/db"
import {
  SHOW_OTHER_RANKINGS_COOKIE,
  parseShowOtherRankingsValue,
  VISIBLE_RANKING_IDS_COOKIE,
  parseVisibleRankingIdsValue,
} from "@/lib/preferences/ranking-visibility"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { hasStaffAccess } from "@/lib/domain/permissions"

const formatDateInput = (value?: Date | null) =>
  value ? value.toISOString().split("T")[0] : ""

const NOT_INFORMED = "Não informado"

// Data sem hora (gravada à meia-noite UTC): formatar em UTC evita mostrar o
// dia anterior no fuso do Brasil.
const formatDateDisplay = (value?: Date | null) =>
  value ? value.toLocaleDateString("pt-BR", { timeZone: "UTC" }) : NOT_INFORMED

export default async function PerfilPage() {
  const session = await getSessionFromCookies()
  // O Perfil é do jogador; a equipe tem "Minha conta" (06/12/2026).
  if (hasStaffAccess(session)) redirect("/admin/conta")
  const userId = session?.userId ? Number(session.userId) : null
  const hasValidUserId = typeof userId === "number" && Number.isFinite(userId)
  const isRestrictedToMembership =
    session?.role === "player" || session?.role === "member"
  const [user, linkedRankings, activeRankings, cookieStore] = await Promise.all([
    hasValidUserId ? db.users.findUnique({ where: { id: userId } }) : null,
    hasValidUserId
      ? db.ranking_memberships.findMany({
          where: { user_id: userId },
          select: {
            position: true,
            rankings: {
              select: {
                id: true,
                name: true,
              },
            },
          },
          orderBy: { ranking_id: "asc" },
        })
      : [],
    db.rankings.findMany({
      where: { is_active: true },
      select: {
        id: true,
        name: true,
        only_for_enrolled_players: true,
      },
      orderBy: { name: "asc" },
    }),
    cookies(),
  ])

  const showOtherRankings = parseShowOtherRankingsValue(
    cookieStore.get(SHOW_OTHER_RANKINGS_COOKIE)?.value
  )
  const visibleRankingIds = parseVisibleRankingIdsValue(
    cookieStore.get(VISIBLE_RANKING_IDS_COOKIE)?.value
  )
  const linkedRankingBadges = linkedRankings
    .map((entry) => {
      const id = entry.rankings?.id
      const name = entry.rankings?.name?.trim() ?? ""
      if (!id || !name) return null
      return {
        id,
        name,
        position:
          typeof entry.position === "number" && Number.isFinite(entry.position)
            ? entry.position
            : null,
      }
    })
    .filter(
      (entry): entry is { id: number; name: string; position: number | null } =>
        Boolean(entry)
    )
  let pendingRemovalRankingIds: number[] = []
  if (typeof userId === "number" && Number.isFinite(userId)) {
    try {
      pendingRemovalRankingIds = await listUserPendingRemovalRankingIds(userId)
    } catch {
      // Tabela pode nao existir ainda (migracao pendente) — degrada para vazio.
      pendingRemovalRankingIds = []
    }
  }
  const linkedRankingSet = new Set(linkedRankingBadges.map((entry) => entry.id))
  const allowedVisibleRankings = isRestrictedToMembership
    ? activeRankings.filter(
        (ranking) =>
          !ranking.only_for_enrolled_players || linkedRankingSet.has(ranking.id)
      )
    : activeRankings
  const availableExtraRankings = allowedVisibleRankings
    .filter((ranking) => !linkedRankingSet.has(ranking.id))
    .map((ranking) => ({
      id: ranking.id,
      name: ranking.name,
    }))

  const fullName = user
    ? `${user.first_name} ${user.last_name}`.trim() || session?.name || ""
    : session?.name ?? ""
  const nickname = user?.nickname ?? ""
  const email = user?.email ?? session?.email ?? ""
  const phone = user?.phone ?? ""
  const birthDateLabel = formatDateDisplay(user?.birth_date ?? null)
  const birthDateValue = formatDateInput(user?.birth_date ?? null)
  const roleLabel =
    session?.role === "admin"
      ? "Admin"
      : session?.role === "collaborator"
      ? "Colaborador"
      : "Atleta"

  return (
    <div className="space-y-8">
      <SectionTitle title="Perfil" subtitle="Dados pessoais e preferências" />

      <Card>
        <CardContent className="space-y-6">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-4">
              <AvatarUploader
                name={fullName}
                avatarUrl={user?.avatarUrl ?? null}
                fallbackLabel={session?.role === "admin" ? "TCC" : undefined}
              />
              <div className="space-y-1">
                <p className="text-lg font-semibold text-foreground">
                  {fullName}
                </p>
                <p className="text-sm text-muted-foreground">
                  Apelido: {nickname || NOT_INFORMED}
                </p>
                <p className="text-sm text-muted-foreground">
                  Função: {roleLabel}
                </p>
              </div>
            </div>
            <div className="grid gap-2 text-sm text-muted-foreground sm:text-right">
              <span>E-mail: {email || NOT_INFORMED}</span>
              <span>Celular: {phone || NOT_INFORMED}</span>
              <span>Nascimento: {birthDateLabel}</span>
            </div>
          </div>
        </CardContent>
        <Separator />
        <CardContent className="space-y-3">
          <p className="text-sm font-semibold text-foreground">
            Rankings vinculados
          </p>
          <LinkedRankingsManager
            rankings={linkedRankingBadges}
            initialPendingRankingIds={pendingRemovalRankingIds}
          />
          <RankingVisibilityToggle
            initialShowOtherRankings={showOtherRankings}
            initialVisibleRankingIds={visibleRankingIds}
            availableExtraRankings={availableExtraRankings}
          />
        </CardContent>
      </Card>

      <ProfileForm
        initialData={{
          firstName: user?.first_name ?? "",
          lastName: user?.last_name ?? "",
          nickname,
          email,
          phone,
          birthDate: birthDateValue,
        }}
      />

      {/* Item 2.1: o histórico saiu do Perfil e virou a tela "Meu histórico". */}
      {hasValidUserId && linkedRankingBadges.length ? (
        <Card>
          <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p className="font-semibold text-foreground">Meu histórico</p>
              <p className="text-sm text-muted-foreground">
                Jogos, posições mês a mês, ponto azul e W.O.
              </p>
            </div>
            <Button asChild>
              <Link href="/historico">Ver meu histórico</Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}
    </div>
  )
}
