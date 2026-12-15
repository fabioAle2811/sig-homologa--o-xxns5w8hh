// Server-side route: POST /backend/v1/lancamentos/dre
// Hook PocketBase para agregar lançamentos financeiros e calcular DRE com árvore hierárquica até nível 4

routerAdd('POST', '/backend/v1/lancamentos/dre', (e) => {
  try {
    const info = e.requestInfo()
    const body = info.body || {}

    const dataDe = body.data_de
    const dataAte = body.data_ate
    const filial = body.filial
    const regime = body.regime === 'caixa' ? 'caixa' : 'competencia'

    if (!dataDe || !dataAte) {
      return e.json(400, {
        message: 'Nao foi possivel gerar o DRE.',
      })
    }

    // Step A — BUILD FILTER
    // Normalizar data final para o fim do dia quando vier apenas AAAA-MM-DD
    let normalizedAte = String(dataAte).trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(normalizedAte)) {
      normalizedAte = normalizedAte + ' 23:59:59.999Z'
    }

    const params = {
      de: String(dataDe),
      ate: normalizedAte,
    }

    const dateField = regime === 'caixa' ? 'vencimento' : 'data_competencia'
    let filter =
      dateField +
      ' >= {:de} && ' +
      dateField +
      ' <= {:ate} && is_rateio_master != true && ativo = true'

    if (filial && filial !== 'Todas') {
      const rawFilial = String(filial).trim()
      let filterFilialValue = rawFilial

      try {
        // 1. Id-first: se o valor recebido for ID válido na coleção filiais, usar o ID diretamente
        const filialRec = $app.findRecordById('filiais', rawFilial)
        if (filialRec && filialRec.id) {
          filterFilialValue = filialRec.id
        }
      } catch (_) {
        // 2. Não é ID ou não encontrado por ID: caminho de compatibilidade
        // Tentar resolver para o ID do registro da filial correspondente
        try {
          const allFiliais = $app.findRecordsByFilter('filiais', '', 'nome', 0, 0)
          let matchedId = null
          const lowerRaw = rawFilial.toLowerCase()

          // Match exato case-insensitive pelo nome ou nome_fantasia
          for (let f = 0; f < allFiliais.length; f++) {
            const fRec = allFiliais[f]
            const fNome = String(fRec.getString('nome') || '')
              .trim()
              .toLowerCase()
            const fFantasia = String(fRec.getString('nome_fantasia') || '')
              .trim()
              .toLowerCase()
            if (fNome === lowerRaw || (fFantasia && fFantasia === lowerRaw)) {
              matchedId = fRec.id
              break
            }
          }

          // Fallback adicional para abreviações comuns caso não tenha match exato
          // (ex: 'Spazio' -> 'Spazio Santo Disco')
          if (!matchedId) {
            if (lowerRaw === 'spazio') {
              for (let f = 0; f < allFiliais.length; f++) {
                const fRec = allFiliais[f]
                const fNome = String(fRec.getString('nome') || '')
                  .trim()
                  .toLowerCase()
                if (fNome.indexOf('spazio') !== -1) {
                  matchedId = fRec.id
                  break
                }
              }
            } else if (lowerRaw === 'bside') {
              for (let f = 0; f < allFiliais.length; f++) {
                const fRec = allFiliais[f]
                const fNome = String(fRec.getString('nome') || '')
                  .trim()
                  .toLowerCase()
                if (fNome.indexOf('bside') !== -1) {
                  matchedId = fRec.id
                  break
                }
              }
            } else if (lowerRaw === 'santo disco') {
              for (let f = 0; f < allFiliais.length; f++) {
                const fRec = allFiliais[f]
                const fNome = String(fRec.getString('nome') || '').trim()
                if (fNome === 'Santo Disco') {
                  matchedId = fRec.id
                  break
                }
              }
            }
          }

          if (matchedId) {
            filterFilialValue = matchedId
          } else {
            // Se não puder resolver para uma filial conhecida, manter o valor cru recebido
            filterFilialValue = rawFilial
          }
        } catch (_) {
          filterFilialValue = rawFilial
        }
      }

      filter += ' && filial = {:filial}'
      params.filial = String(filterFilialValue)
    }

    // Step B — FETCH ALL LANCAMENTOS IN PERIOD (com paginação defensiva)
    const perPage = 500
    let page = 1
    const lancamentos = []

    while (true) {
      const records = $app.findRecordsByFilter(
        'lancamentos',
        filter,
        '-' + dateField,
        perPage,
        (page - 1) * perPage,
        params,
      )

      if (!records || records.length === 0) {
        break
      }

      for (let r = 0; r < records.length; r++) {
        lancamentos.push(records[r])
      }

      if (records.length < perPage) {
        break
      }

      page++
    }

    // Carregar todas as contas do plano de contas para mapear hierarquia
    const allContasRecords = $app.findRecordsByFilter(
      'plano_contas_itens',
      'ativo = true || ativo = false',
      'codigo',
      0,
      0,
    )
    const contasById = {}
    for (let c = 0; c < allContasRecords.length; c++) {
      const rec = allContasRecords[c]
      contasById[rec.id] = {
        id: rec.id,
        codigo: Number(rec.get('codigo') || 0),
        code: String(rec.get('codigo') || ''),
        name: String(rec.getString('nome') || '').trim(),
        nivel: Number(rec.get('nivel') || 1),
        grupo: String(rec.getString('grupo') || '').trim(),
        chave_contabil: Number(rec.get('chave_contabil') || 0),
        conta_pai: String(rec.getString('conta_pai') || '').trim(),
      }
    }

    // Step C — AGGREGATE BY CLASS & SUM BY CONTA
    let receitaBruta = 0
    let deducoes = 0
    let cmv = 0
    let despesasFixas = 0
    let receitasNaoOp = 0
    let despesasNaoOp = 0
    let investimento = 0
    let totalCreditos = 0
    let totalDebitos = 0

    const breakdownMap = {}
    const directValuesByConta = {} // contaId -> number

    for (let i = 0; i < lancamentos.length; i++) {
      const lancamento = lancamentos[i]
      const tipo = String(lancamento.getString('tipo') || '').trim()
      const valor = Number(lancamento.get('valor') || 0)
      const contaId = String(lancamento.getString('conta') || '').trim()

      let contaData = null
      if (contaId && contasById[contaId]) {
        contaData = contasById[contaId]
      } else if (contaId) {
        try {
          const cRec = $app.findRecordById('plano_contas_itens', contaId)
          contaData = {
            id: cRec.id,
            codigo: Number(cRec.get('codigo') || 0),
            code: String(cRec.get('codigo') || ''),
            name: String(cRec.getString('nome') || '').trim(),
            nivel: Number(cRec.get('nivel') || 1),
            grupo: String(cRec.getString('grupo') || '').trim(),
            chave_contabil: Number(cRec.get('chave_contabil') || 0),
            conta_pai: String(cRec.getString('conta_pai') || '').trim(),
          }
          contasById[contaId] = contaData
        } catch (_) {
          contaData = null
        }
      }

      let grupo = contaData && contaData.grupo ? contaData.grupo : 'OUTROS'
      // Normalizar acentuação de grupo (ex: DEDUÇÕES -> DEDUCOES)
      if (grupo === 'DEDUÇÕES') {
        grupo = 'DEDUCOES'
      }
      const chaveContabil = contaData && contaData.chave_contabil ? contaData.chave_contabil : 0

      // Grupo 9999 (TRANSITÓRIO): em regra fica fora dos totais da DRE — é conta de
      // passagem, não resultado. EXCEÇÃO: o saldo de SUSPENSO (99991010 e seus
      // descendentes) é custo real e precisa aparecer, senão a DRE esconde a compra
      // que ninguém classificou. Antes, tudo do 9999 era apagado e R$ 166 mil em
      // compras de mercadoria desapareciam do resultado sem qualquer aviso.
      var codigoConta = String(contaData ? contaData.code || contaData.codigo || '' : '')
      var ehSuspenso = codigoConta.indexOf('99991010') === 0
      if (!ehSuspenso && (chaveContabil === 9999 || grupo === 'TRANSITORIO')) {
        continue
      }

      if (tipo === 'Credito') {
        totalCreditos += valor
      } else if (tipo === 'Debito') {
        totalDebitos += valor
      }

      // CMV É CUSTO, NÃO COMPRA (Fábio, 11/12/2026 — "nada de ficção"):
      //
      // "Só quero CMV: custo médio do item × qtd de itens vendidos."
      //
      // A régua vale para o TOTAL e para a ÁRVORE. Antes o total somava só
      // `cmv-venda` e a árvore somava todo débito da conta CMV — o detalhamento
      // por conta exibia a COMPRA da NF-e enquanto o total exibia o custo da
      // venda. Em nov/26 SD a árvore somava R$ 73.226,90 contra um total de
      // R$ 21.906,54: duas réguas na mesma tela.
      //
      // A compra continua existindo em `lancamentos` — ela é estoque, forma o
      // custo médio e alimenta o kardex — mas ela NÃO é resultado. Nesta DRE,
      // conta de CMV só recebe o lançamento gerado pela venda.
      const ehContaCMV = grupo === 'CMV' || chaveContabil === 3000
      const origemImp = String(lancamento.getString('origem_importacao') || '').trim()
      const ehCustodaVenda = ehContaCMV && origemImp === 'cmv-venda'

      // Counters by class (mantendo regras exatas + investimento)
      if (tipo === 'Credito' && grupo === 'RECEITAS' && chaveContabil === 1000) {
        receitaBruta += valor
      } else if (tipo === 'Debito' && (grupo === 'DEDUCOES' || chaveContabil === 2000)) {
        deducoes += valor
      } else if (tipo === 'Debito' && ehContaCMV) {
        // Só o custo da venda entra. A compra não é resultado.
        if (ehCustodaVenda) {
          cmv += valor
        }
      } else if (
        tipo === 'Debito' &&
        (grupo === 'DESPESAS' || grupo === 'DESPESAS FIXAS' || chaveContabil === 4000)
      ) {
        despesasFixas += valor
      } else if (tipo === 'Credito' && grupo === 'RECEITAS' && chaveContabil === 1900) {
        receitasNaoOp += valor
      } else if (tipo === 'Debito' && grupo === 'DESPESAS' && chaveContabil === 6900) {
        despesasNaoOp += valor
      } else if (tipo === 'Debito' && (grupo === 'INVESTIMENTO' || chaveContabil === 4900)) {
        investimento += valor
      }

      // Soma direta por conta para construir a árvore.
      //
      // A ÁRVORE OBEDECE O TOTAL: em conta de CMV ela recebe exatamente o que
      // entrou no total — o custo da venda. Sem isso o detalhamento mostra a
      // compra do mês e o total mostra o custo do que saiu no prato, e os dois
      // não conversam.
      if (contaId) {
        if (!ehContaCMV || ehCustodaVenda) {
          directValuesByConta[contaId] = (directValuesByConta[contaId] || 0) + valor
        }
      }

      // Breakdown accumulator
      if (!breakdownMap[grupo]) {
        breakdownMap[grupo] = {
          grupo: grupo,
          creditos: 0,
          debitos: 0,
        }
      }

      if (tipo === 'Credito') {
        breakdownMap[grupo].creditos += valor
      } else if (tipo === 'Debito') {
        breakdownMap[grupo].debitos += valor
      }
    }

    // Step D — CALCULATE DERIVED VALUES
    const receitaLiquida = receitaBruta - deducoes
    const margemBruta = receitaLiquida - cmv
    const resultadoOperacional = margemBruta - despesasFixas
    const resultadoNaoOp = receitasNaoOp - despesasNaoOp
    const resultadoLiquido = resultadoOperacional + receitasNaoOp - despesasNaoOp - investimento

    const margemBrutaPercent = receitaLiquida > 0 ? (margemBruta / receitaLiquida) * 100 : 0
    const resultadoOperacionalPercent =
      receitaLiquida > 0 ? (resultadoOperacional / receitaLiquida) * 100 : 0
    const receitasNaoOpPercent = receitaBruta > 0 ? (receitasNaoOp / receitaBruta) * 100 : 0
    const despesasNaoOpPercent = receitaBruta > 0 ? (despesasNaoOp / receitaBruta) * 100 : 0
    const resultadoLiquidoPercent =
      receitaLiquida > 0 ? (resultadoLiquido / receitaLiquida) * 100 : 0

    // Step E — BUILD BREAKDOWN ARRAY
    const breakdown = []
    const distinctGrupos = Object.keys(breakdownMap)
    for (let k = 0; k < distinctGrupos.length; k++) {
      const g = distinctGrupos[k]
      const item = breakdownMap[g]
      breakdown.push({
        grupo: item.grupo,
        creditos: item.creditos,
        debitos: item.debitos,
        saldo: item.creditos - item.debitos,
      })
    }

    const saldo = totalCreditos - totalDebitos

    // Step F — BUILD HIERARCHICAL TREE (até nível 4 com rollup e raízes da DRE)
    // As 7 raízes estruturais da DRE:
    // 1. Receita Bruta (RECEITAS, chave 1000)
    // 2. Deduções da Receita (DEDUCOES, chave 2000)
    // 3. CMV (CMV, chave 3000)
    // 4. Despesas Fixas (DESPESAS, chave 4000)
    // 5. Receitas Não Operacionais (RECEITAS, chave 1900)
    // 6. Despesas Não Operacionais (DESPESAS, chave 6900)
    // 7. Investimento (INVESTIMENTO, chave 4900)

    const dreRootDefs = [
      {
        id: 'root-receita-bruta',
        code: '1.00.00.00',
        name: 'Receita Bruta',
        nivel: 1,
        grupo: 'RECEITAS',
        chave_contabil: 1000,
        targetValue: receitaBruta,
      },
      {
        id: 'root-deducoes',
        code: '2.00.00.00',
        name: '(-) Deduções da Receita',
        nivel: 1,
        grupo: 'DEDUCOES',
        chave_contabil: 2000,
        targetValue: deducoes,
      },
      {
        id: 'root-cmv',
        code: '3.00.00.00',
        name: '(-) CMV',
        nivel: 1,
        grupo: 'CMV',
        chave_contabil: 3000,
        targetValue: cmv,
      },
      {
        id: 'root-despesas-fixas',
        code: '4.00.00.00',
        name: '(-) Despesas Fixas',
        nivel: 1,
        grupo: 'DESPESAS',
        chave_contabil: 4000,
        targetValue: despesasFixas,
      },
      {
        id: 'root-receitas-nao-op',
        code: '5.00.00.00',
        name: '(+) Receitas Não Operacionais',
        nivel: 1,
        grupo: 'RECEITAS',
        chave_contabil: 1900,
        targetValue: receitasNaoOp,
      },
      {
        id: 'root-despesas-nao-op',
        code: '6.00.00.00',
        name: '(-) Despesas Não Operacionais',
        nivel: 1,
        grupo: 'DESPESAS',
        chave_contabil: 6900,
        targetValue: despesasNaoOp,
      },
      {
        id: 'root-investimento',
        code: '7.00.00.00',
        name: '(-) Investimento',
        nivel: 1,
        grupo: 'INVESTIMENTO',
        chave_contabil: 4900,
        targetValue: investimento,
      },
    ]

    // Organizar contas filhas por conta_pai
    const childrenByParent = {}
    const allContaIds = Object.keys(contasById)
    for (let c = 0; c < allContaIds.length; c++) {
      const cid = allContaIds[c]
      const cItem = contasById[cid]
      const pid = cItem.conta_pai || ''
      if (!childrenByParent[pid]) {
        childrenByParent[pid] = []
      }
      childrenByParent[pid].push(cItem)
    }

    // Ordenar filhos por codigo
    const pKeys = Object.keys(childrenByParent)
    for (let pk = 0; pk < pKeys.length; pk++) {
      childrenByParent[pKeys[pk]].sort((a, b) => a.codigo - b.codigo)
    }

    // Encontrar os nós nível 1 em plano_contas_itens correspondentes a cada raiz
    function findPlanoLevel1Id(grupo, chaveContabil) {
      for (let c = 0; c < allContaIds.length; c++) {
        const item = contasById[allContaIds[c]]
        if (item.nivel === 1 && item.grupo === grupo && item.chave_contabil === chaveContabil) {
          return item.id
        }
      }
      // Se não achar por grupo + chave, tenta por grupo
      for (let c = 0; c < allContaIds.length; c++) {
        const item = contasById[allContaIds[c]]
        if (item.nivel === 1 && item.grupo === grupo) {
          return item.id
        }
      }
      return null
    }

    // Função recursiva para construir nó com rollup de descendentes até o nível 4
    // Retorna { node, totalValue } ou null se totalValue == 0
    function buildNode(contaItem, currentLevel) {
      const directVal = directValuesByConta[contaItem.id] || 0
      let childrenVal = 0
      const childNodes = []

      // Explorar filhos se o nível atual for menor que 4
      if (currentLevel < 4) {
        const childItems = childrenByParent[contaItem.id] || []
        for (let ch = 0; ch < childItems.length; ch++) {
          const childConta = childItems[ch]
          const nextLevel = currentLevel + 1
          const childResult = buildNode(childConta, nextLevel)
          if (childResult && childResult.totalValue > 0) {
            childNodes.push(childResult.node)
            childrenVal += childResult.totalValue
          }
        }
      }

      const totalVal = directVal + childrenVal

      // Se a conta ou algum descendente tiver valor > 0, cria o nó
      if (totalVal > 0) {
        return {
          totalValue: totalVal,
          node: {
            id: contaItem.id,
            name: contaItem.name,
            code: contaItem.code,
            nivel: currentLevel,
            value: totalVal,
            directValue: directVal,
            children: childNodes,
          },
        }
      }

      return null
    }

    const tree = []

    for (let r = 0; r < dreRootDefs.length; r++) {
      const rootDef = dreRootDefs[r]
      const lvl1Id = findPlanoLevel1Id(rootDef.grupo, rootDef.chave_contabil)
      const rootChildren = []
      let calculatedSum = 0

      if (lvl1Id) {
        // Encontrar os filhos imediatos do nó nível 1 do plano
        const immediateChildren = childrenByParent[lvl1Id] || []
        for (let ic = 0; ic < immediateChildren.length; ic++) {
          const cItem = immediateChildren[ic]
          // Filhos do nível 1 serão nível 2 na árvore
          const childResult = buildNode(cItem, 2)
          if (childResult && childResult.totalValue > 0) {
            rootChildren.push(childResult.node)
            calculatedSum += childResult.totalValue
          }
        }

        // Se o próprio nível 1 tiver lançamentos diretos
        const directLvl1 = directValuesByConta[lvl1Id] || 0
        calculatedSum += directLvl1
      }

      // O valor da raiz DRE é o targetValue calculado pelas regras da classe
      const rootValue = rootDef.targetValue > 0 ? rootDef.targetValue : calculatedSum

      tree.push({
        id: rootDef.id,
        name: rootDef.name,
        code: rootDef.code,
        nivel: 1,
        value: rootValue,
        children: rootChildren,
      })
    }

    // Step G — RETURN RESPONSE
    return e.json(200, {
      receitaBruta: receitaBruta,
      deducoes: deducoes,
      receitaLiquida: receitaLiquida,
      cmv: cmv,
      margemBruta: margemBruta,
      margemBrutaPercent: margemBrutaPercent,
      despesasFixas: despesasFixas,
      resultadoOperacional: resultadoOperacional,
      resultadoOperacionalPercent: resultadoOperacionalPercent,
      receitasNaoOp: receitasNaoOp,
      receitasNaoOpPercent: receitasNaoOpPercent,
      despesasNaoOp: despesasNaoOp,
      despesasNaoOpPercent: despesasNaoOpPercent,
      resultadoNaoOp: resultadoNaoOp,
      investimento: investimento,
      resultadoLiquido: resultadoLiquido,
      resultadoLiquidoPercent: resultadoLiquidoPercent,
      totalCreditos: totalCreditos,
      totalDebitos: totalDebitos,
      saldo: saldo,
      breakdown: breakdown,
      tree: tree,
    })
  } catch (err) {
    console.error('[dre] Erro ao gerar DRE:', err)
    return e.json(500, {
      message: 'Nao foi possivel gerar o DRE.',
    })
  }
})
