import SectionTitle from "@/components/app/SectionTitle"
import AvatarUploader from "@/components/profile/AvatarUploader"
import ProfileForm from "@/components/profile/ProfileForm"
import { Card, CardContent } from "@/components/ui/card"
import { getSessionFromCookies } from "@/lib/auth/session"
import { db } from "@/lib/db"

// "Minha conta" da equipe (06/12/2026): os dados e a senha de quem administra,
// sem as partes de jogador do Perfil (categorias, histórico).
export const dynamic = "force-dynamic"

const formatDateInput = (value?: Date | null) => (value ? value.toISOString().split("T")[0] : "")

export default async function AdminAccountPage() {
  const session = await getSessionFromCookies()
  const userId = session?.userId ? Number(session.userId) : null
  const user =
    typeof userId === "number" && Number.isFinite(userId)
      ? await db.users.findUnique({ where: { id: userId } })
      : null

  const fullName = user ? `${user.first_name} ${user.last_name}`.trim() || session?.name || "" : session?.name ?? ""
  const roleLabel = session?.role === "admin" ? "Admin" : "Colaborador"

  return (
    <div className="space-y-6">
      <SectionTitle title="Minha conta" subtitle="Seus dados e sua senha" />

      <Card>
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <AvatarUploader
            name={fullName}
            avatarUrl={user?.avatarUrl ?? null}
            fallbackLabel={session?.role === "admin" ? "TCC" : undefined}
          />
          <div className="space-y-1">
            <p className="text-lg font-semibold text-foreground">{fullName}</p>
            <p className="text-sm text-muted-foreground">Função: {roleLabel}</p>
          </div>
        </CardContent>
      </Card>

      <ProfileForm
        initialData={{
          firstName: user?.first_name ?? "",
          lastName: user?.last_name ?? "",
          nickname: user?.nickname ?? "",
          email: user?.email ?? session?.email ?? "",
          phone: user?.phone ?? "",
          birthDate: formatDateInput(user?.birth_date ?? null),
        }}
      />
    </div>
  )
}
