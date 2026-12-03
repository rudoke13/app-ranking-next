// "Atualizado em" do Dashboard: data do último Salvar do ranking, que grava a
// foto de fim do mês. A foto de início é criada sozinha no primeiro desafio do
// mês (ensureBaselineSnapshot) e não muda posição, por isso não conta.
// O ajuste do Modo edição só muda posições, sem nova data.
export function rankingUpdatedAtQuery(rankingId: number) {
  return {
    where: { ranking_id: rankingId, snapshot_type: "end" as const },
    _max: { created_at: true as const },
  }
}
