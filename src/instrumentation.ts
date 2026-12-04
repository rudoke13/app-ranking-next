// Roda uma vez quando o servidor sobe, antes de qualquer requisição.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return
  const { forceServerUtc } = await import("@/lib/server-time-zone")
  forceServerUtc()
  // Rodadas programadas abrem sozinhas na data (spec 2026-12-04, R5).
  const { startRoundAutoOpen } = await import("@/lib/domain/round-auto-open")
  startRoundAutoOpen()
}
