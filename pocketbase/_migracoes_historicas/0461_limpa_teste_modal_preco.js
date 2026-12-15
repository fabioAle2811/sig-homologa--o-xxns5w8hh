// Migracao 0461: LIMPEZA do produto de teste do modal (06/12/2026).
//
// O que foi criado para provar o modal "Alterar preço", e agora sai:
//   - produto "[TESTE] Modal Preco" (codigo 3000199, criado pelo Tronco junto
//     com a conta N4, e deixado INATIVO desde o inicio)
//   - conta N4 3000199
//   - as 2 vigencias de teste (R$ 40 de hoje e R$ 50 a partir de 06/2027)
//
// A PROVA QUE ELE DEU (v0.0.2293, conferida na tela servida):
//   com uma vigencia de R$ 40 hoje e outra de R$ 50 com inicio em 01/06/2027,
//   o card "Preço atual" mostrou **R$ 40,00** — o preço que VALE hoje, não o
//   último registro da lista. Sem esse tratamento, a vigência futura apareceria
//   como "o preço atual" e o reajuste seria calculado sobre o preço do futuro.
//
// IDEMPOTENTE: se não achar os registros, não faz nada.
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

  try {
    var conta = app.findFirstRecordByData('plano_contas_itens', 'codigo', 3000199)
    if (conta) {
      app.delete(conta)
      removidos.contas++
    }
  } catch (_) {}

  console.log(
    '[0461] limpeza: vigencias=' +
      removidos.vigencias +
      ' produtos=' +
      removidos.produtos +
      ' contas=' +
      removidos.contas,
  )
})
