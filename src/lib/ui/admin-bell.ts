// Sino do admin (spec 2026-12-04-blocos-6-7, 6.8): as não lidas (sem os avisos
// de pedido) mais os pedidos de saída ainda pendentes, que ficam no número até
// alguém aprovar ou recusar.
export function adminBellCount(input: { unread: number; pendingRemovals: number }): number {
  return Math.max(0, input.unread) + Math.max(0, input.pendingRemovals)
}
