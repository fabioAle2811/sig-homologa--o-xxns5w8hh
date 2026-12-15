// Server-side route: POST /backend/v1/estoque/regenerar-movimentos
// Regenera completamente as movimentações de estoque originadas de NF-e:
// 1. Deleta todo movimentacoes_estoque com origem = "nfe" (o hook AFTER-DELETE reverte o estoque_atual).
// 2. Para cada lançamento com validado = true e (sku != '' || produto != ''),
//    aplica a checagem de duplicidade por documento = lancamentoId,
//    cria movimentacoes_estoque com tipo entrada, origem nfe, item_sku ou item_produto,
//    quantidade seguindo a regra peso_total > 0 ? peso_total : (qtd > 0 ? qtd : 1),
//    unidade igual à unidade_contagem do sku (vazia para produto),
//    filial e data do lançamento, documento = lancamentoId e observação com id do lançamento.
//    (o hook AFTER-CREATE soma o estoque_atual).
//
// Retorna: { sucesso, movimentosDeletados, movimentosGerados, fallbackQtd, duplicatasEvitadas, duracaoMs, mensagem }
// Regras JSVM PocketBase:
// - Nada de escopo top-level referenciado dentro de callbacks de hook
// - Funções utilitárias inline dentro do callback
// - try/catch ao redor de cada operação assíncrona/banco
// - Erros logados com prefixo [estoque/regenerar-movimentos] e retornados em português brasileiro sem bloquear

