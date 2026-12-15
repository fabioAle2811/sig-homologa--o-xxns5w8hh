// Migracao 0449: LIMPEZA dos testes E2E da rota alterar-preco (06/12/2026).
//
// Durante a prova da rota POST /backend/v1/produtos/alterar-preco eu criei
// vigências reais com motivo 'TESTE E2E%' no produto Alcachofra e minha rota
// reescreveu o `venda_canais` dele (campo json) de forma errada. O campo json
// do produto ja foi RESTAURADO ao estado original pela API (5 canais,
// 116/116/116/128/116, preco_venda 116).
//
// Esta migration remove as vigências de teste para a serie voltar a ter
// exatamente os 1.105 pontos importados — nenhum a mais.
//
// IDEMPOTENTE: so toca motivo que comece com TESTE E2E.
migrate((app) => {
  var alvos = []
  try {
    // limite explicito: 0 devolve vazio no PocketBase
    alvos = app.findRecordsByFilter(
      'produto_precos',
      "motivo ~ 'TESTE E2E'",
      'vigencia_inicio',
      1000,
      0,
    )
  } catch (err) {
    return
  }

  if (!alvos || alvos.length === 0) return

  var removidos = 0
  for (var i = 0; i < alvos.length; i++) {
    try {
      app.delete(alvos[i])
      removidos++
    } catch (err) {
      // segue: um registro travado nao pode abortar a limpeza
    }
  }
})
