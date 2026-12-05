"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { ChevronRight, MessageCircle, Star } from "lucide-react"

import { useDialog } from "@/components/app/DialogProvider"
import StatPill from "@/components/app/StatPill"
import ChallengeResultForm from "@/components/dashboard/ChallengeResultForm"
import LicenseReturnDialog from "@/components/dashboard/LicenseReturnDialog"
import { PositionChart } from "@/components/history/PositionChart"
import { PositionChangeExplanation } from "@/components/ranking/PositionChangeDetails"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { DashboardPlayer } from "@/lib/domain/dashboard-player-loader"
import { apiDelete, apiGet, apiPost } from "@/lib/http"
import { markChallengesUpdated } from "@/lib/preferences/challenge-refresh-client"
import { formatDateInAppTz, nowInAppTimeZone, toDateTimeInputInAppTz } from "@/lib/timezone-client"
import {
  lastResultLine,
  nextActionText,
  otherGameText,
  resultOpensText,
  situationText,
  statsLines,
  suggestionLines,
  suggestionsHeader,
  textParts,
} from "@/lib/ui/dashboard-player-text"
import { lastMonthChangeLabel } from "@/lib/ui/position-change-label"
import type { PositionChangeText } from "@/lib/ui/position-change-text"
import { buildWhatsAppUrl } from "@/lib/whatsapp"

// Dashboard do jogador (bloco 3, spec 2026-12-03-dashboard-jogador-design.md):
// O que fazer agora, Minha posição, Minhas estatísticas, Sugestões de desafio,
// Situação e Últimos resultados, nessa ordem.

const SUGGESTIONS_ID = "sugestoes"

// Quebra a linha só entre as partes " · ": cada parte fica inteira (e só se
// parte se não couber sozinha na largura).
function Parts({ text }: { text: string }) {
  return textParts(text).map((part, index) => (
    <span key={index}>
      {index > 0 ? " · " : null}
      <span className="inline-block">{part}</span>
    </span>
  ))
}

const historyLink = (
  <Link href="/historico" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
    Ver histórico completo
    <ChevronRight className="size-4" />
  </Link>
)

export default function PlayerDashboard({
  player,
  rankingName,
  viewerId,
  onReload,
}: {
  player: DashboardPlayer
  rankingName: string
  viewerId: number
  onReload: () => void
}) {
  // Hora em que a tela abriu: decide quando mostrar o ano nas datas.
  const [now] = useState(() => new Date())
  const year = Number(formatDateInAppTz(now, { year: "numeric" }).slice(-4))

  return (
    <div className="space-y-6">
      <NextActionCard player={player} rankingName={rankingName} now={now} onReload={onReload} />
      <PositionCard player={player} viewerId={viewerId} />
      <StatsCard player={player} year={year} />
      {player.suggestions.canChallenge ? <SuggestionsCard player={player} onReload={onReload} /> : null}
      {player.situation ? (
        <p className="rounded-lg border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Situação:</span> <Parts text={situationText(player.situation)} />
        </p>
      ) : null}
      <LastResultsCard player={player} now={now} />
    </div>
  )
}

