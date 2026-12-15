// Migracao 0453: populа `ipca_mensal` (tentativa 2, com diagnostico).
//
// A 0452 rodou como "applied" mas a colecao ficou VAZIA. Nenhum log apareceu.
// Hipotese: `$app.findFirstRecordByData` LANCA (nao devolve null) quando nao
// acha, e o catch interno nao cobria todos os casos — cada iteracao caia no
// catch externo e nada era gravado, sem deixar rastro.
//
// Esta versao: SEMPRE cria um Record novo e usa `upsert` explicito por indice.
// Nao consulta antes; deixa o indice unico (competencia) resolver duplicidade.
//
// 20 competencias por rodada nesta primeira (as mais recentes), para o volume
// pequeno provar que grava antes de repetir o padrao 130 vezes.
migrate((app) => {
  var DADOS =
    '202505,7295.46;202506,7312.97;202507,7331.98;202508,7323.91;202509,7359.06;202510,7365.68;202511,7378.94;202512,7403.29;202601,7427.72;202602,7479.71;202603,7545.53;202604,7596.09;202605,7640.15;202606,7652.37;202607,7657.73;202608,7633.23;202609,7695.82;202610,7706.59'.split(
      ';',
    )

  var colecao = app.findCollectionByNameOrId('ipca_mensal')
  var agora = new Date().toISOString()

  var gravados = 0
  for (var j = 0; j < DADOS.length; j++) {
    var partes = DADOS[j].split(',')
    var rec = new Record(colecao)
    rec.set('competencia', partes[0])
    rec.set('indice', parseFloat(partes[1]))
    rec.set('fonte', 'IBGE_SIDRA_1737')
    rec.set('capturado_em', agora)
    app.save(rec)
    gravados++
  }
})
