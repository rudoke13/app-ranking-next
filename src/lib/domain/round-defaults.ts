import { appWallTime } from "@/lib/app-month"

// Janelas padrão de uma rodada nova, no horário de Brasília (03/12/2026).
// Os horários são os que o app já usava; só o fuso mudou (antes era o do servidor).

const parseMonth = (month: string) => {
  const [year, monthNumber] = month.split("-").map(Number)
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  return { year, monthNumber, lastDay }
}

// Rodada criada pelo admin em "Rodadas".
export function newRoundDefaultWindows(month: string) {
  const { year, monthNumber, lastDay } = parseMonth(month)
  const at = (day: number, hour: number, minute: number) =>
    appWallTime(year, monthNumber, day, hour, minute)
  return {
    roundOpensAt: at(1, 0, 0),
    blueStart: at(1, 7, 0),
    blueEnd: at(1, 23, 59),
    openStart: at(1, 9, 0),
    openEnd: at(lastDay, 23, 59),
    deadline: at(lastDay, 23, 59),
  }
}

// Rodada aberta pelo Fechar mês quando não há rodada anterior para copiar.
export function rolloverDefaultWindows(month: string) {
  const { year, monthNumber } = parseMonth(month)
  const at = (day: number, hour: number, minute: number) =>
    appWallTime(year, monthNumber, day, hour, minute)
  return {
    blueStart: at(1, 7, 0),
    blueEnd: at(1, 23, 59),
    openStart: at(2, 7, 0),
    openEnd: at(3, 23, 59),
    deadline: at(1, 23, 59),
  }
}

// N-ésimo dia útil (segunda a sexta) do mês. O dia da semana da data no
// calendário não depende de fuso.
const businessDay = (year: number, monthNumber: number, index: number) => {
  let count = 0
  for (let day = 1; day <= 31; day++) {
    const weekday = new Date(Date.UTC(year, monthNumber - 1, day)).getUTCDay()
    if (weekday !== 0 && weekday !== 6) count += 1
    if (count === index) return day
  }
  return 1
}

// Sugestão da tela "Programar datas": rodada do dia 1 às 07:00 ao último dia às
// 23:59; ponto azul no 1º dia útil; desafios livres no 2º dia útil.
export function scheduleFormDefaults(month: string) {
  const { year, monthNumber, lastDay } = parseMonth(month)
  const at = (day: number, hour: number, minute: number) =>
    appWallTime(year, monthNumber, day, hour, minute)
  const blueDay = businessDay(year, monthNumber, 1)
  const freeDay = businessDay(year, monthNumber, 2)
  return {
    roundOpen: at(1, 7, 0),
    roundClose: at(lastDay, 23, 59),
    blueOpen: at(blueDay, 7, 0),
    blueClose: at(blueDay, 23, 59),
    openStart: at(freeDay, 7, 0),
    openEnd: at(freeDay, 23, 59),
  }
}
