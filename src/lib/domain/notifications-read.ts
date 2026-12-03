// Quais notificações o "abrir o sino" marca como lidas. Com o último id que
// estava na tela, só até ele: o que chegou depois continua como nova.
export function readAllWhere(userId: number, upToId: number | null) {
  return upToId === null
    ? { user_id: userId, is_read: false }
    : { user_id: userId, is_read: false, id: { lte: upToId } }
}

// O que aparece no sino: as não lidas sempre; as lidas só por 30 dias
// (decisão do usuário em 03/12/2026).
export const READ_KEEP_DAYS = 30

export function listWhere(userId: number, now: Date) {
  const cutoff = new Date(now.getTime() - READ_KEEP_DAYS * 24 * 60 * 60 * 1000)
  return {
    user_id: userId,
    OR: [
      { is_read: false },
      { read_at: { gte: cutoff } },
      { read_at: null, created_at: { gte: cutoff } },
    ],
  }
}
