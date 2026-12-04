"use client"

import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { apiPatch, apiPost } from "@/lib/http"
import { markChallengesUpdated } from "@/lib/preferences/challenge-refresh-client"
import { toDateTimeInputInAppTz } from "@/lib/timezone-client"

// Lançar resultado (placar, W.O., desistência, W.O. duplo) e salvar horário de
// um desafio, como o Dashboard sempre fez. Abrir o formulário = montar o
// componente; os campos começam vazios e a data é a do agendamento.
export default function ChallengeResultForm({
  challenge,
  onDone,
  onCancel,
}: {
  challenge: {
    id: number
    scheduledFor: string
    challengerName: string
    challengedName: string
  }
  onDone: () => void
  onCancel: () => void
}) {
  const [resultType, setResultType] = useState("score")
  const [resultPlayedAt, setResultPlayedAt] = useState(() =>
    toDateTimeInputInAppTz(challenge.scheduledFor)
  )
  const [resultChallengerGames, setResultChallengerGames] = useState("")
  const [resultChallengedGames, setResultChallengedGames] = useState("")
  const [resultChallengerTiebreak, setResultChallengerTiebreak] = useState("")
  const [resultChallengedTiebreak, setResultChallengedTiebreak] = useState("")
  const [resultError, setResultError] = useState<string | null>(null)
  const [resultLoading, setResultLoading] = useState<string | null>(null)

  const finish = () => {
    setResultLoading(null)
    markChallengesUpdated()
    onDone()
  }

  const handleSaveSchedule = async () => {
    if (!resultPlayedAt) {
      setResultError("Informe a data do jogo.")
      return
    }
    setResultLoading("schedule")
    setResultError(null)

    const response = await apiPatch(`/api/challenges/${challenge.id}`, {
      scheduled_for: resultPlayedAt,
    })

    if (!response.ok) {
      setResultError(response.message)
      setResultLoading(null)
      return
    }

    finish()
  }

  const handleSaveResult = async () => {
    const playedAt = resultPlayedAt || undefined

    if (resultType === "score") {
      if (!resultChallengerGames.trim() || !resultChallengedGames.trim()) {
        setResultError("Informe o placar do resultado.")
        return
      }

      const challengerGames = Number(resultChallengerGames)
      const challengedGames = Number(resultChallengedGames)

      if (
        !Number.isInteger(challengerGames) ||
        !Number.isInteger(challengedGames) ||
        challengerGames < 0 ||
        challengedGames < 0
      ) {
        setResultError("Informe o placar do resultado.")
        return
      }

      if (challengerGames === challengedGames) {
        setResultError("O placar não pode ser empate.")
        return
      }

      const challengerTiebreak = resultChallengerTiebreak.trim()
        ? Number(resultChallengerTiebreak)
        : null
      const challengedTiebreak = resultChallengedTiebreak.trim()
        ? Number(resultChallengedTiebreak)
        : null

      if (
        (challengerTiebreak !== null && challengedTiebreak === null) ||
        (challengerTiebreak === null && challengedTiebreak !== null)
      ) {
        setResultError("Informe o tiebreak para ambos os jogadores.")
        return
      }

      if (
        challengerTiebreak !== null &&
        challengedTiebreak !== null &&
        (!Number.isInteger(challengerTiebreak) ||
          !Number.isInteger(challengedTiebreak) ||
          challengerTiebreak < 0 ||
          challengedTiebreak < 0)
      ) {
        setResultError("Informe o tiebreak corretamente.")
        return
      }

      const winner =
        challengerGames > challengedGames ? "challenger" : "challenged"

      setResultLoading("result")
      const response = await apiPost(`/api/challenges/${challenge.id}/result`, {
        winner,
        played_at: playedAt,
        challenger_games: challengerGames,
        challenged_games: challengedGames,
        challenger_tiebreak: challengerTiebreak,
        challenged_tiebreak: challengedTiebreak,
      })

      if (!response.ok) {
        setResultError(response.message)
        setResultLoading(null)
        return
      }

      finish()
      return
    }

    setResultLoading("result")
    const payload =
      resultType === "wo_challenger"
        ? {
            winner: "challenger",
            played_at: playedAt,
            challenged_walkover: true,
          }
        : resultType === "wo_challenged"
        ? {
            winner: "challenged",
            played_at: playedAt,
            challenger_walkover: true,
          }
        : resultType === "retired_challenger"
        ? {
            winner: "challenged",
            played_at: playedAt,
            challenger_retired: true,
          }
        : resultType === "retired_challenged"
        ? {
            winner: "challenger",
            played_at: playedAt,
            challenged_retired: true,
          }
        : {
            double_walkover: true,
            played_at: playedAt,
          }

    const response = await apiPost(`/api/challenges/${challenge.id}/result`, payload)

    if (!response.ok) {
      setResultError(response.message)
      setResultLoading(null)
      return
    }

    finish()
  }

  return (
    <div className="space-y-3 rounded-lg border bg-muted/40 p-3">
      {resultError ? (
        <p className="text-xs text-destructive">{resultError}</p>
      ) : null}
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-2 md:col-span-2">
          <Label htmlFor={`dashboard-played-${challenge.id}`}>Data do jogo</Label>
          <Input
            id={`dashboard-played-${challenge.id}`}
            type="datetime-local"
            step="1"
            value={resultPlayedAt}
            onChange={(event) => setResultPlayedAt(event.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`dashboard-type-${challenge.id}`}>Tipo de resultado</Label>
          <Select value={resultType} onValueChange={setResultType}>
            <SelectTrigger id={`dashboard-type-${challenge.id}`}>
              <SelectValue placeholder="Selecione" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="score">Placar</SelectItem>
              <SelectItem value="wo_challenger">
                {`Vitória de W.O. para ${challenge.challengerName}`}
              </SelectItem>
              <SelectItem value="wo_challenged">
                {`Vitória de W.O. para ${challenge.challengedName}`}
              </SelectItem>
              <SelectItem value="retired_challenger">
                {`Desistência para ${challenge.challengerName}`}
              </SelectItem>
              <SelectItem value="retired_challenged">
                {`Desistência para ${challenge.challengedName}`}
              </SelectItem>
              <SelectItem value="double_wo">W.O. duplo</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      {resultType === "score" ? (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor={`dashboard-score-challenger-${challenge.id}`}>
              Games do desafiante
            </Label>
            <Input
              id={`dashboard-score-challenger-${challenge.id}`}
              type="number"
              min={0}
              value={resultChallengerGames}
              onChange={(event) => setResultChallengerGames(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`dashboard-score-challenged-${challenge.id}`}>
              Games do desafiado
            </Label>
            <Input
              id={`dashboard-score-challenged-${challenge.id}`}
              type="number"
              min={0}
              value={resultChallengedGames}
              onChange={(event) => setResultChallengedGames(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`dashboard-tiebreak-challenger-${challenge.id}`}>
              Tiebreak do desafiante (opcional)
            </Label>
            <Input
              id={`dashboard-tiebreak-challenger-${challenge.id}`}
              type="number"
              min={0}
              value={resultChallengerTiebreak}
              onChange={(event) => setResultChallengerTiebreak(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`dashboard-tiebreak-challenged-${challenge.id}`}>
              Tiebreak do desafiado (opcional)
            </Label>
            <Input
              id={`dashboard-tiebreak-challenged-${challenge.id}`}
              type="number"
              min={0}
              value={resultChallengedTiebreak}
              onChange={(event) => setResultChallengedTiebreak(event.target.value)}
            />
          </div>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={handleSaveResult} disabled={resultLoading === "result"}>
          {resultLoading === "result" ? "Salvando..." : "Salvar resultado"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={handleSaveSchedule}
          disabled={resultLoading === "schedule"}
        >
          {resultLoading === "schedule" ? "Salvando..." : "Salvar horário"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={onCancel}
          disabled={resultLoading === "result" || resultLoading === "schedule"}
        >
          Fechar
        </Button>
      </div>
    </div>
  )
}
