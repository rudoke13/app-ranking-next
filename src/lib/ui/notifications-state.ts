// Estado do painel de notificações. Abrir o painel conta como ver tudo.
//
// `version` muda a cada marcação feita na tela e a cada resposta do servidor a
// ela. `pending` conta as marcações ainda sem resposta. Uma atualização
// automática só vale se começou na versão atual e se nada está pendente. Assim,
// uma resposta antiga não traz de volta como "nova" o que o jogador já viu.
// Se a marcação falhar, a atualização feita logo depois mostra o que está gravado.

type BaseItem = { id: number; isRead: boolean }

export type NotificationsState<T extends BaseItem = BaseItem> = {
  version: number
  pending: number
  unreadCount: number
  items: T[]
  highlighted: number[]
}

export type NotificationsAction<T extends BaseItem = BaseItem> =
  | { type: "loaded"; startedAt: number; unreadCount: number; items: T[] }
  | { type: "opened" }
  | { type: "markedRead"; id: number }
  | { type: "settled" }

export const initialNotificationsState: NotificationsState<never> = {
  version: 0,
  pending: 0,
  unreadCount: 0,
  items: [],
  highlighted: [],
}

export const hasUnread = (state: NotificationsState<BaseItem>) =>
  state.unreadCount > 0 || state.items.some((entry) => !entry.isRead)

export function notificationsReducer<T extends BaseItem>(
  state: NotificationsState<T>,
  action: NotificationsAction<T>
): NotificationsState<T> {
  switch (action.type) {
    case "loaded":
      if (state.pending > 0 || action.startedAt !== state.version) return state
      return { ...state, unreadCount: action.unreadCount, items: action.items }
    case "opened": {
      if (!hasUnread(state)) return { ...state, highlighted: [] }
      return {
        ...state,
        version: state.version + 1,
        pending: state.pending + 1,
        unreadCount: 0,
        items: state.items.map((entry) => (entry.isRead ? entry : { ...entry, isRead: true })),
        highlighted: state.items.filter((entry) => !entry.isRead).map((entry) => entry.id),
      }
    }
    case "markedRead": {
      const target = state.items.find((entry) => entry.id === action.id)
      if (!target || target.isRead) return state
      return {
        ...state,
        version: state.version + 1,
        pending: state.pending + 1,
        unreadCount: Math.max(0, state.unreadCount - 1),
        items: state.items.map((entry) => (entry.id === action.id ? { ...entry, isRead: true } : entry)),
      }
    }
    case "settled":
      return { ...state, version: state.version + 1, pending: Math.max(0, state.pending - 1) }
  }
}
