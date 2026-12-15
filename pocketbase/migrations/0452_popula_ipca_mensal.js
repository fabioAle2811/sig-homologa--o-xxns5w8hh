// Migracao 0452: popula `ipca_mensal` com a serie oficial do IBGE/SIDRA 1737.
//
// FONTE: https://servicodados.ibge.gov.br/api/v3/agregados/1737/periodos/-130/
//        variaveis/2266?localidades=N1[all]  (IPCA - Numero-indice, dez/93=100)
// 130 competencias, de 2016-01 a 2026-10.
//
// A variacao_12m e CALCULADA sobre o indice do ano anterior quando ele existe
// (a partir de 2017-01). Antes disso fica vazia: sem base, nao se estima.
//
// IDEMPOTENTE: upsert por competencia.
migrate((app) => {
  var DADOS =
    '201601,4550.23;201602,4591.18;201603,4610.92;201604,4639.05;201605,4675.23;201606,4691.59;201607,4715.99;201608,4736.74;201609,4740.53;201610,4752.86;201611,4761.42;201612,4775.7;201701,4793.85;201702,4809.67;201703,4821.69;201704,4828.44;201705,4843.41;201706,4832.27;201707,4843.87;201708,4853.07;201709,4860.83;201710,4881.25;201711,4894.92;201712,4916.46;201801,4930.72;201802,4946.5;201803,4950.95;201804,4961.84;201805,4981.69;201806,5044.46;201807,5061.11;201808,5056.56;201809,5080.83;201810,5103.69;201811,5092.97;201812,5100.61;201901,5116.93;201902,5138.93;201903,5177.47;201904,5206.98;201905,5213.75;201906,5214.27;201907,5224.18;201908,5229.93;201909,5227.84;201910,5233.07;201911,5259.76;201912,5320.25;202001,5331.42;202002,5344.75;202003,5348.49;202004,5331.91;202005,5311.65;202006,5325.46;202007,5344.63;202008,5357.46;202009,5391.75;202010,5438.12;202011,5486.52;202012,5560.59;202101,5574.49;202102,5622.43;202103,5674.72;202104,5692.31;202105,5739.56;202106,5769.98;202107,5825.37;202108,5876.05;202109,5944.21;202110,6018.51;202111,6075.69;202112,6120.04;202201,6153.09;202202,6215.24;202203,6315.93;202204,6382.88;202205,6412.88;202206,6455.85;202207,6411.95;202208,6388.87;202209,6370.34;202210,6407.93;202211,6434.2;202212,6474.09;202301,6508.4;202302,6563.07;202303,6609.67;202304,6649.99;202305,6665.28;202306,6659.95;202307,6667.94;202308,6683.28;202309,6700.66;202310,6716.74;202311,6735.55;202312,6773.27;202401,6801.72;202402,6858.17;202403,6869.14;202404,6895.24;202405,6926.96;202406,6941.51;202407,6967.89;202408,6966.5;202409,6997.15;202410,7036.33;202411,7063.77;202412,7100.5;202501,7111.86;202502,7205.03;202503,7245.38;202504,7276.54;202505,7295.46;202506,7312.97;202507,7331.98;202508,7323.91;202509,7359.06;202510,7365.68;202511,7378.94;202512,7403.29;202601,7427.72;202602,7479.71;202603,7545.53;202604,7596.09;202605,7640.15;202606,7652.37;202607,7657.73;202608,7633.23;202609,7695.82;202610,7706.59'.split(
      ';',
    )

  function deslocar(yyyymm, n) {
    var a = parseInt(yyyymm.slice(0, 4), 10)
    var m = parseInt(yyyymm.slice(4, 6), 10)
    var total = a * 12 + (m - 1) + n
    var ano = Math.floor(total / 12)
    var mes = (total % 12) + 1
    return String(ano) + (mes < 10 ? '0' : '') + String(mes)
  }

  var indicePorComp = {}
  for (var i = 0; i < DADOS.length; i++) {
    var p = DADOS[i].split(',')
    indicePorComp[p[0]] = parseFloat(p[1])
  }

  var gravados = 0
  var falhas = 0
  var agora = new Date().toISOString().replace('T', ' ').slice(0, 23) + 'Z'

  for (var j = 0; j < DADOS.length; j++) {
    var partes = DADOS[j].split(',')
    var comp = partes[0]
    var indice = parseFloat(partes[1])

    var anterior = indicePorComp[deslocar(comp, -12)]
    var variacao = null
    if (anterior && anterior > 0) {
      variacao = Math.round((indice / anterior - 1) * 100 * 100) / 100
    }

    try {
      var rec = null
      try {
        rec = $app.findFirstRecordByData('ipca_mensal', 'competencia', comp)
      } catch (_) {
        rec = null
      }

      if (!rec) {
        rec = new Record($app.findCollectionByNameOrId('ipca_mensal'))
      }
      rec.set('competencia', comp)
      rec.set('indice', indice)
      if (variacao !== null) {
        rec.set('variacao_12m', variacao)
      }
      rec.set('fonte', 'IBGE_SIDRA_1737')
      rec.set('capturado_em', agora)
      $app.save(rec)
      gravados++
    } catch (err) {
      falhas++
      if (falhas <= 5) {
        console.error('[0452] ' + comp + ': ' + err)
      }
    }
  }

  console.log('[0452] ipca_mensal gravados=' + gravados + ' falhas=' + falhas)
})
