// Migracao 0457: recalcula `variacao_12m` de TODAS as competencias.
//
// PROBLEMA: a primeira leva (0449-0453) gravou parte sem `variacao_12m`, e as
// levas seguintes nao conseguiram atualizar essas linhas (o indice unico em
// `competencia` barrou a criacao). Resultado: 202610 tinha indice certo e
// variacao 12m = 0, que e MENTIRA — o IBGE publica 4,63% para outubro/2026.
//
// REGRA: o INDICE e a fonte; a variacao 12m e derivada dele. Esta migration
// recalcula a derivada a partir da fonte que ja esta na colecao, sem consultar
// o IBGE. Idempotente: rodar de novo da o mesmo numero.
migrate((app) => {
  var todas = app.findRecordsByFilter('ipca_mensal', '', 'competencia', 1000, 0)
  if (!todas || todas.length === 0) return

  // mapa competencia -> indice
  var indicePorComp = {}
  for (var i = 0; i < todas.length; i++) {
    indicePorComp[todas[i].getString('competencia')] = Number(todas[i].get('indice'))
  }

  function deslocar(yyyymm, n) {
    var a = parseInt(yyyymm.slice(0, 4), 10)
    var m = parseInt(yyyymm.slice(4, 6), 10)
    var total = a * 12 + (m - 1) + n
    var ano = Math.floor(total / 12)
    var mes = (total % 12) + 1
    return String(ano) + (mes < 10 ? '0' : '') + String(mes)
  }

  var atualizados = 0
  for (var j = 0; j < todas.length; j++) {
    var rec = todas[j]
    var comp = rec.getString('competencia')
    var indiceAtual = Number(rec.get('indice'))
    var indiceAnt = indicePorComp[deslocar(comp, -12)]

    if (indiceAnt && indiceAnt > 0 && indiceAtual > 0) {
      var v = Math.round((indiceAtual / indiceAnt - 1) * 100 * 100) / 100
      rec.set('variacao_12m', v)
      app.save(rec)
      atualizados++
    }
  }

  console.log('[0457] variacao_12m recalculada em ' + atualizados + ' competencias')
})
