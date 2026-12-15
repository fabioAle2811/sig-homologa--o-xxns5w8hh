// pocketbase/hooks/lancamentos_dre_analitico.js
//
// =============================================================================
// DRE ANALÍTICO — LINHA A LINHA (Fábio, 11/12/2026)
//
// "Preciso de um recurso para exportar analiticamente os itens da DRE, ou seja,
//  um XLSX simples que demonstre linha a linha os dados que estão na DRE."
//  Escolhida a OPÇÃO 2: exporta TUDO que existe no período e marca o que entra.
//
// POR QUE "TUDO" E NÃO SÓ O QUE SOMA:
// a DRE de nov/26 da Santo Disco fecha em R$ 231.179,27, mas a base tem 1.460
// lançamentos no período. As ~160 linhas que ficam de fora (transitória, ativo,
// passivo, patrimônio) são justamente as que precisam ser olhadas — é onde o
// sistema despeja o que não conseguiu classificar. Um export que as esconde
// esconde o problema.
//
// A RÉGUA É A MESMA DA DRE (lancamentos_dre.js), e isso é obrigatório:
//   filtro: dateField >= de && <= ate && is_rateio_master != true && ativo = true
//   dateField: data_competencia (regime competência) | vencimento (regime caixa)
//   fora dos totais: chave 9999 / grupo TRANSITORIO, EXCETO 99991010 e filhos
//   CMV: só `origem_importacao = 'cmv-venda'` (compra não é resultado)
// Se a régua divergir da DRE, o export mente. Toda mudança na DRE tem de vir aqui.
//
// Saída: JSON com uma linha por lançamento + o resumo que permite conferir.
// A tela monta o XLSX (biblioteca `xlsx` já está no projeto).
// =============================================================================