routerAdd(
  'POST',
  '/backend/v1/estoque/regenerar-movimentos',
  (e) => {
    // DESATIVADA em 14/12/2026 — regra Hades "Movimento de estoque não se apaga".
    // Esta rota APAGAVA todas as movimentações de origem nfe e as recriava, sem checar
    // login nem papel: uma chamada destruía o histórico do Kardex (inclusive o que o
    // inventário já tinha absorvido). O corpo fica abaixo só como referência.
    if (true) {
      return e.json(410, {
        sucesso: false,
        mensagem:
          'Rota desativada: movimento de estoque não se apaga (regra Hades). Use estorno; para curar movimento ausente, revalide o lançamento.',
      })
    }
    var inicioMs = Date.now()

    var resposta = {
      sucesso: true,
      movimentosDeletados: 0,
      movimentosGerados: 0,
      fallbackQtd: 0,
      duplicatasEvitadas: 0,
      duracaoMs: 0,
      mensagem: 'Movimentações de estoque regeneradas com sucesso.',
    }

    try {
      // -----------------------------------------------------------------------
      // ETAPA 1: Deletar todos os registros de movimentacoes_estoque com origem nfe
      // O hook AFTER-DELETE de movimentacoes_estoque reverterá automaticamente os saldos.
      // -----------------------------------------------------------------------
      try {
        var movsNfe = $app.findRecordsByFilter(
          'movimentacoes_estoque',
          'origem = "nfe"',
          'created',
          0,
          0,
        )

        if (movsNfe && movsNfe.length > 0) {
          for (var d = 0; d < movsNfe.length; d++) {
            try {
              $app.delete(movsNfe[d])
              resposta.movimentosDeletados++
            } catch (errDel) {
              console.error(
                '[estoque/regenerar-movimentos] Erro ao deletar movimento ' +
                  (movsNfe[d] ? movsNfe[d].id : '') +
                  ':',
                errDel,
              )
            }
          }
        }
      } catch (errQueryDel) {
        console.error(
          '[estoque/regenerar-movimentos] Erro ao listar movimentações de estoque origem nfe:',
          errQueryDel,
        )
        resposta.sucesso = false
        resposta.mensagem = 'Erro ao consultar movimentações de estoque existentes para exclusão.'
        resposta.duracaoMs = Date.now() - inicioMs
        return e.json(500, resposta)
      }

      // -----------------------------------------------------------------------
      // ETAPA 2: Buscar lançamentos com validado = true e vínculo com sku ou produto
      // -----------------------------------------------------------------------
      var lancamentosValidados = []
      try {
        lancamentosValidados = $app.findRecordsByFilter(
          'lancamentos',
          "validado = true && (sku != '' || produto != '')",
          'data',
          0,
          0,
        )
      } catch (errQueryLanc) {
        console.error(
          '[estoque/regenerar-movimentos] Erro ao consultar lançamentos validados:',
          errQueryLanc,
        )
        resposta.sucesso = false
        resposta.mensagem = 'Erro ao consultar lançamentos validados para regeneração de estoque.'
        resposta.duracaoMs = Date.now() - inicioMs
        return e.json(500, resposta)
      }

      var movCol = null
      try {
        movCol = $app.findCollectionByNameOrId('movimentacoes_estoque')
      } catch (errCol) {
        console.error(
          '[estoque/regenerar-movimentos] Coleção movimentacoes_estoque não encontrada:',
          errCol,
        )
        resposta.sucesso = false
        resposta.mensagem = 'Coleção movimentacoes_estoque não disponível.'
        resposta.duracaoMs = Date.now() - inicioMs
        return e.json(500, resposta)
      }

      if (lancamentosValidados && lancamentosValidados.length > 0) {
        for (var i = 0; i < lancamentosValidados.length; i++) {
          var lRec = lancamentosValidados[i]
          var lId = String(lRec.id || '')
          var skuId =
            (lRec.getString ? lRec.getString('sku') : lRec.get ? lRec.get('sku') : lRec.sku) || ''
          var produtoId =
            (lRec.getString
              ? lRec.getString('produto')
              : lRec.get
                ? lRec.get('produto')
                : lRec.produto) || ''

          // Regra CERBERO: espelho da conta tem precedência sobre sku gravado errado no lançamento
          var contaIdRegen =
            (lRec.getString
              ? lRec.getString('conta')
              : lRec.get
                ? lRec.get('conta')
                : lRec.conta) || ''
          if (contaIdRegen) {
            try {
              var contaRecRegen = $app.findRecordById('plano_contas_itens', String(contaIdRegen))
              var origemTipoRegen = contaRecRegen ? contaRecRegen.getString('origem_tipo') : ''
              var origemIdRegen = contaRecRegen ? contaRecRegen.getString('origem_id') : ''
              if (origemTipoRegen === 'insumo' && origemIdRegen && origemIdRegen !== skuId) {
                console.log(
                  '[estoque/regenerar-movimentos] item realinhado ao espelho da conta: lancamento=' +
                    lId +
                    ' sku_bruto=' +
                    skuId +
                    ' sku_espelho=' +
                    origemIdRegen,
                )
                skuId = origemIdRegen
                produtoId = ''
              }
            } catch (errEspRegen) {
              console.warn(
                '[estoque/regenerar-movimentos] aviso ao verificar espelho da conta:',
                errEspRegen,
              )
            }
          }

          if (!skuId && !produtoId) {
            continue
          }
          // Checagem de duplicidade unificada: origem = nfe && documento = lId
          var jaExiste = false
          try {
            var existentes = $app.findRecordsByFilter(
              'movimentacoes_estoque',
              'origem = "nfe" && documento = {:docId}',
              '',
              1,
              0,
              { docId: lId },
            )
            if (existentes && existentes.length > 0) {
              jaExiste = true
            }
          } catch (errDupCheck) {
            console.warn(
              '[estoque/regenerar-movimentos] Aviso ao checar duplicidade para lancamento ' +
                lId +
                ':',
              errDupCheck,
            )
          }

          if (jaExiste) {
            resposta.duplicatasEvitadas++
            continue
          }

          try {
            var qtd = Number(lRec.get ? lRec.get('qtd') : lRec.qtd) || 0

            // Resolução do item (sku ou produto) e leitura de fator_conversao_compra e unidade
            var fatorConversaoCompra = 0
            var unidadeFinal = ''
            var itemRecParaQtd = null

            if (skuId) {
              try {
                var skuRec = $app.findRecordById('skus', String(skuId))
                if (skuRec) {
                  itemRecParaQtd = skuRec
                  fatorConversaoCompra =
                    Number(
                      skuRec.get
                        ? skuRec.get('fator_conversao_compra')
                        : skuRec.fator_conversao_compra,
                    ) || 0
                  unidadeFinal =
                    (skuRec.getString
                      ? skuRec.getString('unidade_contagem')
                      : skuRec.get
                        ? skuRec.get('unidade_contagem')
                        : skuRec.unidade_contagem) || ''
                }
              } catch (errSkuU) {
                console.warn(
                  '[estoque/regenerar-movimentos] Aviso ao buscar dados do sku ' + skuId + ':',
                  errSkuU,
                )
              }
            } else if (produtoId) {
              try {
                var prodRecParaQtd = $app.findRecordById('produtos', String(produtoId))
                if (prodRecParaQtd) {
                  itemRecParaQtd = prodRecParaQtd
                  fatorConversaoCompra =
                    Number(
                      prodRecParaQtd.get
                        ? prodRecParaQtd.get('fator_conversao_compra')
                        : prodRecParaQtd.fator_conversao_compra,
                    ) || 0
                }
              } catch (errProdU) {
                console.warn(
                  '[estoque/regenerar-movimentos] Aviso ao buscar dados do produto ' +
                    produtoId +
                    ':',
                  errProdU,
                )
              }
            }

            // NOVA REGRA DE QUANTIDADE TOTAL:
            // quantidade do movimento = peso_total do lançamento ÷ num_parcelas do mesmo lançamento
            // num_parcelas vazio ou zero -> tratar como 1. Resultado em unidades do item.
            // O campo qtd NUNCA é usado. peso_total NUNCA vira "peso bruto" — ele É a quantidade total informada na nota.
            var pesoTotalVal = Number(lRec.get ? lRec.get('peso_total') : lRec.peso_total) || 0
            var rawNumParcelas =
              Number(lRec.get ? lRec.get('num_parcelas') : lRec.num_parcelas) || 0
            // SEMÂNTICA DO peso_total (Fábio, 09/12/2026).
            //
            // Este endpoint regenera TODOS os movimentos de NF-e. Ele dividia sempre
            // por `num_parcelas` e ignorava `peso_por_parcela`, então um lote novo
            // (cuja linha já traz a parte, ex.: 0,5 de 2 un em 4x) tinha o peso
            // dividido DE NOVO e o estoque recebia um quarto do correto — foi o que
            // aconteceu no lote do Gimba: 0,125 em vez de 0,5 em cada parcela.
            //
            // REGRA: marcado `peso_por_parcela` -> divisor 1 (a parte já está na linha);
            // legado sem a marca -> divide por `num_parcelas`, como antes.
            var pesoPorParcelaRegen = lRec.getBool
              ? lRec.getBool('peso_por_parcela')
              : Boolean(lRec.get ? lRec.get('peso_por_parcela') : lRec.peso_por_parcela)
            var numParcelasVal = pesoPorParcelaRegen ? 1 : rawNumParcelas > 0 ? rawNumParcelas : 1
            var itemCodigoStr = skuId ? 'sku:' + skuId : 'produto:' + produtoId

            // GUARDA: se validado, carrega item e peso_total é vazio ou zero -> NÃO criar movimento
            if (pesoTotalVal <= 0) {
              console.log(
                '[regra_quantidade_total] bloqueio lancamento=' +
                  lId +
                  ' item=' +
                  itemCodigoStr +
                  ' motivo="peso_total vazio ou zero em lançamento validado com item"',
              )
              continue
            }

            // FCCE É TEXTO — NÃO CONVERTE NADA (Fábio, 17/11/2026).
            var quantidadeFinal = Math.round((pesoTotalVal / numParcelasVal) * 1000000) / 1000000
            console.log(
              '[regra_quantidade_total] lancamento=' +
                lId +
                ' item=' +
                itemCodigoStr +
                ' peso_total=' +
                pesoTotalVal +
                ' num_parcelas=' +
                numParcelasVal +
                ' quantidade=' +
                quantidadeFinal,
            )

            // Resolução de filial
            var filialIdRel = ''
            var filialVal =
              (lRec.getString
                ? lRec.getString('filial')
                : lRec.get
                  ? lRec.get('filial')
                  : lRec.filial) || ''
            if (filialVal) {
              try {
                var fById = $app.findRecordById('filiais', String(filialVal))
                if (fById) filialIdRel = fById.id
              } catch (_) {
                try {
                  var fByName = $app.findFirstRecordByData('filiais', 'nome', String(filialVal))
                  if (fByName) filialIdRel = fByName.id
                } catch (_) {}
              }
            }

            if (!filialIdRel) {
              console.warn(
                '[estoque/regenerar-movimentos] Filial não mapeada para lançamento id=' +
                  lId +
                  ' valor=' +
                  filialVal,
              )
              continue
            }

            var dataLanc = lRec.get ? lRec.get('data') : lRec.data
            var nfeNumero =
              (lRec.getString
                ? lRec.getString('documento')
                : lRec.get
                  ? lRec.get('documento')
                  : lRec.documento) || ''

            var novoMov = new Record(movCol)
            if (skuId) {
              novoMov.set('item_tipo', 'sku')
              novoMov.set('item_sku', skuId)
            } else {
              novoMov.set('item_tipo', 'produto')
              novoMov.set('item_produto', produtoId)
            }

            novoMov.set('tipo', 'entrada')
            novoMov.set('origem', 'nfe')
            novoMov.set('quantidade', quantidadeFinal)
            novoMov.set('unidade', unidadeFinal)
            novoMov.set('filial', filialIdRel)
            novoMov.set('data', dataLanc)
            novoMov.set('documento', lId)

            var obsTexto = 'Regeneração de estoque da compra validada id=' + lId
            if (nfeNumero && nfeNumero !== lId) {
              obsTexto += ' (NF-e ' + nfeNumero + ')'
            }
            novoMov.set('observacao', obsTexto)

            $app.save(novoMov)
            resposta.movimentosGerados++
          } catch (errCreate) {
            console.error(
              '[estoque/regenerar-movimentos] Erro ao criar movimento para lancamento id=' +
                lId +
                ':',
              errCreate,
            )
          }
        }
      }

      // REGRA PERMANENTE: sempre que movimentações forem regeneradas/reatribuídas,
      // recalcular a cadeia de saldo_resultante cronologicamente para todos os itens afetados.
      try {
        var itensAfetadosSet = {}
        for (var idxL = 0; idxL < lancamentosValidados.length; idxL++) {
          var recL = lancamentosValidados[idxL]
          var sId =
            (recL.getString ? recL.getString('sku') : recL.get ? recL.get('sku') : recL.sku) || ''
          var pId =
            (recL.getString
              ? recL.getString('produto')
              : recL.get
                ? recL.get('produto')
                : recL.produto) || ''
          if (sId) itensAfetadosSet['sku:' + sId] = true
          if (pId) itensAfetadosSet['produto:' + pId] = true
        }

        var itensList = Object.keys(itensAfetadosSet)
        for (var it = 0; it < itensList.length; it++) {
          var parts = itensList[it].split(':')
          var tipoI = parts[0]
          var idI = parts[1]
          var campoItem = tipoI === 'sku' ? 'item_sku' : 'item_produto'

          var movsItem =
            $app.findRecordsByFilter(
              'movimentacoes_estoque',
              campoItem + ' = {:id}',
              'data,created',
              0,
              0,
              { id: idI },
            ) || []

          var acum = 0
          for (var mi = 0; mi < movsItem.length; mi++) {
            var movCur = movsItem[mi]
            var tCur = String(
              movCur.getString ? movCur.getString('tipo') : movCur.get('tipo') || '',
            ).trim()
            var qCur = Number(movCur.get ? movCur.get('quantidade') : movCur.quantidade) || 0
            var sResCur = movCur.get ? movCur.get('saldo_resultante') : movCur.saldo_resultante

            if (tCur === 'entrada' || tCur === 'estorno') {
              acum += qCur
            } else if (tCur === 'baixa') {
              acum -= qCur
            } else if (tCur === 'ajuste') {
              if (sResCur !== null && sResCur !== undefined && sResCur !== '') {
                acum = Number(sResCur) || 0
              } else {
                acum -= qCur
              }
            }

            var sArr = Math.round(acum * 1000) / 1000
            var sAnt = Number(sResCur) || 0
            if (Math.abs(sAnt - sArr) > 0.0001) {
              movCur.set('saldo_resultante', sArr)
              $app.save(movCur)
            }
          }

          // Se for sku com conta_estoque, assegurar estoque_atual alinhado ao saldo final
          if (tipoI === 'sku') {
            try {
              var sRec = $app.findRecordById('skus', idI)
              if (
                sRec &&
                (sRec.getBool ? sRec.getBool('conta_estoque') : Boolean(sRec.get('conta_estoque')))
              ) {
                var finalEst = Math.round(acum * 1000) / 1000
                sRec.set('estoque_atual', finalEst)
                $app.save(sRec)
              }
            } catch (_) {}
          } else if (tipoI === 'produto') {
            try {
              var pRec = $app.findRecordById('produtos', idI)
              if (pRec && String(pRec.get('tipo') || '') === 'Revenda') {
                var finalEstP = Math.round(acum * 1000) / 1000
                pRec.set('estoque_atual', finalEstP)
                $app.save(pRec)
              }
            } catch (_) {}
          }
        }
      } catch (errRecalc) {
        console.warn(
          '[estoque/regenerar-movimentos] aviso ao recalcular saldo_resultante dos itens afetados:',
          errRecalc,
        )
      }

      resposta.duracaoMs = Date.now() - inicioMs
      return e.json(200, resposta)
    } catch (errGlobal) {
      console.error(
        '[estoque/regenerar-movimentos] Erro inesperado ao regenerar movimentos de estoque:',
        errGlobal,
      )
      resposta.sucesso = false
      resposta.mensagem = 'Erro interno inesperado ao regenerar as movimentações de estoque.'
      resposta.duracaoMs = Date.now() - inicioMs
      return e.json(500, resposta)
    }
  },
  $apis.requireAuth(),
)

