"use client"

import { useState } from "react"
import { LogOut } from "lucide-react"

import { Button } from "@/components/ui/button"

export default function LogoutButton() {
  const [isLoading, setIsLoading] = useState(false)

  const handleLogout = async () => {
    setIsLoading(true)

    try {
      await fetch("/api/auth/logout", { method: "POST" })
    } finally {
      // Recarrega a página inteira: nada do usuário que saiu (listas guardadas
      // na aba) passa para quem entrar depois.
      window.location.assign("/login")
    }
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="gap-2"
      onClick={handleLogout}
      disabled={isLoading}
    >
      <LogOut className="size-4" />
      {isLoading ? "Saindo..." : "Sair"}
    </Button>
  )
}
