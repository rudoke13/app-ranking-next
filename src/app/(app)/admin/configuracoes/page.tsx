"use client"

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react"
import Image from "next/image"

import { useDialog } from "@/components/app/DialogProvider"
import SectionTitle from "@/components/app/SectionTitle"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { apiGet, apiPatch, apiPost } from "@/lib/http"
import { MAX_IMAGE_UPLOAD_BYTES } from "@/lib/storage/upload-limits"

type AppSettingsData = {
  appName: string | null
  logoUrl: string | null
  faviconUrl: string | null
  pwaIconUrl: string | null
  maintenanceEnabled: boolean
  maintenanceMessage: string | null
}

type RankingItem = {
  id: number
  name: string
  slug: string
  description: string | null
  isActive: boolean
  onlyForEnrolledPlayers: boolean
  activePlayers: number
  // Regras da categoria (6.3).
  challengeRange: number
  hasAccessChallenge: boolean
  accessFromPosition: number | null
  inCloseAll: boolean
}

type RulesDraft = {
  id: number
  challengeRange: string
  hasAccess: boolean
  accessFrom: string
  inCloseAll: boolean
}

type PresignResponse = {
  ok: boolean
  uploadUrl: string
  publicUrl: string
  message?: string
}

const MAX_FILE_SIZE = MAX_IMAGE_UPLOAD_BYTES
const ALLOWED_TYPES = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/svg+xml",
  "image/x-icon",
]

type BrandingKind = "logo" | "favicon" | "pwa"
type BrandingField = "logoUrl" | "faviconUrl" | "pwaIconUrl"

const brandingMeta: Record<
  BrandingKind,
  { label: string; hint: string; field: BrandingField }
> = {
  logo: {
    label: "Logo do app",
    hint: "Recomendado 512x512 em PNG ou WEBP.",
    field: "logoUrl",
  },
  favicon: {
    label: "Favicon",
    hint: "Recomendado 32x32 em PNG, SVG ou ICO.",
    field: "faviconUrl",
  },
  pwa: {
    label: "Ícone PWA",
    hint: "Recomendado 512x512 em PNG.",
    field: "pwaIconUrl",
  },
}

