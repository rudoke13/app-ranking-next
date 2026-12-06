"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"

import { useDialog } from "@/components/app/DialogProvider"
import SectionTitle from "@/components/app/SectionTitle"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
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
import type { AdminRoundItem, AdminRoundsListData } from "@/lib/domain/admin-rounds-list"
import { monthSlashYear, planSameDatesForOthers, roundDatesProblem } from "@/lib/domain/round-schedule"
import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/http"
import {
  ROUND_DATE_FIELDS,
  buildProgramRows,
  datesToInputs,
  editPreview,
  inputsToDates,
  inputsToPayload,
  itemDates,
  lateHint,
  lateSuggestion,
  periodText,
  roundSummary,
  takenMonths,
  toDateInput,
  type ProgramRow,
  type RoundDateInputs,
} from "@/lib/ui/admin-rounds-view"

// Admin → Rodadas (spec 2026-12-04-rodadas-independentes-design.md, "Telas"):
// avisos, "Programar rodadas" (R13), listas Abertas / Programadas / Fechadas,
// "Editar datas" com "Empurrar também" (R6, R12), "Abrir agora" e "Excluir".
// Só o admin muda; o colaborador vê a lista das categorias dele.

type RankingItem = { id: number; name: string }

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]

const categoryName = (item: AdminRoundItem) => item.ranking?.name ?? "Geral"

// "2027-01-28T07:00" → "28/01 07:00"
const inputMoment = (value: string) =>
  value ? `${value.slice(8, 10)}/${value.slice(5, 7)} ${value.slice(11, 16)}` : "—"

const STATUS_OF: Record<AdminRoundItem["state"], "draft" | "open" | "closed"> = {
  programada: "draft",
  aberta: "open",
  fechada: "closed",
}

type SkippedCategory = { rankingName: string; reason: string }
const skippedText = (items: SkippedCategory[]) =>
  items.map((item) => `${item.rankingName} (${item.reason})`).join("; ")

const stateText: Record<AdminRoundItem["state"], string> = {
  aberta: "aberta",
  programada: "programada",
  fechada: "fechada",
}

function DateFields({
  inputs,
  original,
  onChange,
  idPrefix,
}: {
  inputs: RoundDateInputs
  original?: RoundDateInputs
  onChange: (next: RoundDateInputs) => void
  idPrefix: string
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {ROUND_DATE_FIELDS.map((field) => (
        <div key={field.key} className="space-y-1">
          <Label htmlFor={`${idPrefix}-${field.key}`} className="text-xs">
            {field.label}
          </Label>
          <Input
            id={`${idPrefix}-${field.key}`}
            type="datetime-local"
            value={inputs[field.key]}
            onChange={(event) => onChange({ ...inputs, [field.key]: event.target.value })}
          />
          {original && original[field.key] !== inputs[field.key] ? (
            <p className="text-xs text-muted-foreground">(era {inputMoment(original[field.key])})</p>
          ) : null}
        </div>
      ))}
    </div>
  )
}