routerAdd('POST', '/backend/v1/lancamentos/dre/analitico', (e) => {
  try {
    const info = e.requestInfo()
    const body = info.body || {}

    const dataDe = body.data_de
    const dataAte = body.data_ate
    const filial = body.filial
    const regime = body.regime === 'caixa' ? 'caixa' : 'competencia'

    if (!dataDe || !dataAte) {
      return e.json(400, { message: 'Informe data_de e data_ate.' })
    }

    let normalizedAte = String(dataAte).trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(normalizedAte)) {
      normalizedAte = normalizedAte + ' 23:59:59.999Z'
    }

    const params = { de: String(dataDe), ate: normalizedAte }
    const dateField = regime === 'caixa' ? 'vencimento' : 'data_competencia'

    let filter =
      dateField +
      ' >= {:de} && ' +
      dateField +
      ' <= {:ate} && is_rateio_master != true && ativo = true'

    // ---------- filial: resolve ID (mesma cadeia da DRE) ----------
    let filialNome = 'Todas as filiais'
    const filialMap = {}
    try {
      const todas = $app.findRecordsByFilter('filiais', '', 'nome', 0, 0)
      for (let i = 0; i < todas.length; i++) {
        filialMap[todas[i].id] = String(todas[i].getString('nome') || '').trim()
      }
    } catch (_) {}

    if (filial && filial !== 'Todas') {
      const rawFilial = String(filial).trim()
      let filterFilialValue = rawFilial
      try {
        const rec = $app.findRecordById('filiais', rawFilial)
        if (rec && rec.id) filterFilialValue = rec.id
      } catch (_) {
        const lowerRaw = rawFilial.toLowerCase()
        for (const id in filialMap) {
          if (filialMap[id].toLowerCase() === lowerRaw) {
            filterFilialValue = id
            break
          }
        }
      }
      filter += ' && filial = {:filial}'
      params.filial = String(filterFilialValue)
      filialNome = filialMap[filterFilialValue] || rawFilial
    }

    // ---------- carrega o plano (mesma régua de classificação) ----------
    const contas = $app.findRecordsByFilter('plano_contas_itens', '', 'codigo', 0, 0)
    const contasById = {}
    for (let c = 0; c < contas.length; c++) {
      const rec = contas[c]
      contasById[rec.id] = {
        codigo: String(rec.get('codigo') || ''),
        nome: String(rec.getString('nome') || '').trim(),
        nivel: Number(rec.get('nivel') || 1),
        grupo: String(rec.getString('grupo') || '').trim(),
        chave_contabil: Number(rec.get('chave_contabil') || 0),
        conta_pai_codigo: String(rec.get('conta_pai_codigo') || ''),
      }
    }

    // ---------- nomes de favorecido (mapa único, não N consultas) ----------
    const favNomes = {}
    try {
      const favs = $app.findRecordsByFilter('fornecedores', '', 'nome', 0, 0)
      for (let i = 0; i < favs.length; i++) {
        favNomes[favs[i].id] = String(favs[i].getString('nome') || '').trim()
      }
    } catch (_) {}

    // ---------- paginação defensiva (igual à DRE) ----------
    const perPage = 500
    let page = 1
    const todos = []
    while (true) {
      const records = $app.findRecordsByFilter(
        'lancamentos',
        filter,
        '-' + dateField,
        perPage,
        (page - 1) * perPage,
        params,
      )
      if (!records || records.length === 0) break
      for (let r = 0; r < records.length; r++) todos.push(records[r])
      if (records.length < perPage) break
      page++
    }

    // ---------- classifica cada linha com a régua da DRE ----------
    const linhas = []
    const totais = {
      receitaBruta: 0,
      deducoes: 0,
      cmv: 0,
      despesasFixas: 0,
      receitasNaoOp: 0,
      despesasNaoOp: 0,
      investimento: 0,
    }
    let foraTotal = 0
    let somaDre = 0

    for (let i = 0; i < todos.length; i++) {
      const rec = todos[i]
      const tipo = String(rec.getString('tipo') || '').trim()
      const valor = Number(rec.get('valor') || 0)
      const contaId = String(rec.getString('conta') || '').trim()
      const infoConta = contasById[contaId] || null

      let grupo = infoConta ? infoConta.grupo : 'SEM CONTA'
      if (grupo === 'DEDUÇÕES') grupo = 'DEDUCOES'
      const chave = infoConta ? infoConta.chave_contabil : 0
      const codigoConta = infoConta ? infoConta.codigo : ''
      const origemImp = String(rec.getString('origem_importacao') || '').trim()

      // --- a régua: o que NÃO é resultado ---
      const ehSuspenso = codigoConta.indexOf('99991010') === 0
      const ehTransitorio = !ehSuspenso && (chave === 9999 || grupo === 'TRANSITORIO')

      // --- a régua: em qual raiz o valor entra ---
      let raizDre = ''
      if (ehTransitorio) {
        raizDre = 'FORA (transitório)'
      } else if (tipo === 'Credito' && grupo === 'RECEITAS' && chave === 1000) {
        raizDre = 'Receita Bruta'
        totais.receitaBruta += valor
      } else if (tipo === 'Debito' && (grupo === 'DEDUCOES' || chave === 2000)) {
        raizDre = 'Deduções da Receita'
        totais.deducoes += valor
      } else if (tipo === 'Debito' && (grupo === 'CMV' || chave === 3000)) {
        // CMV é custo da VENDA, não compra (decisão do Fábio, 11/12)
        if (origemImp === 'cmv-venda') {
          raizDre = 'CMV'
          totais.cmv += valor
        } else {
          raizDre = 'FORA (compra — estoque, não resultado)'
        }
      } else if (
        tipo === 'Debito' &&
        (grupo === 'DESPESAS' || grupo === 'DESPESAS FIXAS' || chave === 4000)
      ) {
        raizDre = 'Despesas Fixas'
        totais.despesasFixas += valor
      } else if (tipo === 'Credito' && grupo === 'RECEITAS' && chave === 1900) {
        raizDre = 'Receitas Não Operacionais'
        totais.receitasNaoOp += valor
      } else if (tipo === 'Debito' && grupo === 'DESPESAS' && chave === 6900) {
        raizDre = 'Despesas Não Operacionais'
        totais.despesasNaoOp += valor
      } else if (tipo === 'Debito' && (grupo === 'INVESTIMENTO' || chave === 4900)) {
        raizDre = 'Investimento'
        totais.investimento += valor
      } else {
        raizDre = 'FORA (não é resultado — ' + (grupo || 'sem grupo') + ')'
      }

      const entra = raizDre.indexOf('FORA') !== 0
      if (entra) {
        somaDre += valor
        if (ehSuspenso) somaDre += 0 // suspenso entra no total; mantido explícito
      } else {
        foraTotal += valor
      }

      linhas.push({
        id: rec.id,
        competencia: String(rec.getString('data_competencia') || '').slice(0, 10),
        vencimento: String(rec.getString('vencimento') || '').slice(0, 10),
        data: String(rec.getString('data') || '').slice(0, 10),
        filial: filialMap[String(rec.getString('filial') || '')] || '',
        grupo: grupo,
        codigo: codigoConta,
        conta: infoConta ? infoConta.nome : '(conta inexistente)',
        nivel: infoConta ? infoConta.nivel : 0,
        chave: chave,
        tipo: tipo,
        valor: Math.round(valor * 100) / 100,
        entra_na_dre: entra ? 'SIM' : 'NÃO',
        raiz_dre: raizDre,
        descricao: String(rec.getString('descricao') || ''),
        documento: String(rec.getString('documento') || ''),
        favorecido: favNomes[String(rec.getString('favorecido') || '')] || '',
        origem: origemImp,
        lote: String(rec.getString('lote_id') || ''),
        liquidado: rec.getBool('liquidado') ? 'SIM' : 'NÃO',
        validado: rec.getBool('validado') ? 'SIM' : 'NÃO',
      })
    }

    // ---------- resumo para conferência ----------
    const resumo = [
      { raiz: 'Receita Bruta', valor: Math.round(totais.receitaBruta * 100) / 100 },
      { raiz: '(-) Deduções da Receita', valor: Math.round(totais.deducoes * 100) / 100 },
      { raiz: '(-) CMV', valor: Math.round(totais.cmv * 100) / 100 },
      { raiz: '(-) Despesas Fixas', valor: Math.round(totais.despesasFixas * 100) / 100 },
      {
        raiz: '(+) Receitas Não Operacionais',
        valor: Math.round(totais.receitasNaoOp * 100) / 100,
      },
      {
        raiz: '(-) Despesas Não Operacionais',
        valor: Math.round(totais.despesasNaoOp * 100) / 100,
      },
      { raiz: '(-) Investimento', valor: Math.round(totais.investimento * 100) / 100 },
    ]

    const receitaLiquida = totais.receitaBruta - totais.deducoes
    const margemBruta = receitaLiquida - totais.cmv
    const resultadoLiquido =
      margemBruta -
      totais.despesasFixas +
      totais.receitasNaoOp -
      totais.despesasNaoOp -
      totais.investimento

    resumo.push({ raiz: '= Receita Líquida', valor: Math.round(receitaLiquida * 100) / 100 })
    resumo.push({ raiz: '= Margem Bruta', valor: Math.round(margemBruta * 100) / 100 })
    resumo.push({ raiz: '= Resultado Líquido', valor: Math.round(resultadoLiquido * 100) / 100 })
    resumo.push({ raiz: '(memória) linhas que entram na DRE', valor: 0 })
    resumo.push({ raiz: '(memória) linhas fora da DRE', valor: Math.round(foraTotal * 100) / 100 })

    let nEntram = 0
    for (let i = 0; i < linhas.length; i++) if (linhas[i].entra_na_dre === 'SIM') nEntram++
    resumo[resumo.length - 2].valor = nEntram
    resumo[resumo.length - 1].valor = linhas.length - nEntram

    return e.json(200, {
      periodo: { de: String(dataDe), ate: String(dataAte), regime: regime },
      filial: filialNome,
      total_linhas: linhas.length,
      linhas_na_dre: nEntram,
      linhas_fora: linhas.length - nEntram,
      resumo: resumo,
      linhas: linhas,
    })
  } catch (err) {
    console.error('[dre_analitico] erro: ' + String(err))
    return e.json(500, { message: 'Falha ao gerar o analítico: ' + String(err) })
  }
})
