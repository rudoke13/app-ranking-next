import { z } from "zod"

import type { RoundDates } from "@/lib/domain/round-schedule"
import { parseAppDateTime } from "@/lib/timezone"

// As 6 datas de uma rodada como a tela manda ("AAAA-MM-DDTHH:mm", horário de
// Brasília, ou ISO com fuso).
export const roundDatesInputSchema = z.object({
  opens_at: z.string().min(1),
  blue_opens_at: z.string().min(1),
  blue_closes_at: z.string().min(1),
  free_opens_at: z.string().min(1),
  free_closes_at: z.string().min(1),
  closes_at: z.string().min(1),
})

export type RoundDatesInput = z.infer<typeof roundDatesInputSchema>

export function parseRoundDatesInput(input: RoundDatesInput): RoundDates | null {
  // "AAAA-MM-DDTHH:mm" vira HH:mm:00 (o normalizador geral põe os segundos do relógio).
  const parse = (value: string) =>
    parseAppDateTime(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? `${value}:00` : value)
  const dates = {
    opensAt: parse(input.opens_at),
    blueOpensAt: parse(input.blue_opens_at),
    blueClosesAt: parse(input.blue_closes_at),
    freeOpensAt: parse(input.free_opens_at),
    freeClosesAt: parse(input.free_closes_at),
    closesAt: parse(input.closes_at),
  }
  if (Object.values(dates).some((value) => !value)) return null
  return dates as RoundDates
}

// Colunas de `rounds` para as datas.
export function roundDateColumns(dates: RoundDates) {
  return {
    round_opens_at: dates.opensAt,
    blue_point_opens_at: dates.blueOpensAt,
    blue_point_closes_at: dates.blueClosesAt,
    open_challenges_at: dates.freeOpensAt,
    open_challenges_end_at: dates.freeClosesAt,
    matches_deadline: dates.closesAt,
  }
}
