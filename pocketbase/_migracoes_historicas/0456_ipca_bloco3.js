// Migracao 0456: completa `ipca_mensal` — bloco 3 de 3 (2022-05 a 2025-04).
//
// Serie oficial IBGE/SIDRA 1737 (IPCA numero-indice, dez/93=100).
// `variacao_12m` calculada do indice do mesmo mes do ano anterior.
migrate((app) => {
  var DADOS =
    '202205,6412.88,11.73;202206,6455.85,11.89;202207,6411.95,10.07;202208,6388.87,8.73;202209,6370.34,7.17;202210,6407.93,6.47;202211,6434.2,5.9;202212,6474.09,5.79;202301,6508.4,5.77;202302,6563.07,5.6;202303,6609.67,4.65;202304,6649.99,4.18;202305,6665.28,3.94;202306,6659.95,3.16;202307,6667.94,3.99;202308,6683.28,4.61;202309,6700.66,5.19;202310,6716.74,4.82;202311,6735.55,4.68;202312,6773.27,4.62;202401,6801.72,4.51;202402,6858.17,4.5;202403,6869.14,3.93;202404,6895.24,3.69;202405,6926.96,3.93;202406,6941.51,4.23;202407,6967.89,4.5;202408,6966.5,4.24;202409,6997.15,4.42;202410,7036.33,4.76;202411,7063.77,4.87;202412,7100.5,4.83;202501,7111.86,4.56;202502,7205.03,5.06;202503,7245.38,5.48;202504,7276.54,5.53'.split(
      ';',
    )

  var colecao = app.findCollectionByNameOrId('ipca_mensal')
  var agora = new Date().toISOString()

  for (var j = 0; j < DADOS.length; j++) {
    var p = DADOS[j].split(',')
    var rec = new Record(colecao)
    rec.set('competencia', p[0])
    rec.set('indice', parseFloat(p[1]))
    if (p[2] !== '') {
      rec.set('variacao_12m', parseFloat(p[2]))
    }
    rec.set('fonte', 'IBGE_SIDRA_1737')
    rec.set('capturado_em', agora)
    app.save(rec)
  }
})
