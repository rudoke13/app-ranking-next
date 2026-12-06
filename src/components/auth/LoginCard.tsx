"use client"

import { useState } from "react"
import Link from "next/link"
import { Eye, EyeOff, Loader2 } from "lucide-react"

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
import { homePathFor } from "@/lib/admin-routes"

type LoginCardProps = {
  appName: string
  logoUrl?: string | null
  logoLabel?: string
}

export default function LoginCard({
  appName,
  logoUrl,
  logoLabel = "TCC",
}: LoginCardProps) {
  const [showPassword, setShowPassword] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showForgotLink, setShowForgotLink] = useState(false)

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setIsLoading(true)
    setError(null)
    setShowForgotLink(false)

    const formData = new FormData(event.currentTarget)
    const email = String(formData.get("email") ?? "")
    const password = String(formData.get("password") ?? "")
    // Indo para a próxima página: o botão fica em "Entrando..." até ela abrir.
    let navigating = false

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      })

      const data = await response.json().catch(() => ({}))

      if (!response.ok) {
        setError(data.message ?? "Não foi possível autenticar.")
        setShowForgotLink(data.code === "default_password_disabled")
        return
      }

      // Página inteira: começa limpa; a equipe vai direto ao Painel.
      navigating = true
      window.location.assign(data.mustResetPassword ? "/criar-senha" : homePathFor(data.user?.role))
    } catch {
      setError("Não foi possível autenticar.")
    } finally {
      if (!navigating) setIsLoading(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader className="items-center text-center">
          <div className="mx-auto">
            <UserAvatar
              name={appName}
              src={logoUrl}
              fallbackLabel={logoLabel}
              size={64}
              className="text-base"
            />
          </div>
          <div className="space-y-1">
            <CardTitle className="text-2xl">{appName}</CardTitle>
            <CardDescription>
              Acesse o ranking e acompanhe seus desafios.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <form className="space-y-4" onSubmit={handleSubmit}>
            <div className="space-y-2">
              <Label htmlFor="email">E-mail</Label>
              <Input
                id="email"
                name="email"
                type="email"
                placeholder="voce@tcc.com.br"
                autoComplete="email"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Senha</Label>
              <div className="relative">
                <Input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Digite sua senha"
                  autoComplete="current-password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  className="pr-12"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword ? "Ocultar senha" : "Mostrar senha"
                  }
                >
                  {showPassword ? (
                    <EyeOff className="size-4" />
                  ) : (
                    <Eye className="size-4" />
                  )}
                </Button>
              </div>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">
                Use seu e-mail institucional.
              </span>
              <Link
                href="/forgot-password"
                className="font-medium text-primary hover:text-primary/80"
              >
                Recuperar acesso
              </Link>
            </div>
            {error ? (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            ) : null}
            {error && showForgotLink ? (
              <Link
                href="/forgot-password"
                className="block text-sm font-medium text-primary underline-offset-4 hover:underline"
              >
                Esqueci minha senha
              </Link>
            ) : null}
            <Button type="submit" className="w-full" disabled={isLoading}>
              {isLoading ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="size-4 animate-spin" />
                  Entrando...
                </span>
              ) : (
                "Entrar"
              )}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  )
}
