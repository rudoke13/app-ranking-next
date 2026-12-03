// Roda uma vez quando o servidor sobe, antes de qualquer requisição.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return
  const { forceServerUtc } = await import("@/lib/server-time-zone")
  forceServerUtc()
}
