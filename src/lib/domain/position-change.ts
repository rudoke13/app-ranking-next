// Por que a posição de um jogador mudou no mês (item 4, aprovado em 03/12/2026).
// Sem banco: compara a posição de início com a de fim e olha quem cruzou o
// jogador. Quem começou abaixo e terminou acima "passou à frente"; quem começou
// acima e terminou abaixo "caiu para trás". O motivo de cada um vem do jogo dele
// no mês. Quem cruzou só por causa do jogo do próprio jogador fica de fora (o
// jogo dele já explica), e o adversário direto nunca entra nas listas.

export type MonthGame = {
  challengerId: number
  challengedId: number
  result: "challenger_win" | "challenger_loss" | "double_wo"
  // true = aquele jogador não compareceu
  challengerWalkover: boolean
  challengedWalkover: boolean
}

export type CrossReason =
  | { kind: "won"; opponentId: number; opponentStart: number | null }
  | { kind: "lost_challenge"; opponentId: number }
  | { kind: "lost_defense"; opponentId: number }
  | { kind: "walkover"; opponentId: number }
  | { kind: "double_walkover"; opponentId: number }
  | { kind: "entered" }
  | { kind: "left" }
  | { kind: "other" }

export type CrossedPlayer = {
  userId: number
  startPosition: number | null
  reason: CrossReason
}

export type OwnGame = {
  role: "challenger" | "challenged"
  opponentId: number
  opponentStart: number | null
  outcome: "won" | "lost" | "walkover_given" | "walkover_received" | "double_walkover"
}

export type PositionChange = {
  userId: number
  startPosition: number | null
  endPosition: number
  ownGames: OwnGame[]
  passedAhead: CrossedPlayer[]
  fellBehind: CrossedPlayer[]
}

const lostGame = (game: MonthGame, userId: number) =>
  game.result === "double_wo" ||
  (game.result === "challenger_loss" && game.challengerId === userId) ||
  (game.result === "challenger_win" && game.challengedId === userId)

const wonAsChallenger = (game: MonthGame, userId: number) =>
  game.result === "challenger_win" && game.challengerId === userId

const involves = (game: MonthGame, userId: number) =>
  game.challengerId === userId || game.challengedId === userId

const opponentOf = (game: MonthGame, userId: number) =>
  game.challengerId === userId ? game.challengedId : game.challengerId

const lossReason = (game: MonthGame, userId: number): CrossReason => {
  const opponentId = opponentOf(game, userId)
  if (game.result === "double_wo") return { kind: "double_walkover", opponentId }
  const isChallenger = game.challengerId === userId
  const gaveWalkover = isChallenger ? game.challengerWalkover : game.challengedWalkover
  if (gaveWalkover) return { kind: "walkover", opponentId }
  return isChallenger ? { kind: "lost_challenge", opponentId } : { kind: "lost_defense", opponentId }
}

const ownOutcome = (game: MonthGame, userId: number): OwnGame["outcome"] => {
  if (game.result === "double_wo") return "double_walkover"
  const isChallenger = game.challengerId === userId
  const mine = isChallenger ? game.challengerWalkover : game.challengedWalkover
  const theirs = isChallenger ? game.challengedWalkover : game.challengerWalkover
  if (mine && !theirs) return "walkover_given"
  if (theirs && !mine) return "walkover_received"
  const won = isChallenger ? game.result === "challenger_win" : game.result === "challenger_loss"
  return won ? "won" : "lost"
}

const byStart = (a: CrossedPlayer, b: CrossedPlayer) =>
  (a.startPosition ?? Number.MAX_SAFE_INTEGER) - (b.startPosition ?? Number.MAX_SAFE_INTEGER) ||
  a.userId - b.userId

export function explainPositionChange(input: {
  userId: number
  start: Map<number, number>
  end: Map<number, number>
  games: MonthGame[]
}): PositionChange | null {
  const { userId, start, end, games } = input
  const endPosition = end.get(userId)
  if (!start.size || endPosition === undefined) return null

  const startPosition = start.get(userId) ?? null
  const myGames = games.filter((game) => involves(game, userId))
  const ownGames: OwnGame[] = myGames.map((game) => {
    const opponentId = opponentOf(game, userId)
    return {
      role: game.challengerId === userId ? "challenger" : "challenged",
      opponentId,
      opponentStart: start.get(opponentId) ?? null,
      outcome: ownOutcome(game, userId),
    }
  })

  if (startPosition === null) {
    return { userId, startPosition, endPosition, ownGames, passedAhead: [], fellBehind: [] }
  }

  const opponents = new Set(myGames.map((game) => opponentOf(game, userId)))
  const iRose = myGames.some((game) => wonAsChallenger(game, userId))
  const iFell = myGames.some((game) => lostGame(game, userId))
  // Quem o jogador passou ao vencer: começou entre o desafiado e ele. O jogo dele
  // já explica; quem estava acima do desafiado e caiu para trás entra (7.3).
  const beatenStarts = myGames
    .filter((game) => wonAsChallenger(game, userId))
    .map((game) => start.get(game.challengedId))
    .filter((position): position is number => position !== undefined)
  const passedByWinning = (otherStart: number) =>
    beatenStarts.some((beatenStart) => otherStart > beatenStart)
  const passedAhead: CrossedPlayer[] = []
  const fellBehind: CrossedPlayer[] = []

  for (const [otherId, otherEnd] of end) {
    if (otherId === userId || opponents.has(otherId)) continue
    const otherStart = start.get(otherId) ?? null
    const passed = otherEnd < endPosition && (otherStart === null || otherStart > startPosition)
    if (!passed) continue
    if (otherStart === null) {
      passedAhead.push({ userId: otherId, startPosition: null, reason: { kind: "entered" } })
      continue
    }
    const win = games.find((game) => wonAsChallenger(game, otherId))
    if (win) {
      passedAhead.push({
        userId: otherId,
        startPosition: otherStart,
        reason: {
          kind: "won",
          opponentId: win.challengedId,
          opponentStart: start.get(win.challengedId) ?? null,
        },
      })
    } else if (!iFell) {
      passedAhead.push({ userId: otherId, startPosition: otherStart, reason: { kind: "other" } })
    }
  }

  for (const [otherId, otherStart] of start) {
    if (otherId === userId || opponents.has(otherId) || otherStart >= startPosition) continue
    const otherEnd = end.get(otherId)
    if (otherEnd === undefined) {
      fellBehind.push({ userId: otherId, startPosition: otherStart, reason: { kind: "left" } })
      continue
    }
    if (otherEnd <= endPosition || passedByWinning(otherStart)) continue
    const loss = games.find((game) => involves(game, otherId) && lostGame(game, otherId))
    if (loss) {
      fellBehind.push({ userId: otherId, startPosition: otherStart, reason: lossReason(loss, otherId) })
    } else if (!iRose) {
      fellBehind.push({ userId: otherId, startPosition: otherStart, reason: { kind: "other" } })
    }
  }

  return {
    userId,
    startPosition,
    endPosition,
    ownGames,
    passedAhead: passedAhead.sort(byStart),
    fellBehind: fellBehind.sort(byStart),
  }
}
