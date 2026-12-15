// Migracao 0448: LIMPEZA do sentinela -1 deixado pelo teste 0447.
//
// O teste 0447 gravou reajuste_pct = -1 na primeira linha para provar que a
// escrita no campo funcionava (e funcionava: -1 apareceu). Como a regra de
// escrita direta e superuser-only, a limpeza tem de ser por migration tambem.
//
// RESULTADO DO TESTE (06/12): o campo `number` do PocketBase NAO guarda null —
// grava 0. Ou seja, "reajuste desconhecido" nao pode ser representado no banco.
// A solucao fica na LEITURA: a primeira linha de cada serie e identificada pela
// POSICAO (menor vigencia_inicio), nao pelo valor. A tela mostra "—" ali.
// Por isso nenhuma migration conseguiu zerar o null: ele virava 0 de novo.
//
// IDEMPOTENTE: so toca valores negativos.
migrate((app) => {
  var limpos = 0
  try {
    var negativos = app.findRecordsByFilter(
      'produto_precos',
      'reajuste_pct < 0',
      'vigencia_inicio',
      1000,
      0,
    )
    if (!negativos) return
    for (var i = 0; i < negativos.length; i++) {
      var rec = negativos[i]
      rec.set('reajuste_pct', 0)
      app.save(rec)
      limpos++
    }
  } catch (err) {
    return
  }
})
