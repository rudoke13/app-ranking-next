"use client"

import { useState } from "react"
import { Eye, EyeOff, Loader2 } from "lucide-react"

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

type ProfileFormData = {
  firstName: string
  lastName: string
  nickname: string
  email: string
  phone: string
  birthDate: string
}

type ProfileFormProps = {
  initialData: ProfileFormData
}

export default function ProfileForm({ initialData }: ProfileFormProps) {
  const [savedData, setSavedData] = useState<ProfileFormData>(initialData)
  const [form, setForm] = useState<ProfileFormData>(initialData)
  const [currentPassword, setCurrentPassword] = useState("")
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [showCurrentPassword, setShowCurrentPassword] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [isEditing, setIsEditing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const handleChange = (field: keyof ProfileFormData) => {
    return (event: React.ChangeEvent<HTMLInputElement>) => {
      setForm((prev) => ({ ...prev, [field]: event.target.value }))
    }
  }

  const emailChanged =
    form.email.trim().toLowerCase() !== savedData.email.trim().toLowerCase()
  const wantsPasswordChange = Boolean(password || confirm)

  const handleSave = async () => {
    setError(null)
    setMessage(null)

    if (wantsPasswordChange) {
      if (password.trim().length < 6) {
        setError("A senha deve ter ao menos 6 caracteres.")
        return
      }
      if (password !== confirm) {
        setError("Senha e confirmação não conferem.")
        return
      }
    }
    if ((wantsPasswordChange || emailChanged) && !currentPassword) {
      setError(
        emailChanged
          ? "Informe sua senha atual para alterar o e-mail."
          : "Informe sua senha atual para alterar a senha."
      )
      return
    }

    setIsSaving(true)

    const payload: Record<string, string | null | undefined> = {
      firstName: form.firstName,
      lastName: form.lastName,
      nickname: form.nickname,
      email: form.email,
      phone: form.phone,
      birthDate: form.birthDate,
    }

    if (emailChanged) {
      payload.currentPassword = currentPassword
    }

    const response = await fetch("/api/users/me", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })

    const data = await response.json().catch(() => null)

    if (!response.ok || !data?.ok) {
      setError(data?.message ?? "Não foi possível atualizar o perfil.")
      setIsSaving(false)
      return
    }

    setSavedData(form)

    if (wantsPasswordChange) {
      const passwordResponse = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword: password }),
      })
      const passwordData = await passwordResponse.json().catch(() => null)
      if (!passwordResponse.ok || !passwordData?.ok) {
        setError(
          `Dados salvos, mas a senha não foi alterada: ${
            passwordData?.message ?? "tente novamente."
          }`
        )
        setIsSaving(false)
        return
      }
    }

    setMessage(
      wantsPasswordChange
        ? "Perfil e senha atualizados."
        : data?.data?.message ?? "Perfil atualizado com sucesso."
    )
    setCurrentPassword("")
    setPassword("")
    setConfirm("")
    setIsEditing(false)
    setIsSaving(false)
  }

  const handleStartEditing = () => {
    setForm(savedData)
    setCurrentPassword("")
    setPassword("")
    setConfirm("")
    setError(null)
    setMessage(null)
    setIsEditing(true)
  }

  const handleCancelEditing = () => {
    setForm(savedData)
    setCurrentPassword("")
    setPassword("")
    setConfirm("")
    setShowCurrentPassword(false)
    setShowPassword(false)
    setShowConfirm(false)
    setError(null)
    setIsEditing(false)
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div className="space-y-1">
            <CardTitle>Perfil</CardTitle>
            <CardDescription>
              {isEditing
                ? "Atualize suas informações basicas."
                : "Clique em editar para alterar seus dados."}
            </CardDescription>
          </div>
          {!isEditing ? (
            <Button type="button" variant="outline" onClick={handleStartEditing}>
              Editar perfil
            </Button>
          ) : null}
        </CardHeader>

        {isEditing ? (
          <CardContent className="space-y-8">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="nome">Nome</Label>
                <Input
                  id="nome"
                  value={form.firstName}
                  onChange={handleChange("firstName")}
                  placeholder="Nome"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="sobrenome">Sobrenome</Label>
                <Input
                  id="sobrenome"
                  value={form.lastName}
                  onChange={handleChange("lastName")}
                  placeholder="Sobrenome"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="apelido">Apelido</Label>
                <Input
                  id="apelido"
                  value={form.nickname}
                  onChange={handleChange("nickname")}
                  placeholder="Apelido"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="email">E-mail</Label>
                <Input
                  id="email"
                  type="email"
                  value={form.email}
                  onChange={handleChange("email")}
                  placeholder="seu@email.com"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="celular">Celular</Label>
                <Input
                  id="celular"
                  value={form.phone}
                  onChange={handleChange("phone")}
                  placeholder="DDD + número"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="nascimento">Data de nascimento</Label>
                <Input
                  id="nascimento"
                  type="date"
                  value={form.birthDate}
                  onChange={handleChange("birthDate")}
                />
              </div>
            </div>

            <div className="space-y-4">
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-foreground">Senha</h3>
                <p className="text-sm text-muted-foreground">
                  Deixe a nova senha em branco se não quiser alterar. Para
                  trocar a senha ou o e-mail, informe a senha atual.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="senha-atual">
                    Senha atual
                    {emailChanged || wantsPasswordChange ? " (obrigatoria)" : ""}
                  </Label>
                  <div className="relative">
                    <Input
                      id="senha-atual"
                      type={showCurrentPassword ? "text" : "password"}
                      autoComplete="current-password"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={currentPassword}
                      onChange={(event) => setCurrentPassword(event.target.value)}
                      className="pr-12"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      onClick={() => setShowCurrentPassword((prev) => !prev)}
                      aria-label={
                        showCurrentPassword ? "Ocultar senha" : "Mostrar senha"
                      }
                    >
                      {showCurrentPassword ? (
                        <EyeOff className="size-4" />
                      ) : (
                        <Eye className="size-4" />
                      )}
                    </Button>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="nova-senha">Nova senha</Label>
                  <div className="relative">
                    <Input
                      id="nova-senha"
                      type={showPassword ? "text" : "password"}
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      className="pr-12"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                    >
                      {showPassword ? (
                        <EyeOff className="size-4" />
                      ) : (
                        <Eye className="size-4" />
                      )}
                    </Button>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="confirmar-senha">Confirmar senha</Label>
                  <div className="relative">
                    <Input
                      id="confirmar-senha"
                      type={showConfirm ? "text" : "password"}
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={confirm}
                      onChange={(event) => setConfirm(event.target.value)}
                      className="pr-12"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      onClick={() => setShowConfirm((prev) => !prev)}
                      aria-label={showConfirm ? "Ocultar senha" : "Mostrar senha"}
                    >
                      {showConfirm ? (
                        <EyeOff className="size-4" />
                      ) : (
                        <Eye className="size-4" />
                      )}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </CardContent>
        ) : null}
      </Card>

      <div className="flex flex-col items-end gap-3 sm:flex-row sm:items-center sm:justify-end">
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        {message ? (
          <p className="text-sm text-success" role="status">
            {message}
          </p>
        ) : null}
        {isEditing ? (
          <>
            <Button type="button" variant="outline" onClick={handleCancelEditing}>
              Cancelar
            </Button>
            <Button
              type="button"
              className="bg-success text-success-foreground hover:bg-success/90"
              onClick={handleSave}
              disabled={isSaving}
            >
              {isSaving ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="size-4 animate-spin" />
                  Salvando...
                </span>
              ) : (
                "Salvar"
              )}
            </Button>
          </>
        ) : null}
      </div>
    </div>
  )
}
