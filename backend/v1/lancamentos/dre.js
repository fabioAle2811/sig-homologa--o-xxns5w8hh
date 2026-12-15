// Server-side route: POST /backend/v1/lancamentos/dre
// Endpoint que agrega lançamentos financeiros da coleção `lancamentos` por classe do plano de contas
// e calcula a estrutura do Demonstrativo de Resultado (DRE).
//
// NOTA (07/11/2026): a implementação VIVA deste endpoint é pocketbase/hooks/lancamentos_dre.js
// (árvore até N4, regime caixa/competência via data_competencia, paginação defensiva).
// Este arquivo permanece como rota de fallback legada — não editar sem conferir qual
// das duas responde (a do hook vence).

routerAdd('POST', '/backend/v1/lancamentos/dre', (e) => {
  try {
    const info = e.requestInfo()
    const body = info.body || {}

    const dataDe = body.data_de
    const dataAte = body.data_ate
    const filial = body.filial

    if (!dataDe || !dataAte) {
      return e.json(400, {
        message: 'Nao foi possivel gerar o DRE.',
      })
    }

    // Step A — BUILD FILTER:
    // data >= data_de AND data <= data_ate. Se filial for informado, filial = valor.
    // Usar bind params seguros para o filtro do PocketBase
    const params = {
      de: String(dataDe),
      ate: String(dataAte),
    }

    let filter = 'data >= {:de} && data <= {:ate}'

    if (filial && filial !== 'Todas') {
      filter += ' && filial = {:filial}'
      params.filial = String(filial)
    }

    // Step B — FETCH LANCAMENTOS:
    // ler todos os registros de lancamentos que batem com o filtro, com a relação conta expandida
    const lancamentos = $app.findRecordsByFilter('lancamentos', filter, '-data', 0, 0, params)

    // Step C — AGGREGATE BY CLASS:
    // Para cada lancamento, ler do registro expandido da conta os campos `grupo` e `chave_contabil`.
    // Acumular o campo valor nestes contadores:
    // - receitaBruta: tipo = "Credito" AND grupo = "RECEITAS" AND chave_contabil = 1000
    // - deducoes: tipo = "Debito" AND grupo = "DEDUCOES"
    // - cmv: tipo = "Debito" AND grupo = "CMV"
    // - despesasFixas: tipo = "Debito" AND grupo = "DESPESAS"
    // - receitasNaoOp: tipo = "Credito" AND grupo = "RECEITAS" AND chave_contabil = 1900
    // Também acumular totalCreditos (soma de todos Credito) e totalDebitos (soma de todos Debito).

    let receitaBruta = 0
    let deducoes = 0
    let cmv = 0
    let despesasFixas = 0
    let receitasNaoOp = 0
    let totalCreditos = 0
    let totalDebitos = 0

    // Step E — BUILD BREAKDOWN data structure
    // grupo -> { creditos: number, debitos: number }
    const breakdownMap = {}

    // Cache local de conta Id -> { grupo, chave_contabil } para evitar queries repetidas
    const contaCache = {}

    for (let i = 0; i < lancamentos.length; i++) {
      const lancamento = lancamentos[i]
      const tipo = String(lancamento.getString('tipo') || '').trim()
      const valor = Number(lancamento.get('valor') || 0)
      const contaId = String(lancamento.getString('conta') || '').trim()

      if (tipo === 'Credito') {
        totalCreditos += valor
      } else if (tipo === 'Debito') {
        totalDebitos += valor
      }

      let contaData = null
      if (contaId) {
        if (contaCache[contaId] !== undefined) {
          contaData = contaCache[contaId]
        } else {
          // Tentar ler do expand ou buscar direto
          try {
            const expands = lancamento.expanded('conta')
            if (expands && expands.length > 0) {
              const expConta = expands[0]
              contaData = {
                grupo: String(expConta.getString('grupo') || '').trim(),
                chave_contabil: Number(expConta.get('chave_contabil') || 0),
              }
            }
          } catch (_) {
            contaData = null
          }

          if (!contaData) {
            try {
              const contaRec = $app.findRecordById('plano_contas_itens', contaId)
              contaData = {
                grupo: String(contaRec.getString('grupo') || '').trim(),
                chave_contabil: Number(contaRec.get('chave_contabil') || 0),
              }
            } catch (_) {
              contaData = null
            }
          }

          contaCache[contaId] = contaData
        }
      }

      const grupo = contaData && contaData.grupo ? contaData.grupo : 'OUTROS'
      const chaveContabil = contaData && contaData.chave_contabil ? contaData.chave_contabil : 0

      // Counters by class
      if (tipo === 'Credito' && grupo === 'RECEITAS' && chaveContabil === 1000) {
        receitaBruta += valor
      } else if (tipo === 'Debito' && grupo === 'DEDUCOES') {
        deducoes += valor
      } else if (tipo === 'Debito' && grupo === 'CMV') {
        cmv += valor
      } else if (tipo === 'Debito' && grupo === 'DESPESAS') {
        despesasFixas += valor
      } else if (tipo === 'Credito' && grupo === 'RECEITAS' && chaveContabil === 1900) {
        receitasNaoOp += valor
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

    // Step D — CALCULATE DERIVED VALUES:
    const receitaLiquida = receitaBruta - deducoes
    const margemBruta = receitaLiquida - cmv
    const resultadoOperacional = margemBruta - despesasFixas
    const resultadoLiquido = resultadoOperacional + receitasNaoOp

    const margemBrutaPercent = receitaBruta > 0 ? (margemBruta / receitaBruta) * 100 : 0
    const resultadoOperacionalPercent =
      receitaBruta > 0 ? (resultadoOperacional / receitaBruta) * 100 : 0
    const resultadoLiquidoPercent = receitaBruta > 0 ? (resultadoLiquido / receitaBruta) * 100 : 0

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

    // Step F — RETURN RESPONSE:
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
      resultadoLiquido: resultadoLiquido,
      resultadoLiquidoPercent: resultadoLiquidoPercent,
      totalCreditos: totalCreditos,
      totalDebitos: totalDebitos,
      saldo: saldo,
      breakdown: breakdown,
    })
  } catch (err) {
    console.error('[dre] Erro ao gerar DRE:', err)
    return e.json(500, {
      message: 'Nao foi possivel gerar o DRE.',
    })
  }
})
