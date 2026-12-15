// Server-side route: POST /backend/v1/lancamentos/fluxo-caixa
// Hook PocketBase para calcular o fluxo de caixa acumulado por data

routerAdd('POST', '/backend/v1/lancamentos/fluxo-caixa', (e) => {
  try {
    const info = e.requestInfo()
    const body = info.body || {}

    const dataDe = body.data_de
    const dataAte = body.data_ate
    const filial = body.filial
    const contaPagamento = body.conta_pagamento
    const agruparPor = body.agrupar_por === 'data' ? 'data' : 'vencimento'

    // Validacao dos campos obrigatorios
    if (!dataDe || !dataAte) {
      return e.json(400, {
        message: 'Campos data_de e data_ate sao obrigatorios.',
      })
    }

    // 1. Montar filtro PocketBase
    // Normalizar data final para o fim do dia quando vier apenas AAAA-MM-DD
    let normalizedAte = String(dataAte).trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(normalizedAte)) {
      normalizedAte = normalizedAte + ' 23:59:59.999Z'
    }

    const params = {
      de: String(dataDe),
      ate: normalizedAte,
    }

    // FIX 11/11/2026: mesmo filtro canônico do diário (ver lancamentos_aggregate.js).
    // O fluxo de caixa somava rateio master, inativos e camadas de venda, e por isso
    // o saldo acumulado não batia com o Resumo da tela no mesmo período.
    let filter =
      'data >= {:de} && data <= {:ate}' +
      ' && (ativo = true || ativo = null)' +
      ' && (is_rateio_master != true || is_rateio_master = null)' +
      ' && lote_id !~ "banco-vendas-"' +
      ' && lote_id !~ "dre-vendas-"' +
      ' && lote_id !~ "ifood-"' +
      ' && lote_id !~ "vendas-granular-"' +
      ' && lote_id !~ "liq-recebiveis-"'

    if (filial && String(filial).trim() && String(filial).trim() !== 'Todas') {
      filter += ' && filial = {:filial}'
      params.filial = String(filial).trim()
    }

    if (contaPagamento && String(contaPagamento).trim()) {
      filter += ' && conta_pagamento = {:conta_pagamento}'
      params.conta_pagamento = String(contaPagamento).trim()
    }

    // 2. Buscar todos os lancamentos paginando (perPage 500)
    const perPage = 500
    let page = 1
    const allLancamentos = []

    while (true) {
      const records = $app.findRecordsByFilter(
        'lancamentos',
        filter,
        'data',
        perPage,
        (page - 1) * perPage,
        params,
      )

      if (!records || records.length === 0) {
        break
      }

      for (let r = 0; r < records.length; r++) {
        allLancamentos.push(records[r])
      }

      if (records.length < perPage) {
        break
      }

      page++
    }

    // Cache de relacoes para expandir conta, favorecido, conta_pagamento
    const contaCache = {}
    const favorecidoCache = {}
    const contaPagamentoCache = {}

    function getContaNome(contaId, record) {
      if (!contaId) return ''
      if (contaCache[contaId] !== undefined) {
        return contaCache[contaId]
      }
      let cNome = ''
      try {
        const expands = record.expanded('conta')
        if (expands && expands.length > 0) {
          cNome = String(expands[0].getString('nome') || '').trim()
        }
      } catch (_) {
        cNome = ''
      }

      if (!cNome) {
        try {
          const rec = $app.findRecordById('plano_contas_itens', contaId)
          cNome = String(rec.getString('nome') || '').trim()
        } catch (_) {
          cNome = ''
        }
      }

      contaCache[contaId] = cNome
      return cNome
    }

    function getFavorecidoNome(favorecidoId, record) {
      if (!favorecidoId) return ''
      if (favorecidoCache[favorecidoId] !== undefined) {
        return favorecidoCache[favorecidoId]
      }
      let fNome = ''
      try {
        const expands = record.expanded('favorecido')
        if (expands && expands.length > 0) {
          fNome = String(expands[0].getString('nome') || '').trim()
        }
      } catch (_) {
        fNome = ''
      }

      if (!fNome) {
        try {
          const rec = $app.findRecordById('fornecedores', favorecidoId)
          fNome = String(rec.getString('nome') || '').trim()
        } catch (_) {
          fNome = ''
        }
      }

      favorecidoCache[favorecidoId] = fNome
      return fNome
    }

    function getContaPagamentoNome(cpId, record) {
      if (!cpId) return ''
      if (contaPagamentoCache[cpId] !== undefined) {
        return contaPagamentoCache[cpId]
      }
      let cpNome = ''
      try {
        const expands = record.expanded('conta_pagamento')
        if (expands && expands.length > 0) {
          cpNome = String(expands[0].getString('nome') || '').trim()
        }
      } catch (_) {
        cpNome = ''
      }

      if (!cpNome) {
        try {
          const rec = $app.findRecordById('contas_pagamento', cpId)
          cpNome = String(rec.getString('nome') || '').trim()
        } catch (_) {
          cpNome = ''
        }
      }

      contaPagamentoCache[cpId] = cpNome
      return cpNome
    }

    // 3. Determinar a data efetiva e agrupar por data efetiva (YYYY-MM-DD)
    const diasMap = {}

    for (let i = 0; i < allLancamentos.length; i++) {
      const lancamento = allLancamentos[i]

      // Excluir linhas DRE agregadas com modalidade Assinada:
      // a partir da perna 1:1 (lote assinada-vendas-), a Assinada é representada
      // pelo grão 1:1 a receber. A linha dre-vendas- com modalidade Assinada
      // projetaria a receita/vencimento em dobro se somada aqui.
      const loteId = String(lancamento.getString('lote_id') || '').trim()
      const modLanc = String(lancamento.getString('modalidade') || '').trim()
      if (loteId.indexOf('dre-vendas-') === 0 && modLanc === 'Assinada') {
        continue
      }

      const dataComp = String(lancamento.getString('data') || '')
        .slice(0, 10)
        .trim()
      const vencimento = String(lancamento.getString('vencimento') || '')
        .slice(0, 10)
        .trim()

      let dataEfetiva = ''
      if (agruparPor === 'vencimento') {
        dataEfetiva = vencimento ? vencimento : dataComp
      } else {
        dataEfetiva = dataComp
      }

      if (!dataEfetiva) {
        dataEfetiva = 'sem_data'
      }

      const tipo = String(lancamento.getString('tipo') || '').trim()
      const valor = Number(lancamento.get('valor') || 0)
      const contaId = String(lancamento.getString('conta') || '').trim()
      const favorecidoId = String(lancamento.getString('favorecido') || '').trim()
      const cpId = String(lancamento.getString('conta_pagamento') || '').trim()

      if (!diasMap[dataEfetiva]) {
        diasMap[dataEfetiva] = {
          data: dataEfetiva,
          creditos: 0,
          debitos: 0,
          movimento_liquido: 0,
          count: 0,
          lancamentos: [],
        }
      }

      const diaObj = diasMap[dataEfetiva]
      diaObj.count++

      if (tipo === 'Credito') {
        diaObj.creditos += valor
      } else if (tipo === 'Debito') {
        diaObj.debitos += valor
      }

      // Limitar o array de lancamentos a 50 registros por dia
      if (diaObj.lancamentos.length < 50) {
        const contaNome = getContaNome(contaId, lancamento)
        const favorecidoNome = getFavorecidoNome(favorecidoId, lancamento)
        const contaPagNome = getContaPagamentoNome(cpId, lancamento)

        diaObj.lancamentos.push({
          id: lancamento.id,
          descricao: String(lancamento.getString('descricao') || '').trim(),
          valor: valor,
          tipo: tipo,
          conta_nome: contaNome,
          favorecido_nome: favorecidoNome,
          conta_pagamento_nome: contaPagNome,
        })
      }
    }

    // 4 & 5. Ordenar datas ascendente e calcular saldo_acumulado sequencialmente
    const sortedDatas = Object.keys(diasMap).sort()
    let saldoAcumulado = 0
    const dias = []

    for (let j = 0; j < sortedDatas.length; j++) {
      const dKey = sortedDatas[j]
      const diaObj = diasMap[dKey]
      const movLiquido = diaObj.creditos - diaObj.debitos
      saldoAcumulado += movLiquido

      dias.push({
        data: diaObj.data,
        creditos: diaObj.creditos,
        debitos: diaObj.debitos,
        movimento_liquido: movLiquido,
        saldo_acumulado: saldoAcumulado,
        count: diaObj.count,
        lancamentos: diaObj.lancamentos,
      })
    }

    // 6. Retorno HTTP 200
    const filialEcho = filial && String(filial).trim() ? String(filial).trim() : 'Todas'

    return e.json(200, {
      period: {
        data_de: String(dataDe),
        data_ate: String(dataAte),
      },
      filial: filialEcho,
      agrupar_por: agruparPor,
      total_records: allLancamentos.length,
      dias: dias,
    })
  } catch (err) {
    console.error('[lancamentos_fluxo_caixa] Erro ao gerar fluxo de caixa:', err)
    return e.json(500, {
      message: 'Erro ao gerar fluxo de caixa.',
    })
  }
})
