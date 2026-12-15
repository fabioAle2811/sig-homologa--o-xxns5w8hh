// Migracao 0465: limpeza final do teste de sincronizacao de precos.
// Idempotente: remove produto [TESTE], suas vigências e as contas N4 de teste.
migrate((app) => {
  var n = { vigencias: 0, produtos: 0, contas: 0 }
  var prods = []
  try {
    prods = app.findRecordsByFilter('produtos', "nome ~ '[TESTE]'", '', 50, 0)
  } catch (_) {
    prods = []
  }
  for (var i = 0; i < (prods || []).length; i++) {
    var pid = prods[i].id
    try {
      var vs = app.findRecordsByFilter('produto_precos', "produto_id = '" + pid + "'", '', 1000, 0)
      for (var j = 0; j < (vs || []).length; j++) {
        app.delete(vs[j])
        n.vigencias++
      }
    } catch (_) {}
    try {
      app.delete(prods[i])
      n.produtos++
    } catch (_) {}
  }
  var cods = [3000198, 3000199]
  for (var k = 0; k < cods.length; k++) {
    try {
      var ct = app.findFirstRecordByData('plano_contas_itens', 'codigo', cods[k])
      if (ct) {
        app.delete(ct)
        n.contas++
      }
    } catch (_) {}
  }
  console.log('[0465] vigencias=' + n.vigencias + ' produtos=' + n.produtos + ' contas=' + n.contas)
})
