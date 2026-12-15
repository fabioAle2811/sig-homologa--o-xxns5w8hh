// CRON — atualiza o IPCA na base todo dia 15 de cada mês, 09:00 BRT.
//
// POR QUE DIA 15 (pedido do Fábio, 06/12/2026):
//   o IBGE divulga o IPCA do mês anterior em torno do dia 10. O dia 15 dá
//   cinco dias de folga para o dado estar no ar — e o cron é idempotente,
//   então rodar de novo não estraga nada.
//
// POR QUE ISSO IMPORTA:
//   a coleção `ipca_mensal` existe justamente para o histórico de preços NÃO
//   depender do IBGE estar no ar. Este cron é o que a mantém em dia.
//   Se o IBGE cair no dia 15, o cron loga e sai — o histórico já gravado
//   continua intacto, e a próxima execução (que relê os últimos 6 meses)
//   recupera o que faltou. Ele se cura sozinho.
//
// O QUE ELE FAZ, EM ORDEM:
//   1. busca os últimos 6 meses de IPCA no SIDRA 1737 (número-índice)
//   2. para cada mês: se já existe e o índice é o mesmo, não faz nada;
//      se não existe, cria; se o índice MUDOU (revisão do IBGE), atualiza
//   3. recalcula `variacao_12m` de todas as competências a partir dos índices
//   4. loga o que mudou — e "sem novidade" quando não mudou nada
//
// DEPENDÊNCIA DE FORA: só o IBGE. Se ele mudar o endpoint, o log grita.
//
// JSVM: toda a lógica inline (callback roda em VM pool separado).
cronAdd('ipca_atualiza_cron', '0 12 15 * *', () => {
  const URL_IBGE =
    'https://servicodados.ibge.gov.br/api/v3/agregados/1737/periodos/-6/variaveis/2266?localidades=N1[all]'

  try {
    // ---------- 1. busca ----------
    let res = null
    try {
      res = $http.send({
        url: URL_IBGE,
        method: 'GET',
        headers: { Accept: 'application/json' },
        timeout: 60,
      })
    } catch (err) {
      console.error('[ipca_cron] IBGE inacessivel: ' + String(err))
      return
    }

    const status = res && (res.statusCode || res.status) ? res.statusCode || res.status : 0
    if (status !== 200) {
      console.error('[ipca_cron] IBGE respondeu HTTP ' + status + ' — nada foi tocado.')
      return
    }

    // ---------- 2. extrai a serie ----------
    let json = null
    try {
      json = res.json
    } catch (_) {
      json = null
    }
    if (!json) {
      try {
        let txt = ''
        const b = res.body
        if (Array.isArray(b)) {
          for (let i = 0; i < b.length; i++) txt += String.fromCharCode(b[i])
        } else {
          txt = String(b || '')
        }
        json = JSON.parse(txt)
      } catch (err) {
        console.error('[ipca_cron] resposta do IBGE ilegivel: ' + String(err))
        return
      }
    }

    if (!json || !json.length || !json[0] || !json[0].resultados) {
      console.error('[ipca_cron] formato do IBGE inesperado — colecao intacta.')
      return
    }

    const serie =
      json[0].resultados[0] &&
      json[0].resultados[0].series &&
      json[0].resultados[0].series[0] &&
      json[0].resultados[0].series[0].serie
        ? json[0].resultados[0].series[0].serie
        : null

    if (!serie) {
      console.error('[ipca_cron] serie vazia no retorno do IBGE.')
      return
    }

    const competencias = Object.keys(serie).sort()
    if (competencias.length === 0) {
      console.error('[ipca_cron] nenhuma competencia no retorno do IBGE.')
      return
    }

    // ---------- 3. upsert ----------
    const colecao = $app.findCollectionByNameOrId('ipca_mensal')
    const agora = new Date().toISOString()

    let criados = 0
    let revisados = 0
    let iguais = 0
    const revisoes = []

    for (let i = 0; i < competencias.length; i++) {
      const comp = String(competencias[i])
      const indiceNovo = parseFloat(serie[comp])
      if (!indiceNovo || isNaN(indiceNovo)) continue

      let existente = null
      try {
        existente = $app.findFirstRecordByData('ipca_mensal', 'competencia', comp)
      } catch (_) {
        existente = null
      }

      if (!existente) {
        try {
          const rec = new Record(colecao)
          rec.set('competencia', comp)
          rec.set('indice', indiceNovo)
          rec.set('fonte', 'IBGE_SIDRA_1737')
          rec.set('capturado_em', agora)
          $app.save(rec)
          criados++
        } catch (err) {
          console.error('[ipca_cron] falhou ao criar ' + comp + ': ' + String(err))
        }
        continue
      }

      const indiceAntigo = Number(existente.get('indice'))
      const diferenca = Math.abs(indiceAntigo - indiceNovo)

      if (diferenca < 0.005) {
        iguais++
        continue
      }

      // o IBGE revisou o numero — registra no log e atualiza
      revisoes.push(comp + ': ' + indiceAntigo.toFixed(2) + ' -> ' + indiceNovo.toFixed(2))
      try {
        existente.set('indice', indiceNovo)
        existente.set('fonte', 'IBGE_SIDRA_1737')
        existente.set('capturado_em', agora)
        $app.save(existente)
        revisados++
      } catch (err) {
        console.error('[ipca_cron] falhou ao revisar ' + comp + ': ' + String(err))
      }
    }

    // ---------- 4. recalcula variacao_12m de TODAS ----------
    // o indice e a fonte; a variacao 12m e derivada. Recalcular sempre evita
    // a linha nova nascer com variacao 0 (que seria mentira).
    let todas = []
    try {
      todas = $app.findRecordsByFilter('ipca_mensal', '', 'competencia', 2000, 0)
    } catch (err) {
      todas = []
    }

    const indicePorComp = {}
    for (let i = 0; i < todas.length; i++) {
      indicePorComp[todas[i].getString('competencia')] = Number(todas[i].get('indice'))
    }

    let varAtualizadas = 0
    for (let j = 0; j < todas.length; j++) {
      const rec = todas[j]
      const comp = rec.getString('competencia')
      const a = parseInt(comp.slice(0, 4), 10)
      const m = parseInt(comp.slice(4, 6), 10)
      const total = a * 12 + (m - 1) - 12
      const compAnt =
        String(Math.floor(total / 12)) +
        ((total % 12) + 1 < 10 ? '0' : '') +
        String((total % 12) + 1)

      const antigo = indicePorComp[compAnt]
      const atual = indicePorComp[comp]
      if (!antigo || !atual || antigo <= 0) continue

      const v = Math.round((atual / antigo - 1) * 100 * 100) / 100
      if (Math.abs(Number(rec.get('variacao_12m') || 0) - v) < 0.005) continue

      try {
        rec.set('variacao_12m', v)
        $app.save(rec)
        varAtualizadas++
      } catch (_) {}
    }

    // ---------- 5. log ----------
    const ultima = competencias[competencias.length - 1]
    if (criados === 0 && revisados === 0) {
      console.log(
        '[ipca_cron] sem novidade — ultima competencia na base: ' +
          ultima +
          ' (' +
          Number(serie[ultima]).toFixed(2) +
          ')',
      )
    } else {
      console.log(
        '[ipca_cron] OK criados=' +
          criados +
          ' revisados=' +
          revisados +
          ' iguais=' +
          iguais +
          ' var12m_atualizadas=' +
          varAtualizadas +
          ' ultima=' +
          ultima +
          (revisoes.length ? ' | revisoes: ' + revisoes.join(' ; ').slice(0, 300) : ''),
      )
    }
  } catch (err) {
    console.error('[ipca_cron] erro geral: ' + String(err))
  }
})