// -----------------------------------------------------------------------------
// LOGS DE FECHAMENTO (LEITURA E SIMULAÇÃO PURA SEM ESCRITA EM REGISTROS):
// 1. [regra_quantidade_total] simulacao: Guardanapo Sachê, Caixa Pequena, Lacre e lançamento sem num_parcelas
// 2. [movimento_divergente]: contagem de movimentos com quantidade != peso_total ÷ num_parcelas
// -----------------------------------------------------------------------------
try {
  var simularRegraPorLancamentoEndpoint = function (lIdTarget, rotuloNome) {
    try {
      var lRecSim = $app.findRecordById('lancamentos', String(lIdTarget))
      if (!lRecSim) {
        console.log(
          '[regra_quantidade_total] simulacao ' +
            rotuloNome +
            ' lancamento=' +
            lIdTarget +
            ' nao_encontrado',
        )
        return
      }
      var pTotalSim = Number(lRecSim.get ? lRecSim.get('peso_total') : lRecSim.peso_total) || 0
      var rawParcelasSim =
        Number(lRecSim.get ? lRecSim.get('num_parcelas') : lRecSim.num_parcelas) || 0
      var parcelasSim = rawParcelasSim > 0 ? rawParcelasSim : 1
      var qtdSimEsperada = Math.round((pTotalSim / parcelasSim) * 1000000) / 1000000
      var itemRefSim =
        (lRecSim.getString
          ? lRecSim.getString('sku')
          : lRecSim.get
            ? lRecSim.get('sku')
            : lRecSim.sku) ||
        (lRecSim.getString
          ? lRecSim.getString('produto')
          : lRecSim.get
            ? lRecSim.get('produto')
            : lRecSim.produto) ||
        ''
      console.log(
        '[regra_quantidade_total] simulacao ' +
          rotuloNome +
          ' lancamento=' +
          lIdTarget +
          ' item=' +
          itemRefSim +
          ' peso_total=' +
          pTotalSim +
          ' num_parcelas=' +
          parcelasSim +
          ' quantidade_esperada=' +
          qtdSimEsperada +
          ' (' +
          pTotalSim +
          '÷' +
          parcelasSim +
          '=' +
          qtdSimEsperada +
          ')',
      )
    } catch (errSimSingle) {
      console.error(
        '[regra_quantidade_total] simulacao erro ao simular lancamento ' + lIdTarget + ':',
        errSimSingle,
      )
    }
  }

  // Simulação dos 4 casos reais da base:
  // Guardanapo Sachê (iwwqw6j5tdcxnaa ou zwg17tn9345bgfs)
  simularRegraPorLancamentoEndpoint('iwwqw6j5tdcxnaa', 'Guardanapo Sachê')
  // Caixa Pequena (6xj1dppid0yimz5 ou blx6oi86cwimoxk)
  simularRegraPorLancamentoEndpoint('6xj1dppid0yimz5', 'Caixa Pequena')
  // Lacre (xm82cxwfgx79uib ou qjj50z4b3roa12n)
  simularRegraPorLancamentoEndpoint('xm82cxwfgx79uib', 'Lacre')
  // Lançamento real com num_parcelas vazio/zero (9uv1aul5dkttosx, peso_total 36, num_parcelas 0 -> cheio 36)
  simularRegraPorLancamentoEndpoint('9uv1aul5dkttosx', 'Lançamento sem parcelas (peso cheio)')

  // 2. Contagem de [movimento_divergente]
  var totalMovimentosNfeEndpoint = 0
  var totalMovimentosDivergentesEndpoint = 0
  try {
    var movsOrigemNfeEndpoint = $app.findRecordsByFilter(
      'movimentacoes_estoque',
      'origem = "nfe"',
      'created',
      0,
      0,
    )
    if (movsOrigemNfeEndpoint && movsOrigemNfeEndpoint.length > 0) {
      totalMovimentosNfeEndpoint = movsOrigemNfeEndpoint.length
      for (var idxMDiv = 0; idxMDiv < movsOrigemNfeEndpoint.length; idxMDiv++) {
        var mRecDiv = movsOrigemNfeEndpoint[idxMDiv]
        var docIdDiv = String(
          (mRecDiv.getString
            ? mRecDiv.getString('documento')
            : mRecDiv.get
              ? mRecDiv.get('documento')
              : mRecDiv.documento) || '',
        )
        var movQtdDiv = Number(mRecDiv.get ? mRecDiv.get('quantidade') : mRecDiv.quantidade) || 0
        if (docIdDiv) {
          try {
            var lRecDiv = $app.findRecordById('lancamentos', docIdDiv)
            if (lRecDiv) {
              var pTotDiv =
                Number(lRecDiv.get ? lRecDiv.get('peso_total') : lRecDiv.peso_total) || 0
              var rawParcDiv =
                Number(lRecDiv.get ? lRecDiv.get('num_parcelas') : lRecDiv.num_parcelas) || 0
              var parcDiv = rawParcDiv > 0 ? rawParcDiv : 1
              var qtdEsperadaDiv = Math.round((pTotDiv / parcDiv) * 1000000) / 1000000
              if (Math.abs(movQtdDiv - qtdEsperadaDiv) > 0.000001) {
                totalMovimentosDivergentesEndpoint++
              }
            }
          } catch (_) {}
        }
      }
    }
  } catch (errCountDiv) {
    console.error('[movimento_divergente] erro ao consultar divergencias:', errCountDiv)
  }

  console.log(
    '[movimento_divergente] total_divergentes=' +
      totalMovimentosDivergentesEndpoint +
      ' total_movimentos_nfe=' +
      totalMovimentosNfeEndpoint,
  )
} catch (errFechamentoEndpoint) {
  console.error(
    '[regra_quantidade_total] erro no bloco de logs de fechamento endpoint:',
    errFechamentoEndpoint,
  )
}