export default function AdminRodadasPage() {
  const dialog = useDialog()
  const [data, setData] = useState<AdminRoundsListData | null>(null)
  const [rankings, setRankings] = useState<RankingItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)

  const today = toDateInput(new Date())
  const thisYear = Number(today.slice(0, 4))
  const defaultYear = today.slice(5, 7) === "12" ? thisYear + 1 : thisYear

  const [programOpen, setProgramOpen] = useState(false)
  const [programCategory, setProgramCategory] = useState("all")
  const [programYear, setProgramYear] = useState(String(defaultYear))
  const [programMonths, setProgramMonths] = useState<string[]>([])
  const [programRows, setProgramRows] = useState<ProgramRow[]>([])
  const [expandedMonth, setExpandedMonth] = useState<string | null>(null)
  const [programError, setProgramError] = useState<string | null>(null)
  const [programSaving, setProgramSaving] = useState(false)

  const [editing, setEditing] = useState<{
    id: number
    inputs: RoundDateInputs
    original: RoundDateInputs
    cascade: boolean
    // "Aplicar as mesmas datas" às outras categorias (6.4); só programada.
    applyToOthers: boolean
    // Dias empurrados pela sugestão de rodada atrasada (R5); 0 sem sugestão.
    suggestedDays: number
  } | null>(null)
  const [editSaving, setEditSaving] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [roundsResponse, rankingsResponse] = await Promise.all([
      apiGet<AdminRoundsListData>("/api/admin/rounds", { fresh: true }),
      apiGet<RankingItem[]>("/api/rankings"),
    ])
    if (!roundsResponse.ok) {
      setLoadError(roundsResponse.message)
      setLoading(false)
      return
    }
    setLoadError(null)
    setData(roundsResponse.data)
    if (rankingsResponse.ok) {
      const allowed = roundsResponse.data.viewer.allowedRankingIds
      setRankings(
        allowed === null
          ? rankingsResponse.data
          : rankingsResponse.data.filter((ranking) => allowed.includes(ranking.id))
      )
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const isAdmin = data?.viewer.role === "admin"
  const rounds = useMemo(() => data?.rounds ?? [], [data])

  const lists = useMemo(() => {
    const byCategory = (a: AdminRoundItem, b: AdminRoundItem) =>
      categoryName(a).localeCompare(categoryName(b))
    return {
      abertas: rounds.filter((item) => item.state === "aberta").sort(byCategory),
      programadas: rounds
        .filter((item) => item.state === "programada")
        .sort((a, b) => a.dates.opensAt.localeCompare(b.dates.opensAt) || byCategory(a, b)),
      fechadas: rounds
        .filter((item) => item.state === "fechada")
        .sort((a, b) => b.referenceMonth.localeCompare(a.referenceMonth) || byCategory(a, b))
        .slice(0, 12),
    }
  }, [rounds])

  const programRankingIds = useMemo(
    () =>
      programCategory === "all"
        ? rankings.map((ranking) => ranking.id)
        : [Number(programCategory)],
    [programCategory, rankings]
  )
  const taken = useMemo(
    () => takenMonths(rounds, programRankingIds, programYear),
    [programRankingIds, programYear, rounds]
  )

  const resetProgramRows = () => {
    setProgramRows([])
    setExpandedMonth(null)
    setProgramError(null)
  }

  const toggleMonth = (month: string) => {
    setProgramMonths((current) =>
      current.includes(month) ? current.filter((item) => item !== month) : [...current, month]
    )
    resetProgramRows()
  }

  const handleBuild = () => {
    const months = programMonths.filter(
      (month) => month.startsWith(`${programYear}-`) && !taken.has(month)
    )
    if (!months.length) {
      setProgramError("Escolha os meses.")
      return
    }
    setProgramError(null)
    setProgramRows(buildProgramRows(rounds, programRankingIds, months))
  }

  const handleProgramSave = async () => {
    const problems: string[] = []
    for (const row of programRows) {
      const dates = inputsToDates(row.inputs)
      const problem = dates ? roundDatesProblem(dates) : "Preencha todas as datas."
      if (problem) problems.push(`${row.title}: ${problem}`)
    }
    if (problems.length) {
      setProgramError(problems.join("\n"))
      return
    }
    if (programCategory === "all") {
      const confirmed = await dialog.confirm({
        title: `Programar ${programRows.length} rodada(s) em todas as categorias?`,
        description: "Cada categoria ativa recebe as mesmas datas. Dá para ajustar cada uma depois.",
        confirmLabel: "Programar",
      })
      if (!confirmed) return
    }
    setProgramSaving(true)
    setProgramError(null)
    const response = await apiPost<{ created: number; opened: number }>("/api/admin/rounds", {
      ranking_id: programCategory === "all" ? "all" : Number(programCategory),
      rounds: programRows.map((row) => ({
        reference_month: row.referenceMonth,
        ...inputsToPayload(row.inputs),
      })),
    })
    setProgramSaving(false)
    if (!response.ok) {
      setProgramError(response.message)
      return
    }
    setMessage(
      `${response.data.created} rodada(s) programada(s).${
        response.data.opened ? ` ${response.data.opened} já abriu.` : ""
      }`
    )
    setProgramMonths([])
    resetProgramRows()
    setProgramOpen(false)
    await load()
  }

  // "Ajustar datas e abrir" (atrasada): já vem com as datas empurradas pelo
  // atraso e com as seguintes marcadas para empurrar junto (R5, R12).
  const startEdit = (item: AdminRoundItem, suggest = false) => {
    const original = datesToInputs(itemDates(item))
    const suggestion = suggest ? lateSuggestion(item, new Date()) : null
    const days = suggestion?.days ?? 0
    setEditing({
      id: item.id,
      inputs: days && suggestion ? suggestion.inputs : original,
      original,
      cascade: days > 0,
      applyToOthers: false,
      suggestedDays: days,
    })
    setEditError(null)
    setActionError(null)
  }

  const preview = useMemo(
    () => (editing ? editPreview(rounds, editing.id, editing.inputs, editing.cascade) : null),
    [editing, rounds]
  )

  // As outras categorias com rodada programada no mesmo mês (6.4), como a rota
  // decide: só as ativas; aberta, fechada ou sem a rodada ficam de fora.
  const sameDates = useMemo(() => {
    const item = editing ? rounds.find((round) => round.id === editing.id) : undefined
    if (!item || item.state !== "programada" || !item.ranking) return null
    const categories = data?.activeCategories ?? []
    const plan = planSameDatesForOthers({
      month: item.referenceMonth,
      editedRankingId: item.ranking.id,
      rounds: rounds.flatMap((round) =>
        round.ranking
          ? [{ id: round.id, rankingId: round.ranking.id, month: round.referenceMonth, status: STATUS_OF[round.state] }]
          : []
      ),
      categories,
    })
    const names = plan.targets.map((target) => categories.find((category) => category.id === target.rankingId)?.name ?? "")
    return { when: monthSlashYear(item.referenceMonth), names, skipped: plan.skipped }
  }, [editing, rounds, data])

  const handleEditSave = async () => {
    if (!editing || !preview || preview.problem) return
    setEditSaving(true)
    setEditError(null)
    const applyToOthers = editing.applyToOthers && Boolean(sameDates?.names.length)
    const response = await apiPatch<{
      updated: number[]
      days: number
      others: { updated: string[]; skipped: SkippedCategory[] } | null
    }>(`/api/admin/rounds/${editing.id}`, { ...inputsToPayload(editing.inputs), cascade: editing.cascade, applyToOthers })
    setEditSaving(false)
    if (!response.ok) {
      setEditError(response.message)
      return
    }
    const count = response.data.updated.length
    const others = response.data.others
    setMessage(
      [
        count > 1 ? `Datas salvas (${count} rodadas).` : "Datas salvas.",
        others?.updated.length ? `Mesmas datas em ${others.updated.join(", ")}.` : "",
        others?.skipped.length ? `Ficaram de fora: ${skippedText(others.skipped)}.` : "",
      ]
        .filter(Boolean)
        .join(" ")
    )
    setEditing(null)
    await load()
  }

  const handleOpenNow = async (item: AdminRoundItem) => {
    const confirmed = await dialog.confirm({
      title: `Abrir a ${item.label} agora?`,
      description: `${categoryName(item)}: os jogadores já poderão desafiar, conforme as datas da rodada.`,
      confirmLabel: "Abrir agora",
    })
    if (!confirmed) return
    setBusyId(item.id)
    setActionError(null)
    const response = await apiPost<{ message: string }>(`/api/admin/rounds/${item.id}/open`)
    setBusyId(null)
    if (!response.ok) {
      setActionError(response.message)
      return
    }
    setMessage(`${categoryName(item)}: ${response.data.message}`)
    await load()
  }

  const handleDelete = async (item: AdminRoundItem) => {
    const confirmed = await dialog.confirm({
      title: `Excluir a ${item.label}?`,
      description: `${categoryName(item)}: a rodada programada sai da lista. Dá para programar de novo depois.`,
      confirmLabel: "Excluir",
      destructive: true,
    })
    if (!confirmed) return
    setBusyId(item.id)
    setActionError(null)
    const response = await apiDelete(`/api/admin/rounds/${item.id}`)
    setBusyId(null)
    if (!response.ok) {
      setActionError(response.message)
      return
    }
    setMessage("Rodada excluída.")
    await load()
  }

  const renderEditForm = (item: AdminRoundItem) => {
    if (!editing || editing.id !== item.id || !preview) return null
    return (
      <div className="mt-3 space-y-3 rounded-md border bg-background p-3">
        <p className="text-sm font-semibold text-foreground">
          {item.label} ({stateText[item.state]})
        </p>
        {item.late ? (
          <p className="text-xs text-muted-foreground">
            {editing.suggestedDays
              ? lateHint(editing.suggestedDays)
              : "O ponto azul já passou. Ajuste as datas: ao salvar, a rodada abre se a data de abrir já tiver chegado."}
          </p>
        ) : null}
        <DateFields
          idPrefix={`edit-${item.id}`}
          inputs={editing.inputs}
          original={editing.original}
          onChange={(inputs) => setEditing((current) => (current ? { ...current, inputs } : current))}
        />
        {preview.cascadeLabel ? (
          <div className="space-y-1">
            <p className="text-xs font-medium text-foreground">Rodadas seguintes:</p>
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={editing.cascade}
                onChange={(event) =>
                  setEditing((current) =>
                    current ? { ...current, cascade: event.target.checked } : current
                  )
                }
              />
              {preview.cascadeLabel}
            </label>
            {editing.cascade ? (
              <ul className="ml-6 space-y-0.5 text-xs text-muted-foreground">
                {preview.followers.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        {sameDates && sameDates.names.length ? (
          <div className="space-y-1">
            <p className="text-xs font-medium text-foreground">Outras categorias:</p>
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={editing.applyToOthers}
                onChange={(event) =>
                  setEditing((current) =>
                    current ? { ...current, applyToOthers: event.target.checked } : current
                  )
                }
              />
              Aplicar as mesmas datas à rodada de {sameDates.when} das outras categorias ({sameDates.names.join(", ")})
            </label>
            {editing.applyToOthers && editing.cascade ? (
              <p className="ml-6 text-xs text-muted-foreground">
                O “Empurrar também” vale só para {categoryName(item)}.
              </p>
            ) : null}
          </div>
        ) : null}
        {sameDates && sameDates.skipped.length > 0 ? (
          <p className="text-xs text-muted-foreground">
            {sameDates.names.length
              ? null
              : `Nenhuma outra categoria pode receber as mesmas datas de ${sameDates.when}. `}
            Ficam de fora: {skippedText(sameDates.skipped)}.
          </p>
        ) : null}
        {preview.problem ? (
          <p className="text-xs text-destructive" role="alert">
            {preview.problem}
          </p>
        ) : null}
        {editError ? (
          <p className="whitespace-pre-line text-xs text-destructive" role="alert">
            {editError}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={handleEditSave} disabled={editSaving || Boolean(preview.problem)}>
            {editSaving ? "Salvando..." : "Salvar"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setEditing(null)} disabled={editSaving}>
            Cancelar
          </Button>
        </div>
      </div>
    )
  }

  const renderRound = (item: AdminRoundItem) => (
    <div key={item.id} className="rounded-lg border bg-muted/40 p-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-foreground">
            {categoryName(item)} · {item.label}
          </p>
          <p className="text-xs text-muted-foreground">{periodText(item)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {item.waiting ? <Badge variant="secondary">esperando</Badge> : null}
          {item.late ? <Badge variant="destructive">atrasada</Badge> : null}
          {isAdmin && item.state !== "fechada" ? (
            <Button size="sm" variant="outline" onClick={() => startEdit(item)}>
              Editar datas
            </Button>
          ) : null}
          {isAdmin && item.state === "programada" ? (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleOpenNow(item)}
                disabled={busyId !== null}
              >
                Abrir agora
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => handleDelete(item)}
                disabled={busyId !== null}
              >
                Excluir
              </Button>
            </>
          ) : null}
        </div>
      </div>
      {renderEditForm(item)}
    </div>
  )

  const warnings = data?.warnings ?? []
  const roundById = new Map(rounds.map((item) => [item.id, item]))

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Rodadas"
        subtitle={
          isAdmin
            ? "Programe, abra e ajuste as rodadas de cada categoria"
            : "Rodadas das suas categorias (só o admin muda)"
        }
        action={
          isAdmin ? (
            <Button onClick={() => setProgramOpen((current) => !current)}>
              Programar rodadas
            </Button>
          ) : null
        }
      />

      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
      {message ? (
        <p className="text-sm text-success" role="status">
          {message}
        </p>
      ) : null}
      {actionError ? (
        <p className="whitespace-pre-line text-sm text-destructive" role="alert">
          {actionError}
        </p>
      ) : null}

      {warnings.length ? (
        <Card className="border-amber-500/60">
          <CardContent className="space-y-3">
            {warnings.map((warning) => {
              const item = roundById.get(warning.roundId)
              return (
                <div
                  key={`${warning.kind}-${warning.roundId}`}
                  className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                >
                  <p className="text-sm text-foreground">⚠ {warning.text}</p>
                  {warning.kind === "esperando" ? (
                    <Button asChild size="sm" variant="outline">
                      <Link href="/ranking">Ir para o Ranking</Link>
                    </Button>
                  ) : isAdmin && item ? (
                    <Button size="sm" variant="outline" onClick={() => startEdit(item, true)}>
                      Ajustar datas e abrir
                    </Button>
                  ) : null}
                </div>
              )
            })}
          </CardContent>
        </Card>
      ) : null}

      {isAdmin && programOpen ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Programar rodadas</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="program-category">Categoria</Label>
                <Select
                  value={programCategory}
                  onValueChange={(value) => {
                    setProgramCategory(value)
                    resetProgramRows()
                  }}
                >
                  <SelectTrigger id="program-category">
                    <SelectValue placeholder="Selecione" />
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
              <div className="space-y-2">
                <Label htmlFor="program-year">Ano</Label>
                <Select
                  value={programYear}
                  onValueChange={(value) => {
                    setProgramYear(value)
                    setProgramMonths([])
                    resetProgramRows()
                  }}
                >
                  <SelectTrigger id="program-year">
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {[thisYear, thisYear + 1].map((year) => (
                      <SelectItem key={year} value={String(year)}>
                        {year}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium text-foreground">Meses</p>
              <div className="flex flex-wrap gap-3">
                {MONTHS.map((name, index) => {
                  const month = `${programYear}-${String(index + 1).padStart(2, "0")}`
                  const already = taken.has(month)
                  return (
                    <label
                      key={month}
                      className={`flex items-center gap-1 text-sm ${already ? "text-muted-foreground line-through" : "text-foreground"}`}
                      title={already ? "Já tem rodada neste mês" : undefined}
                    >
                      <input
                        type="checkbox"
                        checked={!already && programMonths.includes(month)}
                        disabled={already}
                        onChange={() => toggleMonth(month)}
                      />
                      {name}
                    </label>
                  )
                })}
              </div>
              <Button size="sm" variant="outline" onClick={handleBuild}>
                Montar
              </Button>
            </div>

            {programRows.length ? (
              <div className="space-y-2">
                {programRows.map((row) => (
                  <div key={row.referenceMonth} className="rounded-md border bg-muted/40 p-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-sm font-semibold text-foreground">{row.title}</p>
                        <p className="text-xs text-muted-foreground">
                          {(() => {
                            const dates = inputsToDates(row.inputs)
                            return dates ? roundSummary(dates) : "Preencha todas as datas."
                          })()}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setExpandedMonth((current) =>
                            current === row.referenceMonth ? null : row.referenceMonth
                          )
                        }
                      >
                        {expandedMonth === row.referenceMonth ? "Fechar" : "Editar"}
                      </Button>
                    </div>
                    {expandedMonth === row.referenceMonth ? (
                      <div className="mt-3">
                        <DateFields
                          idPrefix={`program-${row.referenceMonth}`}
                          inputs={row.inputs}
                          onChange={(inputs) =>
                            setProgramRows((current) =>
                              current.map((item) =>
                                item.referenceMonth === row.referenceMonth ? { ...item, inputs } : item
                              )
                            )
                          }
                        />
                      </div>
                    ) : null}
                  </div>
                ))}
                <Button onClick={handleProgramSave} disabled={programSaving}>
                  {programSaving
                    ? "Salvando..."
                    : programRows.length === 1
                      ? "Salvar a rodada"
                      : `Salvar as ${programRows.length} rodadas`}
                </Button>
              </div>
            ) : null}

            {programError ? (
              <p className="whitespace-pre-line text-sm text-destructive" role="alert">
                {programError}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <Skeleton key={`round-skeleton-${index}`} className="h-20" />
          ))}
        </div>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Abertas</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {lists.abertas.length ? (
                lists.abertas.map(renderRound)
              ) : (
                <p className="text-sm text-muted-foreground">Nenhuma rodada aberta.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Programadas</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {lists.programadas.length ? (
                lists.programadas.map(renderRound)
              ) : (
                <p className="text-sm text-muted-foreground">Nenhuma rodada programada.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Fechadas (últimas 12)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {lists.fechadas.length ? (
                lists.fechadas.map(renderRound)
              ) : (
                <p className="text-sm text-muted-foreground">Nenhuma rodada fechada.</p>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
