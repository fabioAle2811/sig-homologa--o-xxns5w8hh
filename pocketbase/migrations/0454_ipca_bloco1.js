// Migracao 0454: completa `ipca_mensal` — bloco 1 de 3 (2016-01 a 2019-02).
//
// Serie oficial IBGE/SIDRA 1737 (IPCA numero-indice, dez/93=100).
// Sem consulta previa: cria direto. O indice unico em `competencia` protege.
// `variacao_12m` vem calculada do indice do mesmo mes do ano anterior; quando
// esse mes nao existe na serie (2016), fica vazia — nunca estimada.
migrate((app) => {
  var DADOS =
    '201601,4550.23,;201602,4591.18,;201603,4610.92,;201604,4639.05,;201605,4675.23,;201606,4691.59,;201607,4715.99,;201608,4736.74,;201609,4740.53,;201610,4752.86,;201611,4761.42,;201612,4775.7,;201701,4793.85,5.35;201702,4809.67,4.76;201703,4821.69,4.57;201704,4828.44,4.08;201705,4843.41,3.6;201706,4832.27,3.0;201707,4843.87,2.71;201708,4853.07,2.46;201709,4860.83,2.54;201710,4881.25,2.7;201711,4894.92,2.8;201712,4916.46,2.95;201801,4930.72,2.86;201802,4946.5,2.84;201803,4950.95,2.68;201804,4961.84,2.76;201805,4981.69,2.86;201806,5044.46,4.39;201807,5061.11,4.48;201808,5056.56,4.19;201809,5080.83,4.53;201810,5103.69,4.56;201811,5092.97,4.05;201812,5100.61,3.75;201901,5116.93,3.78;201902,5138.93,3.89'.split(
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
