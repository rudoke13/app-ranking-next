"use client"

import { useState } from "react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type { NextAction } from "@/lib/domain/dashboard-player"
import type { ReturnMode } from "@/lib/domain/license-return"
import { apiPost } from "@/lib/http"
import { licenseReturnWhenText } from "@/lib/ui/dashboard-player-text"
import { cn } from "@/lib/utils"

// Janela "Voltar da licença" (spec 2026-12-04-volta-licenca-design.md, Telas):
// o jogador escolhe voltar 1 abaixo de onde saiu ou desafiando quem estiver na
// posição de onde saiu. Vale na abertura da próxima rodada da categoria.
export default function LicenseReturnDialog({
  open,
  onClose,
  onDone,
  action,
  rankingId,
  now,
}: {
  open: boolean
  onClose: () => void
  onDone: () => void
  action: Extract<NextAction, { kind: "suspended" }>
  rankingId: number
  now: Date
}) {
  const [mode, setMode] = useState<ReturnMode | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const from = action.licensePosition ?? 0

  const close = () => {
    setMode(null)
    setError(null)
    onClose()
  }

  const confirm = async () => {
    if (!mode) return
    setSaving(true)
    setError(null)
    const response = await apiPost<{ mode: ReturnMode; requestedAt: string }>(
      `/api/rankings/${rankingId}/license-return`,
      { mode }
    )
    setSaving(false)
    if (!response.ok) {
      setError(response.message)
      return
    }
    setMode(null)
    onDone()
  }

  const options: Array<{ value: ReturnMode; title: string; detail: string | null }> = [
    { value: "below", title: `Voltar em ${from + 1}º (1 abaixo de onde saiu)`, detail: null },
    {
      value: "challenge",
      title: `Desafiar quem estiver em ${from}º na abertura`,
      detail: `Ganhou: fica em ${from}º. Perdeu: fica em ${from + 1}º.`,
    },
  ]

  return (
    <Dialog open={open} onOpenChange={(next) => (!next && !saving ? close() : undefined)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Voltar da licença</DialogTitle>
          <DialogDescription>{licenseReturnWhenText(action, now)}</DialogDescription>
        </DialogHeader>

        <div role="radiogroup" aria-label="Como quer voltar" className="space-y-2">
          {options.map((option) => (
            <label
              key={option.value}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm transition-colors",
                mode === option.value ? "border-primary bg-primary/5" : "hover:bg-muted/40"
              )}
            >
              <input
                type="radio"
                name="license-return-mode"
                value={option.value}
                checked={mode === option.value}
                onChange={() => setMode(option.value)}
                className="mt-0.5 size-4 accent-primary"
              />
              <span className="space-y-0.5">
                <span className="block font-medium text-foreground">{option.title}</span>
                {option.detail ? <span className="block text-muted-foreground">{option.detail}</span> : null}
              </span>
            </label>
          ))}
        </div>

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={confirm} disabled={!mode || saving}>
            {saving ? "Salvando..." : "Confirmar volta"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
