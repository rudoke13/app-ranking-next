import { formatDayTimeInAppTz } from "@/lib/timezone-client"

const DAY_MS = 24 * 3_600_000

export const formatCountdownLabel = (remainingMs: number) => {
  const totalSeconds = Math.ceil(remainingMs / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const hh = String(hours).padStart(2, "0")
  const mm = String(minutes).padStart(2, "0")
  const ss = String(seconds).padStart(2, "0")
  return hours > 0 ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`
}

// Quando a janela de desafio abre. Faltando mais de 24 h, a data e a hora
// ("Desafios livres abrem em 01/02 às 07:00"), porque uma contagem de centenas
// de horas parece erro. Nas últimas 24 h, a contagem. Já aberta: null.
export function windowOpensLabel(
  label: "Ponto azul" | "Desafios livres",
  opensAt: number,
  now: number
): string | null {
  const remaining = opensAt - now
  if (remaining <= 0) return null
  if (remaining > DAY_MS) {
    const verb = label === "Ponto azul" ? "abre" : "abrem"
    return `${label} ${verb} em ${formatDayTimeInAppTz(new Date(opensAt))}`
  }
  return `${label} em ${formatCountdownLabel(remaining)}`
}
