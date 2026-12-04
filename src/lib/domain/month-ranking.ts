import {
  atualizarRanking,
  type RankingRoundEvent,
  type RankingRoundResult,
} from "@/lib/domain/ranking-round-processor"
import { RankingSimulator } from "@/lib/domain/ranking-simulator"
import { WALKOVER_PENALTY_POSITIONS } from "@/lib/domain/walkover-rules"

// Cálculo do ranking de um mês, sem acesso a banco (regras confirmadas em
// 02/12/2026, ver docs/superpowers/specs/2026-12-02-ranking-calculo-e-fluxo-design.md):
// R2 jogo a jogo do 1º ao último (motor atual) · R3 desempate pela melhor
// posição de início · R5 penalidade de W.O. uma vez, depois dos jogos ·
// R4 quem perde termina abaixo do início · R4c vencedor não passa quem estava
// à frente do adversário dele (vence R4) · R6 só ativos recebem número.

export type MonthMember = {
  userId: number
  membershipId: number
  isSuspended: boolean
  position: number | null
}

export type MonthRankingInput = {
  start: Array<{ userId: number; position: number }>
  members: MonthMember[]
  events: RankingRoundEvent[]
  penalizedUserIds: number[]
  maxPositionsUp: number
  // Nomes para as mensagens de violação (sem nome, aparece o número).
  names?: Map<number, string>
}

export type MonthRankingResult = {
  startOrder: number[]
  active: number[]
  suspended: number[]
  penalties: Array<{ userId: number; before: number; after: number }>
  log: string[]
  violations: string[]
}

const byPositionThenUser = (a: MonthMember, b: MonthMember) =>
  (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER) ||
  a.userId - b.userId

// Lista de partida: a foto de início como está (ou, sem foto, os ativos pela
// posição e depois os suspensos) + quem entrou no mês, no fim, em ordem de inscrição.
export function buildStartOrder(
  start: MonthRankingInput["start"],
  members: MonthMember[]
): number[] {
  const order: number[] = []
  const seen = new Set<number>()
  const push = (userId: number) => {
    if (seen.has(userId)) return
    seen.add(userId)
    order.push(userId)
  }

  if (start.length) {
    ;[...start]
      .sort((a, b) => a.position - b.position || a.userId - b.userId)
      .forEach((row) => push(row.userId))
  } else {
    const sorted = [...members].sort(byPositionThenUser)
    sorted.filter((member) => !member.isSuspended).forEach((member) => push(member.userId))
    sorted.filter((member) => member.isSuspended).forEach((member) => push(member.userId))
  }

  ;[...members]
    .filter((member) => !member.isSuspended && !seen.has(member.userId))
    .sort((a, b) => a.membershipId - b.membershipId)
    .forEach((member) => push(member.userId))

  return order
}

const losersOf = (events: RankingRoundEvent[], inRanking: Set<number>) => {
  const losers = new Set<number>()
  for (const event of events) {
    if (!inRanking.has(event.challengerId) || !inRanking.has(event.challengedId)) continue
    // Volta da licença (spec 2026-12-04-volta-licenca-design.md, R7): quem voltou
    // não cai pela derrota, e no W.O. duplo do jogo de volta ninguém cai.
    if (event.result === "challenger_loss") {
      if (!event.isLicenseReturn) losers.add(event.challengerId)
    } else if (event.result === "challenger_win") losers.add(event.challengedId)
    else if (!event.isLicenseReturn) {
      losers.add(event.challengerId)
      losers.add(event.challengedId)
    }
  }
  return losers
}

// Desafiante que venceu vindo de baixo (na foto de início) → quem ele venceu, e o
// contrário (quem perdeu → quem o venceu). Jogo gravado de cima para baixo não conta.
const challengerWinsOf = (
  events: RankingRoundEvent[],
  inRanking: Set<number>,
  startPosition: Map<number, number>
) => {
  const beaten = new Map<number, number>()
  const beatenBy = new Map<number, number[]>()
  for (const event of events) {
    if (event.result !== "challenger_win") continue
    if (!inRanking.has(event.challengerId) || !inRanking.has(event.challengedId)) continue
    if (startPosition.get(event.challengerId)! <= startPosition.get(event.challengedId)!) continue
    beaten.set(event.challengerId, event.challengedId)
    beatenBy.set(event.challengedId, [...(beatenBy.get(event.challengedId) ?? []), event.challengerId])
  }
  return { beaten, beatenBy }
}

