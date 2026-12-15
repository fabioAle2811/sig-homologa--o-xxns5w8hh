// Rota: POST /backend/v1/ipca/atualizar
//
// Executa a MESMA logica do cron `ipca_atualiza_cron` sob demanda.
//
// POR QUE ELA EXISTE:
//   1. PROVA. O QA do Skip compila os hooks mas NAO executa cron — um cron
//      quebrado so aparece no dia 15. Com a rota, o dono (ou eu) roda na hora
//      e ve o resultado.
//   2. RECUPERACAO. Se o IBGE caiu no dia 15, ou se a base ficou para tras,
//      a rota busca os ultimos 6 meses e completa sem esperar o proximo mes.
//   3. E o passo-a-passo de um mes novo: dia 15 o cron roda sozinho; se algo
//      falhar, a rota e o botao de tentar de novo.
//
// `dry_run` e o DEFAULT: sem `dry_run:false` ela so DIZ o que faria.
//
// Autenticacao: usuario logado (mesma regra das outras rotas de backend).
routerAdd(
  'POST',
  '/backend/v1/ipca/atualizar',
  (e) => {
    const URL_IBGE =
      'https://servicodados.ibge.gov.br/api/v3/agregados/1737/periodos/-6/variaveis/2266?localidades=N1[all]'

    try {
      const info = e.requestInfo()
      const body = info && info.body ? info.body : {}

      let dryRun = true
      if (body.dry_run === false || body.dry_run === 'false' || body.dry_run === 0) {
        dryRun = false
      }

      // ---- busca no IBGE ----
      let res = null
      try {
        res = $http.send({
          url: URL_IBGE,
          method: 'GET',
          headers: { Accept: 'application/json' },
          timeout: 45,
        })
      } catch (err) {
        return e.json(502, {
          sucesso: false,
          mensagem: 'IBGE inacessivel: ' + String(err),
        })
      }

      const status = res && (res.statusCode || res.status) ? res.statusCode || res.status : 0
      if (status !== 200) {
        return e.json(502, {
          sucesso: false,
          mensagem: 'IBGE respondeu HTTP ' + status + '. Nada foi alterado.',
        })
      }

      // ---- extrai a serie ----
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
          return e.json(502, {
            sucesso: false,
            mensagem: 'Resposta do IBGE ilegivel.',
          })
        }
      }

      const serie =
        json &&
        json[0] &&
        json[0].resultados &&
        json[0].resultados[0] &&
        json[0].resultados[0].series &&
        json[0].resultados[0].series[0] &&
        json[0].resultados[0].series[0].serie
          ? json[0].resultados[0].series[0].serie
          : null

      if (!serie) {
        return e.json(502, {
          sucesso: false,
          mensagem: 'O IBGE respondeu sem serie. Nada foi alterado.',
        })
      }

      const competencias = Object.keys(serie).sort()

      // ---- compara com a base ----
      const colecao = $app.findCollectionByNameOrId('ipca_mensal')
      const agora = new Date().toISOString()

      const novos = []
      const revisados = []
      const iguais = []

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
          novos.push({ competencia: comp, indice: indiceNovo })
          continue
        }

        const indiceAntigo = Number(existente.get('indice'))
        if (Math.abs(indiceAntigo - indiceNovo) < 0.005) {
          iguais.push(comp)
        } else {
          revisados.push({ competencia: comp, de: indiceAntigo, para: indiceNovo })
        }
      }

      if (dryRun) {
        return e.json(200, {
          sucesso: true,
          dry_run: true,
          mensagem:
            novos.length === 0 && revisados.length === 0
              ? 'Base ja esta em dia com o IBGE. Nada a fazer.'
              : 'Dry-run: nada foi gravado. Envie dry_run=false para aplicar.',
          novos: novos,
          revisados: revisados,
          ja_iguais: iguais.length,
          ultima_competencia_ibge: competencias[competencias.length - 1] || null,
        })
      }

      // ---- grava ----
      let criados = 0
      let alterados = 0
      const erros = []

      for (let i = 0; i < novos.length; i++) {
        try {
          const rec = new Record(colecao)
          rec.set('competencia', novos[i].competencia)
          rec.set('indice', novos[i].indice)
          rec.set('fonte', 'IBGE_SIDRA_1737')
          rec.set('capturado_em', agora)
          $app.save(rec)
          criados++
        } catch (err) {
          erros.push(novos[i].competencia + ': ' + String(err))
        }
      }

      for (let j = 0; j < revisados.length; j++) {
        try {
          const rec = $app.findFirstRecordByData(
            'ipca_mensal',
            'competencia',
            revisados[j].competencia,
          )
          rec.set('indice', revisados[j].para)
          rec.set('capturado_em', agora)
          $app.save(rec)
          alterados++
        } catch (err) {
          erros.push(revisados[j].competencia + ': ' + String(err))
        }
      }

      // ---- recalcula variacao_12m de todas ----
      let todas = []
      try {
        todas = $app.findRecordsByFilter('ipca_mensal', '', 'competencia', 2000, 0)
      } catch (_) {
        todas = []
      }

      const mapa = {}
      for (let k = 0; k < todas.length; k++) {
        mapa[todas[k].getString('competencia')] = Number(todas[k].get('indice'))
      }

      let varAtualizadas = 0
      for (let n = 0; n < todas.length; n++) {
        const rec = todas[n]
        const comp = rec.getString('competencia')
        const ano = parseInt(comp.slice(0, 4), 10)
        const mes = parseInt(comp.slice(4, 6), 10)
        const t = ano * 12 + (mes - 1) - 12
        const ant =
          String(Math.floor(t / 12)) + ((t % 12) + 1 < 10 ? '0' : '') + String((t % 12) + 1)

        const vi = mapa[ant]
        const vf = mapa[comp]
        if (!vi || !vf || vi <= 0) continue

        const v = Math.round((vf / vi - 1) * 100 * 100) / 100
        if (Math.abs(Number(rec.get('variacao_12m') || 0) - v) < 0.005) continue

        try {
          rec.set('variacao_12m', v)
          $app.save(rec)
          varAtualizadas++
        } catch (_) {}
      }

      return e.json(200, {
        sucesso: true,
        dry_run: false,
        mensagem:
          criados === 0 && alterados === 0
            ? 'Base ja estava em dia. Variacao 12m conferida.'
            : 'Base atualizada com o IBGE.',
        criados: criados,
        revisados: alterados,
        var12m_atualizadas: varAtualizadas,
        ja_iguais: iguais.length,
        erros: erros,
        ultima_competencia_ibge: competencias[competencias.length - 1] || null,
      })
    } catch (err) {
      console.error('[ipca_atualizar] erro:', err)
      return e.json(500, { sucesso: false, mensagem: 'Erro inesperado: ' + String(err) })
    }
  },
  $apis.requireAuth(),
)
