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
import { buildTemporaryPasswordMessage } from "@/lib/auth/temporary-password-message"
import { buildWhatsAppUrl, isPlaceholderPhone } from "@/lib/whatsapp"

type TemporaryPasswordDialogProps = {
  open: boolean
  onClose: () => void
  user: { firstName: string; email: string; phone: string | null }
  password: string
}

/**
 * Mostra uma única vez a senha provisória que a equipe definiu, para ser
 * repassada ao jogador (Copiar ou WhatsApp).
 */
export default function TemporaryPasswordDialog({
  open,
  onClose,
  user,
  password,
}: TemporaryPasswordDialogProps) {
  const [copied, setCopied] = useState(false)

  const placeholderPhone = isPlaceholderPhone(user.phone)
  const whatsAppUrl =
    open && !placeholderPhone
      ? buildWhatsAppUrl(
          user.phone,
          buildTemporaryPasswordMessage({
            firstName: user.firstName,
            email: user.email,
            password,
            appUrl: window.location.origin,
          })
        )
      : null

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(password)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setCopied(false)
      onClose()
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Senha provisória de {user.firstName}</DialogTitle>
          <DialogDescription>
            No primeiro acesso, {user.firstName} vai criar a própria senha.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <p
            className="select-all rounded-md border bg-muted px-3 py-2 text-center font-mono text-lg tracking-wider"
            aria-label="Senha provisória"
          >
            {password}
          </p>
          <p className="text-sm font-medium text-destructive">
            Esta senha não será mostrada de novo.
          </p>
          {placeholderPhone ? (
            <p className="text-sm text-muted-foreground">
              O telefone do cadastro parece ser de teste. Corrija antes de enviar.
            </p>
          ) : null}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={handleCopy}>
            {copied ? "Copiada" : "Copiar"}
          </Button>
          {whatsAppUrl ? (
            <Button asChild>
              <a href={whatsAppUrl} target="_blank" rel="noopener noreferrer">
                Enviar no WhatsApp
              </a>
            </Button>
          ) : null}
          <Button variant="ghost" onClick={() => handleOpenChange(false)}>
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
