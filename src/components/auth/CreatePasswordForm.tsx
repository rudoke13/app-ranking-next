"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Eye, EyeOff } from "lucide-react"

import UserAvatar from "@/components/app/UserAvatar"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

const MIN_LENGTH = 6

type CreatePasswordFormProps = {
  appName: string
  logoUrl?: string | null
  // Página inicial do papel: Painel para a equipe, Geral para o jogador.
  homePath: string
}

export default function CreatePasswordForm({ appName, logoUrl, homePath }: CreatePasswordFormProps) {
  const router = useRouter()
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)

    if (password.trim().length < MIN_LENGTH) {
      setError(`A senha deve ter pelo menos ${MIN_LENGTH} caracteres.`)
      return
    }
    if (password !== confirm) {
      setError("Senha e confirmação não conferem.")
      return
    }

    setLoading(true)
    // Indo para a próxima página: o botão fica ocupado até ela abrir.
    let navigating = false
    try {
      const response = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newPassword: password }),
      })
      const payload = await response.json().catch(() => null)
      if (response.status === 401) {
        router.replace("/login")
        return
      }
      if (!response.ok || !payload?.ok) {
        setError(payload?.message ?? "Não foi possível salvar a senha.")
        return
      }
      // Página inteira, direto à página inicial do papel.
      navigating = true
      window.location.assign(homePath)
    } catch {
      setError("Não foi possível salvar a senha.")
    } finally {
      if (!navigating) setLoading(false)
    }
  }

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => null)
    // Como o Sair do topo: recarrega a página inteira.
    window.location.assign("/login")
  }

  const renderPasswordField = (
    id: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    visible: boolean,
    toggle: () => void
  ) => (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          type={visible ? "text" : "password"}
          autoComplete="new-password"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="pr-12"
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          onClick={toggle}
          aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </Button>
      </div>
    </div>
  )

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader className="items-center text-center">
          <div className="mx-auto">
            <UserAvatar
              name={appName}
              src={logoUrl}
              fallbackLabel="TCC"
              size={64}
              className="text-base"
            />
          </div>
          <CardTitle className="text-2xl">Crie sua senha</CardTitle>
          <CardDescription>
            Você entrou com uma senha provisória. Para continuar, crie a sua
            própria senha.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-6" onSubmit={handleSubmit}>
            {renderPasswordField(
              "new-password",
              "Nova senha",
              password,
              setPassword,
              showPassword,
              () => setShowPassword((prev) => !prev)
            )}
            {renderPasswordField(
              "confirm-password",
              "Confirmar senha",
              confirm,
              setConfirm,
              showConfirm,
              () => setShowConfirm((prev) => !prev)
            )}
            {error ? (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            ) : null}
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? "Salvando..." : "Salvar"}
            </Button>
            <button
              type="button"
              onClick={handleLogout}
              className="block w-full text-center text-sm font-medium text-primary hover:text-primary/80"
            >
              Sair
            </button>
          </form>
        </CardContent>
      </Card>
    </main>
  )
}
