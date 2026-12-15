migrate(
  (app) => {
    // DELETE e UPDATE de movimentacoes_caixa estavam BLOQUEADOS (403), o que
    // impedia editar e excluir no Caixa aberto (Fábio, 09/12/2026).
    // A regra de negócio "só caixa ABERTO edita/exclui" é aplicada na camada
    // de serviço (caixaService). Aqui garantimos que o usuário LOGADO da
    // operação possa escrever — sem isso o botão existe e não funciona.
    const col = app.findCollectionByNameOrId('movimentacoes_caixa')
    col.updateRule = '@request.auth.id != ""'
    col.deleteRule = '@request.auth.id != ""'
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('movimentacoes_caixa')
    col.updateRule = ''
    col.deleteRule = ''
    app.save(col)
  },
)