export default function AdminConfiguracoesPage() {
  const [settings, setSettings] = useState<AppSettingsData>({
    appName: "",
    logoUrl: null,
    faviconUrl: null,
    pwaIconUrl: null,
    maintenanceEnabled: false,
    maintenanceMessage: "",
  })
  const [rankings, setRankings] = useState<RankingItem[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [maintenanceSaving, setMaintenanceSaving] = useState(false)
  const dialog = useDialog()
  const [uploading, setUploading] = useState<Record<BrandingKind, boolean>>({
    logo: false,
    favicon: false,
    pwa: false,
  })
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [createName, setCreateName] = useState("")
  const [createDescription, setCreateDescription] = useState("")
  const [creating, setCreating] = useState(false)
  const [editingRankingId, setEditingRankingId] = useState<number | null>(null)
  const [rulesEditing, setRulesEditing] = useState<RulesDraft | null>(null)
  const [rulesSaving, setRulesSaving] = useState(false)
  const [editName, setEditName] = useState("")
  const [editDescription, setEditDescription] = useState("")
  const [editingRanking, setEditingRanking] = useState(false)

  const loadData = async () => {
    setLoading(true)
    setError(null)
    setSuccess(null)

    const [settingsResponse, rankingsResponse] = await Promise.all([
      apiGet<AppSettingsData>("/api/admin/app-settings"),
      apiGet<RankingItem[]>("/api/admin/rankings"),
    ])

    if (!settingsResponse.ok) {
      setError(settingsResponse.message)
    } else {
      setSettings({
        appName: settingsResponse.data.appName ?? "",
        logoUrl: settingsResponse.data.logoUrl ?? null,
        faviconUrl: settingsResponse.data.faviconUrl ?? null,
        pwaIconUrl: settingsResponse.data.pwaIconUrl ?? null,
        maintenanceEnabled: settingsResponse.data.maintenanceEnabled ?? false,
        maintenanceMessage: settingsResponse.data.maintenanceMessage ?? "",
      })
    }

    if (rankingsResponse.ok) {
      setRankings(rankingsResponse.data)
    } else {
      setError(rankingsResponse.message)
    }

    setLoading(false)
  }

  useEffect(() => {
    loadData()
  }, [])

  // Manutenção (6.8): vale na hora, com confirmação; o "Salvar configurações"
  // fica para nome, imagens e a mensagem.
  const handleToggleMaintenance = async () => {
    const next = !settings.maintenanceEnabled
    const confirmed = await dialog.confirm(
      next
        ? {
            title: "Colocar em manutenção?",
            description: "Na hora, só o admin consegue entrar no app. Os jogadores veem a mensagem de manutenção salva.",
            confirmLabel: "Colocar em manutenção",
            destructive: true,
          }
        : {
            title: "Voltar ao ar?",
            description: "Na hora, todos voltam a entrar no app.",
            confirmLabel: "Voltar ao ar",
          }
    )
    if (!confirmed) return
    setMaintenanceSaving(true)
    setError(null)
    setSuccess(null)
    const response = await apiPatch<AppSettingsData>("/api/admin/app-settings", { maintenanceEnabled: next })
    setMaintenanceSaving(false)
    if (!response.ok) {
      setError(response.message)
      return
    }
    setSettings((current) => ({ ...current, maintenanceEnabled: response.data.maintenanceEnabled ?? next }))
    setSuccess(next ? "App em manutenção." : "App de volta ao ar.")
  }

  const handleSave = async () => {
    setSaving(true)
    setError(null)
    setSuccess(null)

    const response = await apiPatch<AppSettingsData>(
      "/api/admin/app-settings",
      {
        appName: settings.appName,
        logoUrl: settings.logoUrl,
        faviconUrl: settings.faviconUrl,
        pwaIconUrl: settings.pwaIconUrl,
        maintenanceMessage: settings.maintenanceMessage,
      }
    )

    if (!response.ok) {
      setError(response.message)
      setSaving(false)
      return
    }

    setSettings({
      appName: response.data.appName ?? "",
      logoUrl: response.data.logoUrl ?? null,
      faviconUrl: response.data.faviconUrl ?? null,
      pwaIconUrl: response.data.pwaIconUrl ?? null,
      maintenanceEnabled: response.data.maintenanceEnabled ?? false,
      maintenanceMessage: response.data.maintenanceMessage ?? "",
    })
    setSuccess("Configurações salvas com sucesso.")
    setSaving(false)
  }

  const updateSettingField = async (
    field: BrandingField,
    value: string | null
  ) => {
    setError(null)
    setSuccess(null)

    const response = await apiPatch<AppSettingsData>(
      "/api/admin/app-settings",
      {
        [field]: value ?? "",
      }
    )

    if (!response.ok) {
      setError(response.message)
      return false
    }

    setSettings({
      appName: response.data.appName ?? "",
      logoUrl: response.data.logoUrl ?? null,
      faviconUrl: response.data.faviconUrl ?? null,
      pwaIconUrl: response.data.pwaIconUrl ?? null,
      maintenanceEnabled: response.data.maintenanceEnabled ?? false,
      maintenanceMessage: response.data.maintenanceMessage ?? "",
    })
    return true
  }

  const handleUpload = async (kind: BrandingKind, file: File) => {
    if (!ALLOWED_TYPES.includes(file.type)) {
      setError("Envie uma imagem JPG, PNG, WEBP, SVG ou ICO.")
      return
    }

    if (file.size > MAX_FILE_SIZE) {
      setError("A imagem deve ter no máximo 2MB.")
      return
    }

    setUploading((current) => ({ ...current, [kind]: true }))
    setError(null)
    setSuccess(null)

    try {
      const presignResponse = await fetch("/api/storage/branding/presign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contentType: file.type, kind, size: file.size }),
      })

      let presignData: PresignResponse | null = null
      try {
        presignData = (await presignResponse.json()) as PresignResponse
      } catch {
        presignData = null
      }

      if (!presignResponse.ok || !presignData?.ok) {
        throw new Error(
          presignData?.message ?? "Não foi possível gerar o link de upload."
        )
      }

      const uploadResponse = await fetch(presignData.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      })

      if (!uploadResponse.ok) {
        throw new Error("Falha ao enviar a imagem.")
      }

      const field = brandingMeta[kind].field
      const success = await updateSettingField(field, presignData.publicUrl)
      if (success) {
        setSuccess("Imagem atualizada com sucesso.")
      }
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : "Erro ao enviar a imagem."
      )
    } finally {
      setUploading((current) => ({ ...current, [kind]: false }))
    }
  }

  const handleCreateRanking = async () => {
    if (!createName.trim()) {
      setError("Informe o nome da categoria.")
      return
    }

    setCreating(true)
    setError(null)
    setSuccess(null)

    const response = await apiPost<RankingItem>("/api/admin/rankings", {
      name: createName.trim(),
      description: createDescription.trim() || null,
    })

    if (!response.ok) {
      setError(response.message)
      setCreating(false)
      return
    }

    setRankings((current) =>
      [...current, response.data].sort((a, b) =>
        a.name.localeCompare(b.name)
      )
    )
    setCreateName("")
    setCreateDescription("")
    setSuccess("Categoria criada com sucesso.")
    setCreating(false)
  }

  const handleToggleRanking = async (ranking: RankingItem) => {
    setError(null)
    setSuccess(null)

    const response = await apiPatch<RankingItem>(
      `/api/admin/rankings/${ranking.id}`,
      {
        isActive: !ranking.isActive,
      }
    )

    if (!response.ok) {
      setError(response.message)
      return
    }

    setRankings((current) =>
      current.map((item) =>
        item.id === ranking.id
          ? { ...item, isActive: response.data.isActive }
          : item
      )
    )
  }

  const handleToggleOnlyForEnrolled = async (ranking: RankingItem) => {
    setError(null)
    setSuccess(null)

    const response = await apiPatch<RankingItem>(
      `/api/admin/rankings/${ranking.id}`,
      {
        onlyForEnrolledPlayers: !ranking.onlyForEnrolledPlayers,
      }
    )

    if (!response.ok) {
      setError(response.message)
      return
    }

    setRankings((current) =>
      current.map((item) =>
        item.id === ranking.id
          ? {
              ...item,
              onlyForEnrolledPlayers: response.data.onlyForEnrolledPlayers,
            }
          : item
      )
    )
  }

  const handleStartEditRanking = (ranking: RankingItem) => {
    setEditingRankingId(ranking.id)
    setEditName(ranking.name)
    setEditDescription(ranking.description ?? "")
    setError(null)
    setSuccess(null)
  }

  const handleCancelEditRanking = () => {
    setEditingRankingId(null)
    setEditName("")
    setEditDescription("")
    setEditingRanking(false)
  }

  const handleSaveEditRanking = async () => {
    if (!editingRankingId) return
    if (!editName.trim()) {
      setError("Informe o nome da categoria.")
      return
    }

    setEditingRanking(true)
    setError(null)
    setSuccess(null)

    const response = await apiPatch<RankingItem>(
      `/api/admin/rankings/${editingRankingId}`,
      {
        name: editName.trim(),
        description: editDescription.trim() || null,
      }
    )

    if (!response.ok) {
      setError(response.message)
      setEditingRanking(false)
      return
    }

    setRankings((current) =>
      current.map((item) =>
        item.id === editingRankingId
          ? {
              ...item,
              name: response.data.name,
              description: response.data.description,
            }
          : item
      )
    )
    setSuccess("Categoria atualizada com sucesso.")
    handleCancelEditRanking()
  }

  // Regras da categoria (6.3): valem para os próximos desafios e para o
  // próximo Salvar da rodada.
  const handleSaveRules = async () => {
    if (!rulesEditing) return
    const range = Number(rulesEditing.challengeRange)
    const accessFrom = rulesEditing.accessFrom.trim() ? Number(rulesEditing.accessFrom) : null
    if (!Number.isInteger(range) || range < 1 || range > 50) {
      setError("Alcance do desafio: de 1 a 50 posições.")
      return
    }
    if (accessFrom !== null && (!Number.isInteger(accessFrom) || accessFrom < 1 || accessFrom > 999)) {
      setError("Posição do acesso inválida.")
      return
    }
    if (rulesEditing.hasAccess && accessFrom === null) {
      setError("Informe a posição do acesso.")
      return
    }
    setRulesSaving(true)
    setError(null)
    setSuccess(null)
    const response = await apiPatch<RankingItem>(`/api/admin/rankings/${rulesEditing.id}`, {
      challengeRange: range,
      hasAccessChallenge: rulesEditing.hasAccess,
      accessFromPosition: accessFrom,
      inCloseAll: rulesEditing.inCloseAll,
    })
    setRulesSaving(false)
    if (!response.ok) {
      setError(response.message)
      return
    }
    const id = rulesEditing.id
    setRankings((current) =>
      current.map((item) =>
        item.id === id
          ? {
              ...item,
              challengeRange: response.data.challengeRange,
              hasAccessChallenge: response.data.hasAccessChallenge,
              accessFromPosition: response.data.accessFromPosition,
              inCloseAll: response.data.inCloseAll,
            }
          : item
      )
    )
    setSuccess("Regras da categoria salvas.")
    setRulesEditing(null)
  }

  const renderRules = (ranking: RankingItem) => {
    const draft = rulesEditing?.id === ranking.id ? rulesEditing : null
    if (!draft) {
      return (
        <div className="space-y-1 rounded-md border bg-background/60 p-3 text-xs text-muted-foreground">
          <p className="font-medium text-foreground">Regras da categoria</p>
          <p>Alcance do desafio: até {ranking.challengeRange} posições acima</p>
          <p>
            Desafio de acesso:{" "}
            {ranking.hasAccessChallenge && ranking.accessFromPosition
              ? `sim, a partir da posição ${ranking.accessFromPosition}`
              : "não"}
          </p>
          <p>Entra no “Fechar todas”: {ranking.inCloseAll ? "sim" : "não"}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-1"
            onClick={() =>
              setRulesEditing({
                id: ranking.id,
                challengeRange: String(ranking.challengeRange),
                hasAccess: ranking.hasAccessChallenge,
                accessFrom: ranking.accessFromPosition ? String(ranking.accessFromPosition) : "",
                inCloseAll: ranking.inCloseAll,
              })
            }
            disabled={Boolean(rulesEditing) || rulesSaving}
          >
            Editar regras
          </Button>
        </div>
      )
    }
    const update = (patch: Partial<RulesDraft>) =>
      setRulesEditing((current) => (current ? { ...current, ...patch } : current))
    return (
      <div className="space-y-3 rounded-md border bg-background/60 p-3 text-xs">
        <p className="font-medium text-foreground">Regras da categoria</p>
        <div className="space-y-1">
          <Label className="text-xs">Alcance do desafio (posições acima)</Label>
          <Input
            type="number"
            min={1}
            max={50}
            value={draft.challengeRange}
            onChange={(event) => update({ challengeRange: event.target.value })}
          />
        </div>
        <label className="flex items-center gap-2 text-foreground">
          <input
            type="checkbox"
            checked={draft.hasAccess}
            onChange={(event) => update({ hasAccess: event.target.checked })}
          />
          Desafio de acesso (quem entra desafia a partir de uma posição)
        </label>
        {draft.hasAccess ? (
          <div className="space-y-1">
            <Label className="text-xs">Acesso: a partir da posição</Label>
            <Input
              type="number"
              min={1}
              value={draft.accessFrom}
              onChange={(event) => update({ accessFrom: event.target.value })}
            />
          </div>
        ) : null}
        <label className="flex items-center gap-2 text-foreground">
          <input
            type="checkbox"
            checked={draft.inCloseAll}
            onChange={(event) => update({ inCloseAll: event.target.checked })}
          />
          Entra no “Fechar todas”
        </label>
        <p className="text-muted-foreground">Vale para os próximos desafios e para o próximo Salvar da rodada.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={handleSaveRules} disabled={rulesSaving}>
            {rulesSaving ? "Salvando..." : "Salvar regras"}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setRulesEditing(null)} disabled={rulesSaving}>
            Cancelar
          </Button>
        </div>
      </div>
    )
  }

  const BrandingUploader = ({
    kind,
  }: {
    kind: BrandingKind
  }) => {
    const inputRef = useRef<HTMLInputElement>(null)
    const meta = brandingMeta[kind]
    const currentUrl = settings[meta.field] as string | null
    const isUploading = uploading[kind]

    const handleSelect = (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0]
      if (!file) return
      handleUpload(kind, file)
      event.target.value = ""
    }

    return (
      <div className="flex flex-col gap-3 rounded-xl border bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <div className="relative flex size-16 items-center justify-center overflow-hidden rounded-lg border bg-background">
            {currentUrl ? (
              <Image
                src={currentUrl}
                alt={meta.label}
                fill
                unoptimized
                sizes="64px"
                className="object-cover"
              />
            ) : (
              <span className="text-xs text-muted-foreground">Sem imagem</span>
            )}
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-foreground">
              {meta.label}
            </p>
            <p className="text-xs text-muted-foreground">{meta.hint}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept={ALLOWED_TYPES.join(",")}
            className="sr-only"
            onChange={handleSelect}
            aria-label={`Selecionar ${meta.label}`}
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => inputRef.current?.click()}
            disabled={isUploading}
          >
            {isUploading ? "Enviando..." : "Enviar"}
          </Button>
          {currentUrl ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => updateSettingField(meta.field, null)}
              disabled={isUploading}
            >
              Remover
            </Button>
          ) : null}
        </div>
      </div>
    )
  }

  const activeCount = useMemo(
    () => rankings.filter((item) => item.isActive).length,
    [rankings]
  )

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Configurações do aplicativo"
        subtitle="Personalize o app e as categorias"
      />

      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-10 w-60" />
          <Skeleton className="h-56 w-full" />
        </div>
      ) : (
        <>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          {success ? (
            <p className="text-sm text-emerald-600">{success}</p>
          ) : null}

          <Tabs defaultValue="app">
            <TabsList>
              <TabsTrigger value="app">Aplicativo</TabsTrigger>
              <TabsTrigger value="rankings">Categorias</TabsTrigger>
            </TabsList>

            <TabsContent value="app" className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Identidade do app</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <Label>Nome do aplicativo</Label>
                    <Input
                      value={settings.appName ?? ""}
                      onChange={(event) =>
                        setSettings((current) => ({
                          ...current,
                          appName: event.target.value,
                        }))
                      }
                    />
                  </div>

                  <div className="space-y-3">
                    <BrandingUploader kind="logo" />
                    <BrandingUploader kind="favicon" />
                    <BrandingUploader kind="pwa" />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Modo manutenção</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-foreground">
                          Status do app
                        </p>
                        <Badge
                          className={
                            settings.maintenanceEnabled
                              ? "border-transparent bg-destructive text-white"
                              : "border-transparent bg-emerald-600 text-white"
                          }
                        >
                          {settings.maintenanceEnabled ? "Em manutenção" : "App no ar"}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Em manutenção, só o admin consegue entrar no app. Vale na hora.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant={settings.maintenanceEnabled ? "default" : "destructive"}
                      onClick={handleToggleMaintenance}
                      disabled={maintenanceSaving}
                    >
                      {maintenanceSaving
                        ? "Salvando..."
                        : settings.maintenanceEnabled
                          ? "Voltar ao ar"
                          : "Colocar em manutenção"}
                    </Button>
                  </div>
                  <div className="space-y-2">
                    <Label>Mensagem de manutenção</Label>
                    <textarea
                      className="min-h-[96px] w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground shadow-sm"
                      value={settings.maintenanceMessage ?? ""}
                      onChange={(event) =>
                        setSettings((current) => ({
                          ...current,
                          maintenanceMessage: event.target.value,
                        }))
                      }
                    />
                  </div>
                </CardContent>
              </Card>

              <div className="flex justify-end">
                <Button onClick={handleSave} disabled={saving}>
                  {saving ? "Salvando..." : "Salvar configurações"}
                </Button>
              </div>
            </TabsContent>

            <TabsContent value="rankings" className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Criar categoria</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label>Nome</Label>
                      <Input
                        value={createName}
                        onChange={(event) => setCreateName(event.target.value)}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Descrição</Label>
                      <Input
                        value={createDescription}
                        onChange={(event) =>
                          setCreateDescription(event.target.value)
                        }
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <Button onClick={handleCreateRanking} disabled={creating}>
                      {creating ? "Criando..." : "Criar categoria"}
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    Categorias cadastradas
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {rankings.map((ranking) => (
                    <div
                      key={ranking.id}
                      className="flex flex-col gap-3 rounded-lg border bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="w-full space-y-2">
                        {editingRankingId === ranking.id ? (
                          <>
                            <div className="space-y-1">
                              <Label className="text-xs">Nome</Label>
                              <Input
                                value={editName}
                                onChange={(event) =>
                                  setEditName(event.target.value)
                                }
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">Descrição</Label>
                              <Input
                                value={editDescription}
                                onChange={(event) =>
                                  setEditDescription(event.target.value)
                                }
                              />
                            </div>
                            <p className="text-[11px] text-muted-foreground">
                              slug: {ranking.slug}
                            </p>
                          </>
                        ) : (
                          <>
                            <p className="text-sm font-semibold text-foreground">
                              {ranking.name}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {ranking.description ?? "Sem descrição"}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              slug: {ranking.slug}
                            </p>
                          </>
                        )}
                        {renderRules(ranking)}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={ranking.isActive ? "secondary" : "outline"}
                        >
                          {ranking.isActive ? "Ativo" : "Inativo"}
                        </Badge>
                        <Badge variant="secondary">
                          {ranking.activePlayers} ativos
                        </Badge>
                        <Badge
                          variant={
                            ranking.onlyForEnrolledPlayers
                              ? "secondary"
                              : "outline"
                          }
                        >
                          {ranking.onlyForEnrolledPlayers
                            ? "Somente inscritos"
                            : "Pública"}
                        </Badge>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleToggleOnlyForEnrolled(ranking)}
                          disabled={
                            editingRankingId === ranking.id || editingRanking
                          }
                        >
                          {ranking.onlyForEnrolledPlayers
                            ? "Mostrar para todos"
                            : "Mostrar só para inscritos"}
                        </Button>
                        <Button
                          type="button"
                          variant={ranking.isActive ? "outline" : "default"}
                          size="sm"
                          onClick={() => handleToggleRanking(ranking)}
                          disabled={
                            editingRankingId === ranking.id || editingRanking
                          }
                        >
                          {ranking.isActive ? "Inativar" : "Ativar"}
                        </Button>
                        {editingRankingId === ranking.id ? (
                          <>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={handleCancelEditRanking}
                              disabled={editingRanking}
                            >
                              Cancelar
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              onClick={handleSaveEditRanking}
                              disabled={editingRanking}
                            >
                              {editingRanking ? "Salvando..." : "Salvar"}
                            </Button>
                          </>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => handleStartEditRanking(ranking)}
                            disabled={editingRanking}
                          >
                            Editar
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                  {!rankings.length ? (
                    <p className="text-sm text-muted-foreground">
                      Nenhuma categoria cadastrada.
                    </p>
                  ) : null}
                </CardContent>
              </Card>

              <p className="text-xs text-muted-foreground">
                {activeCount} categorias ativas.
              </p>
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  )
}
