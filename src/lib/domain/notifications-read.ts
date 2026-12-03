// Quais notificações o "abrir o sino" marca como lidas. Com o último id que
// estava na tela, só até ele: o que chegou depois continua como nova.
export function readAllWhere(userId: number, upToId: number | null) {
  return upToId === null
    ? { user_id: userId, is_read: false }
    : { user_id: userId, is_read: false, id: { lte: upToId } }
}