function NextActionCard({
  player,
  rankingName,
  now,
  onReload,
}: {
  player: DashboardPlayer
  rankingName: string
  now: Date
  onReload: () => void
}) {
  const action = player.nextAction
  const { text, detail } = nextActionText(action, now)
  const game = action.kind === "game_pending" ? action.game : null
  const showSuggestionsLink =
    (action.kind === "open" || action.kind === "blue_self") && player.suggestions.canChallenge

  return (
    <Card className="border-primary/30 bg-primary/5">
      <CardHeader>
        <CardTitle>O que fazer agora</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1">
          <p className="text-sm font-medium text-foreground">{text}</p>
          {detail ? <p className="text-sm text-muted-foreground">{detail}</p> : null}
        </div>
        {game ? (
          <GameActions game={game} playerName={player.playerName} rankingName={rankingName} onReload={onReload} />
        ) : null}
        {action.kind === "suspended" && action.licensePosition !== null ? (
          <LicenseReturnActions action={action} rankingId={player.rankingId} now={now} onReload={onReload} />
        ) : null}
        {showSuggestionsLink ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              document.getElementById(SUGGESTIONS_ID)?.scrollIntoView({ behavior: "smooth", block: "start" })
            }
          >
            Ver sugestões
          </Button>
        ) : null}
        {player.otherGames.map((other) => {
          const line = otherGameText(other, now)
          return (
            <div key={other.game.id} className="space-y-2 border-t border-primary/20 pt-3">
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">{line.text}</p>
                <p className="text-sm text-muted-foreground">{line.detail}</p>
              </div>
              <GameActions
                game={other.game}
                playerName={player.playerName}
                rankingName={other.rankingName}
                onReload={onReload}
              />
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}

// Volta da licença (spec 2026-12-04-volta-licenca-design.md, Telas): marcar a
// volta pela janela, ou desistir da volta marcada até a rodada abrir.
function LicenseReturnActions({
  action,
  rankingId,
  now,
  onReload,
}: {
  action: Extract<DashboardPlayer["nextAction"], { kind: "suspended" }>
  rankingId: number
  now: Date
  onReload: () => void
}) {
  const dialog = useDialog()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const giveUp = async () => {
    const confirmed = await dialog.confirm({
      title: "Desistir da volta?",
      description: "Você continua em licença. Dá para marcar a volta de novo depois.",
      confirmLabel: "Desistir da volta",
      cancelLabel: "Manter a volta",
    })
    if (!confirmed) return
    setBusy(true)
    setError(null)
    const response = await apiDelete<null>(`/api/rankings/${rankingId}/license-return`)
    setBusy(false)
    if (!response.ok) {
      setError(response.message)
      return
    }
    onReload()
  }

  return (
    <div className="space-y-2">
      {action.returnMode ? (
        <Button variant="outline" size="sm" onClick={giveUp} disabled={busy}>
          {busy ? "Desistindo..." : "Desistir da volta"}
        </Button>
      ) : (
        <Button size="sm" onClick={() => setOpen(true)}>
          Voltar da licença
        </Button>
      )}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <LicenseReturnDialog
        open={open}
        onClose={() => setOpen(false)}
        onDone={() => {
          setOpen(false)
          onReload()
        }}
        action={action}
        rankingId={rankingId}
        now={now}
      />
    </div>
  )
}

// WhatsApp e "Lançar resultado" de um desafio sem resultado (como antes).
function GameActions({
  game,
  playerName,
  rankingName,
  onReload,
}: {
  game: DashboardPlayer["otherGames"][number]["game"]
  playerName: string
  rankingName: string
  onReload: () => void
}) {
  const [formOpen, setFormOpen] = useState(false)
  // B5: nos 5 primeiros minutos, mostra quando o resultado libera e troca
  // sozinho para o botão na hora.
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const wait = new Date(game.resultOpensAt).getTime() - Date.now()
    if (!(wait > 0)) return
    const timer = setTimeout(() => setNow(new Date()), wait + 500)
    return () => clearTimeout(timer)
  }, [game.resultOpensAt])
  const opensText = resultOpensText(game.resultOpensAt, now)
  const whatsappUrl = buildWhatsAppUrl(
    game.opponentPhone,
    `Olá ${game.opponentName}, vamos combinar nosso desafio no ${rankingName}?`
  )
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {whatsappUrl ? (
          <Button asChild className="bg-[#25D366] text-white shadow-sm hover:bg-[#1ebe5b]">
            <a href={whatsappUrl} target="_blank" rel="noreferrer">
              <MessageCircle className="size-4" />
              WhatsApp
            </a>
          </Button>
        ) : null}
        {formOpen ? null : opensText ? (
          <p className="self-center text-sm text-muted-foreground">{opensText}</p>
        ) : (
          <Button onClick={() => setFormOpen(true)}>Lançar resultado</Button>
        )}
      </div>
      {formOpen ? (
        <ChallengeResultForm
          challenge={{
            id: game.id,
            scheduledFor: game.scheduledFor,
            challengerName: game.isChallenger ? playerName : game.opponentName,
            challengedName: game.isChallenger ? game.opponentName : playerName,
          }}
          onDone={() => {
            setFormOpen(false)
            onReload()
          }}
          onCancel={() => setFormOpen(false)}
        />
      ) : null}
    </>
  )
}

