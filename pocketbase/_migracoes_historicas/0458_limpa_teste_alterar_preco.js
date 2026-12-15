// Migracao 0458: LIMPEZA do teste E2E da rota alterar-preco (06/12/2026).
//
// O que foi criado para o teste, e agora sai:
//   - conta N4  3000199  "[TESTE] Produto Descartavel"
//   - produto   com codigo 3000199  "[TESTE] Historico de Preco" (ficou inativo)
//   - 2 vigencias em `produto_precos` criadas pela rota durante a prova
//
// O teste PROVOU (7/7): dry-run não grava; grava vigência; segundo preço no
// mesmo dia atualiza em vez de duplicar; idempotente; data futura fecha a atual
// e abre nova; e -- o mais importante -- `venda_canais` do produto NÃO é mais
// tocado (era o que estragou o Alcachofra antes).
//
// IDEMPOTENTE: se não achar os registros, não faz nada.
migrate((app) => {
  var removidos = { vigencias: 0, produtos: 0, contas: 0 }

  // 1) produto de teste + suas vigencias
  var produtosTeste = []
  try {
    produtosTeste = app.findRecordsByFilter('produtos', "nome ~ '[TESTE]'", '', 50, 0)
  } catch (_) {
    produtosTeste = []
  }

  for (var i = 0; i < (produtosTeste || []).length; i++) {
    var pid = produtosTeste[i].id
    try {
      var vigencias = app.findRecordsByFilter(
        'produto_precos',
        "produto_id = '" + pid + "'",
        '',
        1000,
        0,
      )
      for (var j = 0; j < (vigencias || []).length; j++) {
        app.delete(vigencias[j])
        removidos.vigencias++
      }
    } catch (_) {}

    try {
      app.delete(produtosTeste[i])
      removidos.produtos++
    } catch (_) {}
  }

  // 2) a conta N4 criada só para o teste
  try {
    var conta = app.findFirstRecordByData('plano_contas_itens', 'codigo', 3000199)
    if (conta) {
      app.delete(conta)
      removidos.contas++
    }
  } catch (_) {
    // não existe: ok
  }

  console.log(
    '[0458] limpeza: vigencias=' +
      removidos.vigencias +
      ' produtos=' +
      removidos.produtos +
      ' contas=' +
      removidos.contas,
  )
})
