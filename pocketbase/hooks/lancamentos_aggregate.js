// Server-side route: POST /backend/v1/lancamentos/aggregate
// Hook PocketBase para agregar lancamentos por diferentes dimensoes

routerAdd(
  'POST',
  '/backend/v1/lancamentos/aggregate',
  (e) => {
    try {
      const info = e.requestInfo()
      const body = info.body || {}

      const dataDe = body.data_de
      const dataAte = body.data_ate
      const filial = body.filial
      const groupBy = body.group_by
      const tipo = body.tipo
      const tipoMov = body.tipo_mov

      // Validacao dos campos obrigatorios
      if (!dataDe || !dataAte) {
        return e.json(400, {
          message: 'Campos data_de e data_ate sao obrigatorios.',
        })
      }

      const ALLOWED_GROUPS = [
        'conta',
        'chave_contabil',
        'favorecido',
        'conta_pagamento',
        'tipo_mov',
        'conta_pai',
      ]

      if (!groupBy || ALLOWED_GROUPS.indexOf(String(groupBy)) === -1) {
        return e.json(400, {
          message: 'Campo group_by invalido. Deve ser um de: ' + ALLOWED_GROUPS.join(', '),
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

      // FIX 11/11/2026: espelha o filtro canônico da tela de Lançamentos
      // (buildLancamentoFilterString). Sem isto o agregado devolvia total diferente
      // do Resumo para o MESMO período: incluía rateio master, inativos e as camadas
      // de venda que o diário esconde (banco-vendas-, dre-vendas-, ifood-,
      // vendas-granular-, liq-recebiveis-).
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

      if (tipo && String(tipo).trim()) {
        filter += ' && tipo = {:tipo}'
        params.tipo = String(tipo).trim()
      }

      if (tipoMov && String(tipoMov).trim()) {
        filter += ' && tipo_mov = {:tipo_mov}'
        params.tipo_mov = String(tipoMov).trim()
      }

      // 2. Buscar TODOS os lancamentos paginando ate o fim (perPage 500)
      const perPage = 500
      let page = 1
      const allLancamentos = []

      while (true) {
        const records = $app.findRecordsByFilter(
          'lancamentos',
          filter,
          '-data',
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

      // Cache de relacoes para garantir leitura dos dados expandidos mesmo se findRecordsByFilter nao expandir
      const contaCache = {}
      const favorecidoCache = {}
      const contaPagamentoCache = {}

      function getContaData(contaId, record) {
        if (!contaId) return null
        if (contaCache[contaId] !== undefined) {
          return contaCache[contaId]
        }
        let cData = null
        try {
          const expands = record.expanded('conta')
          if (expands && expands.length > 0) {
            const exp = expands[0]
            cData = {
              id: exp.id,
              nome: String(exp.getString('nome') || '').trim(),
              codigo: exp.get('codigo'),
              chave_contabil: exp.get('chave_contabil'),
              chave_nome: String(exp.getString('chave_nome') || '').trim(),
              grupo: String(exp.getString('grupo') || '').trim(),
              conta_pai_codigo: exp.get('conta_pai_codigo'),
            }
          }
        } catch (_) {
          cData = null
        }

        if (!cData) {
          try {
            const rec = $app.findRecordById('plano_contas_itens', contaId)
            cData = {
              id: rec.id,
              nome: String(rec.getString('nome') || '').trim(),
              codigo: rec.get('codigo'),
              chave_contabil: rec.get('chave_contabil'),
              chave_nome: String(rec.getString('chave_nome') || '').trim(),
              grupo: String(rec.getString('grupo') || '').trim(),
              conta_pai_codigo: rec.get('conta_pai_codigo'),
            }
          } catch (_) {
            cData = null
          }
        }

        contaCache[contaId] = cData
        return cData
      }

      function getFavorecidoData(favorecidoId, record) {
        if (!favorecidoId) return null
        if (favorecidoCache[favorecidoId] !== undefined) {
          return favorecidoCache[favorecidoId]
        }
        let fData = null
        try {
          const expands = record.expanded('favorecido')
          if (expands && expands.length > 0) {
            const exp = expands[0]
            fData = {
              id: exp.id,
              nome: String(exp.getString('nome') || '').trim(),
              cnpj: String(exp.getString('cnpj') || '').trim(),
            }
          }
        } catch (_) {
          fData = null
        }

        if (!fData) {
          try {
            const rec = $app.findRecordById('fornecedores', favorecidoId)
            fData = {
              id: rec.id,
              nome: String(rec.getString('nome') || '').trim(),
              cnpj: String(rec.getString('cnpj') || '').trim(),
            }
          } catch (_) {
            fData = null
          }
        }

        favorecidoCache[favorecidoId] = fData
        return fData
      }

      function getContaPagamentoData(contaPagamentoId, record) {
        if (!contaPagamentoId) return null
        if (contaPagamentoCache[contaPagamentoId] !== undefined) {
          return contaPagamentoCache[contaPagamentoId]
        }
        let cpData = null
        try {
          const expands = record.expanded('conta_pagamento')
          if (expands && expands.length > 0) {
            const exp = expands[0]
            cpData = {
              id: exp.id,
              nome: String(exp.getString('nome') || '').trim(),
              tipo: String(exp.getString('tipo') || '').trim(),
            }
          }
        } catch (_) {
          cpData = null
        }

        if (!cpData) {
          try {
            const rec = $app.findRecordById('contas_pagamento', contaPagamentoId)
            cpData = {
              id: rec.id,
              nome: String(rec.getString('nome') || '').trim(),
              tipo: String(rec.getString('tipo') || '').trim(),
            }
          } catch (_) {
            cpData = null
          }
        }

        contaPagamentoCache[contaPagamentoId] = cpData
        return cpData
      }

      // 3. Agrupamento em mapa
      const groupsMap = {}
      const groupOrder = []

      for (let i = 0; i < allLancamentos.length; i++) {
        const lancamento = allLancamentos[i]
        const tipoLancamento = String(lancamento.getString('tipo') || '').trim()
        const valor = Number(lancamento.get('valor') || 0)
        const contaId = String(lancamento.getString('conta') || '').trim()
        const favorecidoId = String(lancamento.getString('favorecido') || '').trim()
        const contaPagamentoId = String(lancamento.getString('conta_pagamento') || '').trim()
        const tipoMovVal = String(lancamento.getString('tipo_mov') || '').trim()

        const qtdRaw = lancamento.get('qtd')
        const pesoTotalRaw = lancamento.get('peso_total')
        const valorUnitRaw = lancamento.get('valor_unit')
        const valorPesoKgRaw = lancamento.get('valor_peso_kg')

        const hasQtd = qtdRaw !== null && qtdRaw !== undefined && qtdRaw !== ''
        const hasPeso = pesoTotalRaw !== null && pesoTotalRaw !== undefined && pesoTotalRaw !== ''
        const hasValorUnit =
          valorUnitRaw !== null && valorUnitRaw !== undefined && valorUnitRaw !== ''
        const hasValorPesoKg =
          valorPesoKgRaw !== null && valorPesoKgRaw !== undefined && valorPesoKgRaw !== ''

        const qtdVal = hasQtd ? Number(qtdRaw) : 0
        const pesoTotalVal = hasPeso ? Number(pesoTotalRaw) : 0
        const valorUnitVal = hasValorUnit ? Number(valorUnitRaw) : 0
        const valorPesoKgVal = hasValorPesoKg ? Number(valorPesoKgRaw) : 0

        const contaData = getContaData(contaId, lancamento)
        const favorecidoData = getFavorecidoData(favorecidoId, lancamento)
        const contaPagamentoData = getContaPagamentoData(contaPagamentoId, lancamento)

        let key = ''
        let label = ''

        if (groupBy === 'conta') {
          key = contaId || 'sem_conta'
          if (contaData) {
            const nomeC = contaData.nome || ''
            const codC =
              contaData.codigo !== null && contaData.codigo !== undefined ? contaData.codigo : ''
            label = codC ? codC + ' - ' + nomeC : nomeC || 'Conta sem nome'
          } else {
            label = contaId ? 'Conta (' + contaId + ')' : 'Sem Conta'
          }
        } else if (groupBy === 'chave_contabil') {
          const chaveVal =
            contaData && contaData.chave_contabil !== null && contaData.chave_contabil !== undefined
              ? String(contaData.chave_contabil)
              : ''
          key = chaveVal || 'sem_chave'
          label =
            contaData && contaData.chave_nome
              ? contaData.chave_nome
              : chaveVal
                ? 'Chave ' + chaveVal
                : 'Sem Chave Contabil'
        } else if (groupBy === 'favorecido') {
          key = favorecidoId || 'sem_favorecido'
          if (favorecidoData) {
            label = favorecidoData.nome || 'Favorecido sem nome'
          } else {
            label = favorecidoId ? 'Favorecido (' + favorecidoId + ')' : 'Sem Favorecido'
          }
        } else if (groupBy === 'conta_pagamento') {
          key = contaPagamentoId || 'sem_conta_pagamento'
          if (contaPagamentoData) {
            label = contaPagamentoData.nome || 'Conta Pagamento sem nome'
          } else {
            label = contaPagamentoId
              ? 'Conta Pagamento (' + contaPagamentoId + ')'
              : 'Sem Conta de Pagamento'
          }
        } else if (groupBy === 'tipo_mov') {
          key = tipoMovVal || 'sem_tipo_mov'
          label = tipoMovVal || 'Nao informado'
        } else if (groupBy === 'conta_pai') {
          const paiCodigo =
            contaData &&
            contaData.conta_pai_codigo !== null &&
            contaData.conta_pai_codigo !== undefined
              ? String(contaData.conta_pai_codigo)
              : ''
          key = paiCodigo || 'sem_conta_pai'
          label = paiCodigo ? 'Conta Pai ' + paiCodigo : 'Sem Conta Pai'
        }

        if (!groupsMap[key]) {
          groupsMap[key] = {
            key: key,
            label: label,
            total_creditos: 0,
            total_debitos: 0,
            saldo: 0,
            count: 0,
            // Acumuladores de quantidade/peso/preço
            has_inventory_fields: false,
            sum_qtd: 0,
            sum_peso: 0,
            sum_valor_unit: 0,
            count_valor_unit: 0,
            sum_valor_peso_kg: 0,
            count_valor_peso_kg: 0,
          }
          groupOrder.push(key)
        }

        const g = groupsMap[key]
        g.count++

        if (tipoLancamento === 'Credito') {
          g.total_creditos += valor
        } else if (tipoLancamento === 'Debito') {
          g.total_debitos += valor
        }

        if (hasQtd || hasPeso || hasValorUnit || hasValorPesoKg) {
          g.has_inventory_fields = true
          if (hasQtd) {
            g.sum_qtd += qtdVal
          }
          if (hasPeso) {
            g.sum_peso += pesoTotalVal
          }
          if (hasValorUnit) {
            g.sum_valor_unit += valorUnitVal
            g.count_valor_unit++
          }
          if (hasValorPesoKg) {
            g.sum_valor_peso_kg += valorPesoKgVal
            g.count_valor_peso_kg++
          }
        }
      }

      // 4. Montar array de grupos com calculo de saldo e medias
      const groups = []

      for (let k = 0; k < groupOrder.length; k++) {
        const gKey = groupOrder[k]
        const g = groupsMap[gKey]
        const saldo = g.total_creditos - g.total_debitos

        const groupResult = {
          key: g.key,
          label: g.label,
          total_creditos: g.total_creditos,
          total_debitos: g.total_debitos,
          saldo: saldo,
          count: g.count,
        }

        if (g.has_inventory_fields) {
          groupResult.total_qtd = g.sum_qtd
          groupResult.total_peso = g.sum_peso
          groupResult.avg_valor_unit =
            g.count_valor_unit > 0 ? g.sum_valor_unit / g.count_valor_unit : 0
          groupResult.avg_valor_peso_kg =
            g.count_valor_peso_kg > 0 ? g.sum_valor_peso_kg / g.count_valor_peso_kg : 0
        }

        groups.push(groupResult)
      }

      // 5. Ordenar groups por saldo decrescente (valor absoluto)
      groups.sort(function (a, b) {
        const absA = Math.abs(a.saldo)
        const absB = Math.abs(b.saldo)
        return absB - absA
      })

      // 6. Retornar JSON HTTP 200
      const filialEcho = filial && String(filial).trim() ? String(filial).trim() : 'Todas'

      return e.json(200, {
        group_by: groupBy,
        period: {
          data_de: String(dataDe),
          data_ate: String(dataAte),
        },
        filial: filialEcho,
        total_records: allLancamentos.length,
        groups: groups,
      })
    } catch (err) {
      console.error('[lancamentos_aggregate] Erro ao agregar lancamentos:', err)
      return e.json(500, {
        message: 'Erro ao agregar lancamentos.',
      })
    }
  },
  // CERBERO (14/12/2026): rota lia lancamentos financeiros SEM autenticacao.
  // Provado: POST sem nenhum header no host interno devolvia HTTP 200 com
  // 25.961 bytes / 508 lancamentos. A tela /lancamentos ja usa o client
  // autenticado (pb.send), entao o token chega sozinho.
  $apis.requireAuth(),
)
