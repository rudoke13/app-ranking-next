// O app conta o mês no horário de Brasília por conta própria (src/lib/app-month.ts),
// mas partes antigas ainda leem a data "local" do processo e supõem UTC.
// Por isso o servidor sempre roda em UTC, mesmo que o painel defina outro fuso.
export function forceServerUtc() {
  process.env.TZ = "UTC"
}