// R4: percorre as posições de 1 a N; cada uma fica com o primeiro da ordem que
// pode ocupá-la (quem não perdeu, ou perdedor com início + 1 <= posição).
// R4c (vence R4): se o escolhido é um desafiante que venceu, entra antes dele quem
// começou à frente do adversário dele e, nos jogos, não caiu para trás do lugar de
// início desse adversário (`fallenTo`) — mesmo um perdedor, que então pode terminar
// acima do início. Entre vários, fica quem tem o melhor início (R3). Se quem entra
// antes perdeu para um desafiante que não perdeu no mês, esse desafiante entra antes
// dele (quem venceu fica na frente de quem perdeu), a não ser que tenha levado a
// penalidade de W.O.
const applyLoserGuarantee = (
  order: number[],
  losers: Set<number>,
  startPosition: Map<number, number>,
  winners: {
    beaten: Map<number, number>
    beatenBy: Map<number, number[]>
    fallenTo: Map<number, number>
    penalized: Set<number>
  }
) => {
  const startOf = (userId: number) => startPosition.get(userId) ?? Number.MAX_SAFE_INTEGER
  const remaining = [...order]
  const result: number[] = []
  // Quem levou a penalidade de W.O. não vem junto: a penalidade continua valendo.
  const winnerAhead = (userId: number) =>
    (winners.beatenBy.get(userId) ?? [])
      .filter(
        (winner) =>
          !losers.has(winner) && !winners.penalized.has(winner) && remaining.includes(winner)
      )
      .sort((a, b) => startOf(a) - startOf(b))[0]
  for (let position = 1; remaining.length; position += 1) {
    let index = remaining.findIndex(
      (userId) => !losers.has(userId) || startOf(userId) + 1 <= position
    )
    if (index === -1) index = 0
    // Cada passo exige um limite (início do derrotado) menor que o anterior: termina
    // mesmo com jogo gravado fora de ordem.
    let ceiling = Number.MAX_SAFE_INTEGER
    for (let defeated = winners.beaten.get(remaining[index]); defeated !== undefined; ) {
      const limit = startOf(defeated)
      if (limit >= ceiling) break
      ceiling = limit
      let ahead = -1
      remaining.forEach((userId, candidate) => {
        const qualifies =
          startOf(userId) < limit &&
          (winners.fallenTo.get(userId) ?? Number.MAX_SAFE_INTEGER) <= limit
        if (qualifies && (ahead === -1 || startOf(userId) < startOf(remaining[ahead]))) {
          ahead = candidate
        }
      })
      if (ahead === -1 || ahead === index) break
      index = ahead
      const winner = winnerAhead(remaining[index])
      if (winner !== undefined) index = remaining.indexOf(winner)
      defeated = winners.beaten.get(remaining[index])
    }
    const [picked] = remaining.splice(index, 1)
    result.push(picked)
  }
  return result
}

// Posição que cada um disputa no R4c (regulamento, item 7.5). Quem desafiou e perdeu,
// ou fez W.O. duplo, disputa a posição para onde deveria cair (início + distância;
// W.O. duplo: início + 1), mesmo que a oscilação o tenha deixado mais acima (caso
// Negrini × Marcelo, nov/2026). Quem levou a penalidade disputa onde ela o deixou, se
// for mais abaixo (a penalidade não é devolvida). Os demais: onde ficaram depois dos
// jogos e da penalidade.
const fallenBeforeGuarantee = (
  positionAfterPenalties: Map<number, number>,
  limits: RankingRoundResult["limitesDeQueda"],
  penalized: Set<number>
) => {
  const fallen = new Map(positionAfterPenalties)
  const due = new Map<number, number>()
  for (const { userId, maximumPosition } of limits ?? []) {
    if (!fallen.has(userId)) continue
    due.set(userId, Math.min(due.get(userId) ?? Number.MAX_SAFE_INTEGER, maximumPosition))
  }
  for (const [userId, position] of due) {
    fallen.set(userId, penalized.has(userId) ? Math.max(fallen.get(userId)!, position) : position)
  }
  return fallen
}

export function calcularRankingDoMes(input: MonthRankingInput): MonthRankingResult {
  const startOrder = buildStartOrder(input.start, input.members)
  const startPosition = new Map(startOrder.map((userId, index) => [userId, index + 1]))

  const calculated = atualizarRanking(
    startOrder.map((userId, index) => ({
      id: userId,
      pos: index + 1,
      name: input.names?.get(userId) ?? null,
    })),
    input.events,
    input.maxPositionsUp
  )
  const afterGames = [...calculated.rankingAtualizado]
    .sort((a, b) => Number(a.pos) - Number(b.pos))
    .map((row) => Number(row.id))

  const total = afterGames.length
  const simulator = new RankingSimulator(
    Object.fromEntries(afterGames.map((userId, index) => [index + 1, userId]))
  )
  const positionAfterGames = new Map(afterGames.map((userId, index) => [userId, index + 1]))
  const penalized = Array.from(new Set(input.penalizedUserIds))
    .filter((userId) => positionAfterGames.has(userId))
    .sort((a, b) => positionAfterGames.get(a)! - positionAfterGames.get(b)!)
  penalized.forEach((userId) =>
    simulator.applyPenalty(userId, WALKOVER_PENALTY_POSITIONS, total)
  )
  const afterPenalties = Object.entries(simulator.result())
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([, userId]) => Number(userId))
  const positionAfterPenalties = new Map(
    afterPenalties.map((userId, index) => [userId, index + 1])
  )

  const inRanking = new Set(startOrder)
  const penalizedSet = new Set(penalized)
  const final = applyLoserGuarantee(
    afterPenalties,
    losersOf(input.events, inRanking),
    startPosition,
    {
      ...challengerWinsOf(input.events, inRanking, startPosition),
      fallenTo: fallenBeforeGuarantee(
        positionAfterPenalties,
        calculated.limitesDeQueda,
        penalizedSet
      ),
      penalized: penalizedSet,
    }
  )

  const memberById = new Map(input.members.map((member) => [member.userId, member]))
  const active = final.filter((userId) => {
    const member = memberById.get(userId)
    return Boolean(member && !member.isSuspended)
  })
  const suspended = input.members
    .filter((member) => member.isSuspended)
    .sort(byPositionThenUser)
    .map((member) => member.userId)

  return {
    startOrder,
    active,
    suspended,
    penalties: penalized.map((userId) => ({
      userId,
      before: positionAfterGames.get(userId)!,
      after: positionAfterPenalties.get(userId)!,
    })),
    log: calculated.logExplicativo,
    violations: calculated.violacoes,
  }
}