function PositionCard({ player, viewerId }: { player: DashboardPlayer; viewerId: number }) {
  const { current, lastMonthChange, rankingUpdatedAt, chart, positionLog } = player.position
  const change = lastMonthChangeLabel(lastMonthChange)
  const month = lastMonthChange?.month ?? null
  // "Ver por quê": busca a explicação só no clique (como antes).
  const [explanation, setExplanation] = useState<{
    open: boolean
    loading: boolean
    error: string | null
    change: PositionChangeText | null
  }>({ open: false, loading: false, error: null, change: null })
  const openRef = useRef(false)

  const toggle = async () => {
    if (explanation.open) {
      openRef.current = false
      setExplanation((value) => ({ ...value, open: false }))
      return
    }
    openRef.current = true
    if (explanation.change) {
      setExplanation((value) => ({ ...value, open: true }))
      return
    }
    if (!month) return
    setExplanation({ open: true, loading: true, error: null, change: null })
    const response = await apiGet<{
      months: Array<{ month: { value: string }; positionChange?: PositionChangeText | null }>
    }>(`/api/rankings/${player.rankingId}/players/${viewerId}/history?month=${month}`)
    const block = response.ok ? response.data.months.find((item) => item.month.value === month) : undefined
    // Se fecharam enquanto carregava, guarda a resposta e continua fechado.
    setExplanation({
      open: openRef.current,
      loading: false,
      error: block?.positionChange ? null : "Não foi possível carregar a explicação.",
      change: block?.positionChange ?? null,
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Minha posição</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-2">
            <p className="text-3xl font-semibold text-foreground">{current ? `${current}º` : "—"}</p>
            {change || rankingUpdatedAt ? (
              <div className="flex flex-wrap gap-2">
                {change ? <StatPill tone={change.tone} label={change.text} /> : null}
                {rankingUpdatedAt ? (
                  <StatPill
                    tone="neutral"
                    label={`Atualizado em ${formatDateInAppTz(rankingUpdatedAt, { year: "numeric" })}`}
                  />
                ) : null}
              </div>
            ) : null}
          </div>
          {chart.length >= 2 ? (
            <div className="w-full max-w-[220px] space-y-1">
              <PositionChart points={chart} compact />
              <p className="text-center text-xs text-muted-foreground">Últimos {chart.length} meses</p>
            </div>
          ) : null}
        </div>
        {change?.canExplain ? (
          <div>
            <button
              type="button"
              onClick={toggle}
              aria-expanded={explanation.open}
              className="text-sm font-medium text-primary hover:underline"
            >
              {explanation.open ? "Fechar explicação" : "Ver por quê"}
            </button>
            {explanation.open ? (
              <div className="mt-2">
                {explanation.loading ? (
                  <p className="text-xs text-muted-foreground">Carregando…</p>
                ) : explanation.change ? (
                  <PositionChangeExplanation change={explanation.change} />
                ) : (
                  <p className="text-xs text-destructive">
                    {explanation.error ?? "Não foi possível carregar a explicação."}
                  </p>
                )}
              </div>
            ) : null}
          </div>
        ) : null}
        {positionLog ? (
          <div className="space-y-1">
            <p className="text-sm font-medium text-foreground">{positionLog.title}</p>
            <ul className="space-y-0.5 pl-3">
              {positionLog.lines.map((line, index) => (
                <li key={index} className="text-xs text-muted-foreground">
                  {line}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

function StatsCard({ player, year }: { player: DashboardPlayer; year: number }) {
  const lines = statsLines(player.stats, year)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Minhas estatísticas</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1 text-sm text-foreground">
        <p>
          <Parts text={lines.year} />
        </p>
        <p className="text-muted-foreground">
          <Parts text={lines.byRole} />
        </p>
        <p className="text-muted-foreground">
          <Parts text={lines.walkovers} />
        </p>
        {lines.streak ? <p>{lines.streak}</p> : null}
        <div className="pt-2">{historyLink}</div>
      </CardContent>
    </Card>
  )
}

function SuggestionsCard({ player, onReload }: { player: DashboardPlayer; onReload: () => void }) {
  const [loadingId, setLoadingId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  // O mesmo pedido do botão Desafiar da tela do Ranking.
  const challenge = async (targetId: number) => {
    setLoadingId(targetId)
    setError(null)
    const response = await apiPost<{ id: number }>("/api/challenges", {
      ranking_id: player.rankingId,
      challenged_id: targetId,
      scheduled_for: toDateTimeInputInAppTz(nowInAppTimeZone()),
    })
    setLoadingId(null)
    if (!response.ok) {
      setError(response.message)
      return
    }
    markChallengesUpdated()
    onReload()
  }

  return (
    <Card id={SUGGESTIONS_ID} className="scroll-mt-20">
      <CardHeader>
        <CardTitle>Sugestões de desafio</CardTitle>
        <CardDescription>{suggestionsHeader(player.suggestions.count)}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {player.suggestions.items.map((item) => {
          const lines = suggestionLines(item)
          const marked = Boolean(item.reason)
          return (
            <div
              key={item.target.userId}
              className={`flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between ${
                marked ? "border-primary/30 bg-primary/5" : "bg-muted/30"
              }`}
            >
              <div className="min-w-0 space-y-0.5 text-sm">
                <p className="flex items-center gap-1.5 font-medium text-foreground">
                  {marked ? <Star className="size-4 shrink-0 fill-amber-400 text-amber-500" aria-label="Sugestão" /> : null}
                  <span>
                    <Parts text={lines.title} />
                  </span>
                </p>
                {lines.reason ? <p className="text-foreground">{lines.reason}</p> : null}
                <p className="text-muted-foreground">
                  <Parts text={lines.record} />
                </p>
                <p className="text-muted-foreground">{lines.risk}</p>
              </div>
              <Button
                size="sm"
                className="bg-success text-success-foreground hover:bg-success/90 sm:shrink-0"
                disabled={loadingId !== null}
                onClick={() => challenge(item.target.userId)}
              >
                {loadingId === item.target.userId ? "Desafiando..." : "Desafiar"}
              </Button>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}

function LastResultsCard({ player, now }: { player: DashboardPlayer; now: Date }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Últimos resultados</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1 text-sm">
        {player.lastResults.length ? (
          player.lastResults.map((item) => (
            <p key={item.id} className="text-foreground">
              {lastResultLine(item, now)}
            </p>
          ))
        ) : (
          <p className="text-muted-foreground">Nenhum jogo concluído nesta categoria.</p>
        )}
        <div className="pt-2">{historyLink}</div>
      </CardContent>
    </Card>
  )
}
