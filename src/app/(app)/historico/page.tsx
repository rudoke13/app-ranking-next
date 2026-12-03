import SectionTitle from "@/components/app/SectionTitle"
import PlayerHistory from "@/components/history/PlayerHistory"
import { getSessionFromCookies } from "@/lib/auth/session"

// "Meu histórico" (item 2.1): todo o histórico do jogador, um ano por vez.
// Abre pelo Perfil e, com o bloco 3, pelo Dashboard. O menu não muda (opção A).
export default async function HistoricoPage() {
  const session = await getSessionFromCookies()
  const userId = session?.userId ? Number(session.userId) : null

  return (
    <div className="space-y-6">
      <SectionTitle title="Meu histórico" subtitle="Seus jogos e posições, mês a mês" />
      {userId && Number.isFinite(userId) ? (
        <PlayerHistory userId={userId} isSelf />
      ) : (
        <p className="text-sm text-muted-foreground">Entre na sua conta para ver o histórico.</p>
      )}
    </div>
  )
}
