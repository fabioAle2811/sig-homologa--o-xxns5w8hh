// Migracao 0463: limpa o produto [TESTE] do teste de sincronizacao de precos.
//
// Apaga as vigências invertidas que o teste produziu (fim 01/11 < início
// 06/12) e o produto/conta descartáveis. O defeito está corrigido na rota;
// esta migration remove o resíduo para a base voltar ao estado limpo.
migrate((app) => {
  var removidos = { vigencias: 0, produtos: 0, contas: 0 }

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

  // contas de teste usadas nas provas (3000199 e 3000198)
  var codigos = [3000198, 3000199]
  for (var k = 0; k < codigos.length; k++) {
    try {
      var conta = app.findFirstRecordByData('plano_contas_itens', 'codigo', codigos[k])
      if (conta) {
        app.delete(conta)
        removidos.contas++
      }
    } catch (_) {}
  }

  console.log(
    '[0463] vigencias=' +
      removidos.vigencias +
      ' produtos=' +
      removidos.produtos +
      ' contas=' +
      removidos.contas,
  )
})
