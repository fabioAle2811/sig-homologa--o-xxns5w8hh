// Server-side route: POST /backend/v1/liquidar-lancamento
// Endpoint para liquidar ou reabrir (desfazer liquidação de) um ou múltiplos lançamentos financeiros.
// Requer autenticação ($apis.requireAuth()).
//
// Parâmetros no body JSON:
// - id (string, opcional se ids estiver presente): ID do lançamento
// - ids (array de strings, opcional): Lista de IDs para liquidação em lote compartilhando o mesmo liquidacao_id
// - liquidado (bool, obrigatório): true para liquidar, false para reabrir
// - data_liquidacao (date string, obrigatório quando liquidado === true)
// - conta_liquidacao (string, ID de contas_pagamento, obrigatório quando liquidado === true)
// - modo (string, 'taxas' | 'total', opcional, default 'taxas')
// - valor_liquidacao (number, opcional)
// - multa (number, opcional, default 0)
// - juros (number, opcional, default 0)
// - outras_taxas (number, opcional, default 0)
// - desconto (number, opcional, default 0)
//
// Regras JSVM:
// - Funções utilitárias DENTRO do callback
// - Sem referências top-level
// - try/catch defensivo
// - Mensagens de erro em PT-BR sem detalhes técnicos

routerAdd(
  'POST',
  '/backend/v1/liquidar-lancamento',
  (e) => {
    var authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { success: false, message: 'Não autenticado.' })
    }

    // Helpers internos do callback (padrão JSVM Goja)
    var toStr = function (v) {
      if (v === null || v === undefined) return ''
      return String(v).trim()
    }

    var parseDateString = function (raw) {
      if (!raw) return ''
      var s = String(raw).trim()
      // Aceita YYYY-MM-DD ou ISO
      var match = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
      if (!match) return ''
      var y = parseInt(match[1], 10)
      var m = parseInt(match[2], 10)
      var d = parseInt(match[3], 10)
      if (m < 1 || m > 12 || d < 1 || d > 31) return ''
      // Formata como data PocketBase YYYY-MM-DD 00:00:00.000Z
      var mm = m < 10 ? '0' + m : '' + m
      var dd = d < 10 ? '0' + d : '' + d
      return match[1] + '-' + mm + '-' + dd + ' 00:00:00.000Z'
    }

    var round2 = function (num) {
      return Math.round(Number(num) * 100) / 100
    }

    var generateUid = function () {
      var chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
      var res = 'liq_'
      for (var i = 0; i < 15; i++) {
        var idx = Math.floor(Math.random() * chars.length)
        res += chars.charAt(idx)
      }
      return res
    }

    // Contas fixas do plano de contas
    var CONTA_ENCARGOS_ID = '55lzosdozpc0ttg' // 4600004 - IOF, Multa, Juros e Encargos (Debito / Debito)
    var CONTA_DESCONTO_ID = 'j6lci4uqk61wbn1' // 2101004 - Descontos e Cortesias (Credito / Credito)

    try {
      var body = e.requestInfo().body || {}
      var rawIds = body.ids
      var singleId = toStr(body.id)
      var targetIds = []

      if (Array.isArray(rawIds) && rawIds.length > 0) {
        for (var idx = 0; idx < rawIds.length; idx++) {
          var sid = toStr(rawIds[idx])
          if (sid && targetIds.indexOf(sid) === -1) {
            targetIds.push(sid)
          }
        }
      } else if (singleId) {
        targetIds.push(singleId)
      }

      var isBatch = Array.isArray(rawIds) && rawIds.length > 0
      var liquidado = Boolean(body.liquidado)

      if (targetIds.length === 0) {
        return e.json(400, {
          success: false,
          message: 'Lançamento não informado.',
        })
      }

      // Se for modo individual antigo (somente singleId e não ids)
      if (!isBatch) {
        var lancamentoId = targetIds[0]
        var lancamento = null
        try {
          lancamento = $app.findRecordById('lancamentos', lancamentoId)
        } catch (_) {
          return e.json(404, {
            success: false,
            message: 'Lançamento não encontrado.',
          })
        }

        if (liquidado) {
          // Cerca: lançamento inativo não pode ser liquidado
          if (lancamento.get('ativo') === false || lancamento.getBool('ativo') === false) {
            return e.json(400, {
              success: false,
              message: 'Lançamento inativo não pode ser liquidado. Reative-o antes.',
            })
          }

          // Validações para liquidação
          var rawDataLiquidacao = toStr(body.data_liquidacao)
          var parsedDate = parseDateString(rawDataLiquidacao)
          if (!parsedDate) {
            return e.json(400, {
              success: false,
              message: 'Data de quitação inválida ou não informada.',
            })
          }

          var contaLiquidacaoId = toStr(body.conta_liquidacao)
          if (!contaLiquidacaoId) {
            return e.json(400, {
              success: false,
              message: 'Conta de liquidação não informada.',
            })
          }

          var contaRec = null
          try {
            contaRec = $app.findRecordById('contas_pagamento', contaLiquidacaoId)
          } catch (_) {
            return e.json(400, {
              success: false,
              message: 'Conta de liquidação não encontrada.',
            })
          }

          if (!contaRec || !contaRec.getBool('ativo')) {
            return e.json(400, {
              success: false,
              message: 'A conta de liquidação selecionada não está ativa.',
            })
          }

          var contaTipo = toStr(contaRec.get('tipo'))
          // Cenário 1 de faturas (v0.0.1510): Cartao Credito PODE liquidar — a fatura
          // é a dívida e a quitação por ela é o fluxo legítimo; o dinheiro real sai
          // pela transferência banco→cartão (transferencia_conta.js).
          // Cartao Debito segue bloqueado (débito direto é sempre na conta corrente).
          if (contaTipo === 'Cartao Debito') {
            return e.json(400, {
              success: false,
              message: 'Conta de cartão de débito não pode liquidar lançamentos.',
            })
          }

          // Refinamento do Fábio (01/11, v0.0.1522): fatura de cartão NÃO liquida
          // item individualmente — somente em conjunto (lote com ids[]), na tela
          // /faturas: fatura inteira ou amortização por seleção.
          if (contaTipo === 'Cartao Credito') {
            return e.json(400, {
              success: false,
              message:
                'Fatura de cartao nao liquida item individualmente — use Liquidar fatura ou selecao na tela /faturas',
            })
          }

          // Validação de ajustes
          var rawMulta = body.multa !== undefined && body.multa !== null ? Number(body.multa) : 0
          var rawJuros = body.juros !== undefined && body.juros !== null ? Number(body.juros) : 0
          var rawOutrasTaxas =
            body.outras_taxas !== undefined && body.outras_taxas !== null
              ? Number(body.outras_taxas)
              : 0
          var rawDesconto =
            body.desconto !== undefined && body.desconto !== null ? Number(body.desconto) : 0

          if (
            isNaN(rawMulta) ||
            rawMulta < 0 ||
            isNaN(rawJuros) ||
            rawJuros < 0 ||
            isNaN(rawOutrasTaxas) ||
            rawOutrasTaxas < 0 ||
            isNaN(rawDesconto) ||
            rawDesconto < 0
          ) {
            return e.json(400, {
              success: false,
              message: 'Valores de multa, juros, taxas ou desconto não podem ser negativos.',
            })
          }

          var modo = toStr(body.modo).toLowerCase()
          if (modo !== 'total') {
            modo = 'taxas'
          }

          var originalValor = Number(lancamento.get('valor') || 0)
          var computedTotal = 0
          var finalMulta = 0
          var finalJuros = 0
          var finalOutrasTaxas = 0
          var finalDesconto = 0

          if (modo === 'total') {
            var rawValorLiq = Number(body.valor_liquidacao)
            if (isNaN(rawValorLiq) || rawValorLiq <= 0) {
              return e.json(400, {
                success: false,
                message: 'O valor de liquidação informado deve ser maior que zero.',
              })
            }
            computedTotal = round2(rawValorLiq)
            finalMulta = 0
            finalJuros = 0
            finalOutrasTaxas = 0
            finalDesconto = 0
          } else {
            finalMulta = round2(rawMulta)
            finalJuros = round2(rawJuros)
            finalOutrasTaxas = round2(rawOutrasTaxas)
            finalDesconto = round2(rawDesconto)
            computedTotal = round2(
              originalValor + finalMulta + finalJuros + finalOutrasTaxas - finalDesconto,
            )
            if (computedTotal < 0) {
              return e.json(400, {
                success: false,
                message: 'O valor total liquidado não pode ser negativo.',
              })
            }
          }

          // Se já tiver liquidacao_id reutiliza, senão cria um novo
          var currentLiqId = toStr(lancamento.getString('liquidacao_id'))
          var sharedLiqId = currentLiqId || generateUid()

          // Remove quaisquer ajustes derivados anteriores para esse liquidacao_id (idempotência)
          if (currentLiqId) {
            try {
              var existingDerived = $app.findRecordsByFilter(
                'lancamentos',
                'liquidacao_id = {:lid} && tipo_origem = "ajuste_liquidacao"',
                '',
                100,
                0,
                { lid: currentLiqId },
              )
              for (var dIdx = 0; dIdx < existingDerived.length; dIdx++) {
                $app.delete(existingDerived[dIdx])
              }
            } catch (delPrevErr) {
              console.error('Erro ao limpar ajustes anteriores:', delPrevErr)
            }
          }

          // Atualiza lançamento original
          lancamento.set('liquidado', true)
          lancamento.set('data_liquidacao', parsedDate)
          lancamento.set('conta_liquidacao', contaLiquidacaoId)
          lancamento.set('valor_liquidacao', computedTotal)
          lancamento.set('multa', finalMulta)
          lancamento.set('juros', finalJuros)
          lancamento.set('outras_taxas', finalOutrasTaxas)
          lancamento.set('desconto', finalDesconto)
          lancamento.set('liquidacao_id', sharedLiqId)
          lancamento.set('tipo_origem', 'lancamento')
          if (body.obs_liquidacao !== undefined) {
            var rawObs = toStr(body.obs_liquidacao)
            lancamento.set(
              'obs_liquidacao',
              rawObs.length > 200 ? rawObs.substring(0, 200) : rawObs,
            )
          }
          $app.save(lancamento)

          // Criação dos lançamentos derivados se houver ajustes
          var colLancamentos = $app.findCollectionByNameOrId('lancamentos')
          var originalFilial = lancamento.getString('filial')
          var originalFavorecido = lancamento.getString('favorecido')
          var originalDocumento = lancamento.getString('documento')
          var originalContaPgto = lancamento.getString('conta_pagamento')

          var createDerivedRecord = function (descNome, contaId, tipo, natureza, valorAjuste) {
            if (!valorAjuste || valorAjuste <= 0) return null
            var rec = new Record(colLancamentos)
            rec.set('data', parsedDate)
            rec.set('vencimento', parsedDate)
            rec.set('conta', contaId)
            rec.set('filial', originalFilial)
            rec.set('valor', round2(valorAjuste))
            rec.set('tipo', tipo)
            rec.set('natureza', natureza)
            rec.set('descricao', 'Ajuste de liquidacao ' + descNome)
            if (originalDocumento) rec.set('documento', originalDocumento)
            if (originalFavorecido) rec.set('favorecido', originalFavorecido)
            if (originalContaPgto) rec.set('conta_pagamento', originalContaPgto)
            rec.set('conta_liquidacao', contaLiquidacaoId)
            rec.set('data_liquidacao', parsedDate)
            rec.set('liquidado', true)
            rec.set('conciliado', false)
            rec.set('ativo', true)
            rec.set('liquidacao_id', sharedLiqId)
            rec.set('tipo_origem', 'ajuste_liquidacao')
            $app.save(rec)
            return rec
          }

          var createdCount = 0

          if (modo === 'taxas') {
            if (finalMulta > 0) {
              createDerivedRecord('Multa', CONTA_ENCARGOS_ID, 'Debito', 'Debito', finalMulta)
              createdCount++
            }
            if (finalJuros > 0) {
              createDerivedRecord('Juros', CONTA_ENCARGOS_ID, 'Debito', 'Debito', finalJuros)
              createdCount++
            }
            if (finalOutrasTaxas > 0) {
              createDerivedRecord(
                'Outras taxas',
                CONTA_ENCARGOS_ID,
                'Debito',
                'Debito',
                finalOutrasTaxas,
              )
              createdCount++
            }
            if (finalDesconto > 0) {
              createDerivedRecord(
                'Desconto',
                CONTA_DESCONTO_ID,
                'Credito',
                'Credito',
                finalDesconto,
              )
              createdCount++
            }
          } else {
            // modo === 'total'
            var diff = round2(computedTotal - originalValor)
            if (diff > 0.0001) {
              createDerivedRecord('Encargos', CONTA_ENCARGOS_ID, 'Debito', 'Debito', diff)
              createdCount++
            } else if (diff < -0.0001) {
              createDerivedRecord(
                'Desconto',
                CONTA_DESCONTO_ID,
                'Credito',
                'Credito',
                Math.abs(diff),
              )
              createdCount++
            }
          }

          return e.json(200, {
            success: true,
            message: 'Lançamento liquidado com sucesso.',
            has_ajustes: createdCount > 0,
            record: {
              id: lancamento.id,
              liquidado: true,
              data_liquidacao: lancamento.getString('data_liquidacao'),
              conta_liquidacao: contaLiquidacaoId,
              valor_liquidacao: computedTotal,
              multa: finalMulta,
              juros: finalJuros,
              outras_taxas: finalOutrasTaxas,
              desconto: finalDesconto,
              liquidacao_id: sharedLiqId,
              tipo_origem: 'lancamento',
              obs_liquidacao: lancamento.getString('obs_liquidacao'),
            },
          })
        } else {
          // Reabertura individual
          var isConciliado =
            lancamento.getBool('conciliado') ||
            Boolean(lancamento.get('conciliado')) ||
            toStr(lancamento.getString('conciliado_mov_id')) !== ''
          if (isConciliado) {
            return e.json(400, {
              success: false,
              message: 'Desconcilie o lançamento antes de reabrir a liquidação.',
            })
          }

          var liqIdToClean = toStr(lancamento.getString('liquidacao_id'))

          var groupRecordIds = [lancamentoId]
          if (liqIdToClean) {
            try {
              var groupRecords = $app.findRecordsByFilter(
                'lancamentos',
                'liquidacao_id = {:lid}',
                '',
                100,
                0,
                { lid: liqIdToClean },
              )
              for (var gIdx = 0; gIdx < groupRecords.length; gIdx++) {
                var gid = groupRecords[gIdx].id
                if (groupRecordIds.indexOf(gid) === -1) {
                  groupRecordIds.push(gid)
                }
              }
            } catch (fetchGroupErr) {
              console.error('Erro ao buscar grupo para reabertura:', fetchGroupErr)
            }
          }

          for (var rIdx = 0; rIdx < groupRecordIds.length; rIdx++) {
            var targetLancId = groupRecordIds[rIdx]
            try {
              var movimentos = $app.findRecordsByFilter(
                'movimentos_extrato',
                'conciliado_com = {:lid}',
                '',
                100,
                0,
                { lid: targetLancId },
              )
              if (Array.isArray(movimentos)) {
                for (var mIdx = 0; mIdx < movimentos.length; mIdx++) {
                  var mov = movimentos[mIdx]
                  mov.set('conciliado_com', null)
                  $app.save(mov)
                }
              }
            } catch (movErr) {
              console.error('Erro ao desvincular conciliação de movimentos de extrato:', movErr)
            }
          }

          if (liqIdToClean) {
            try {
              var derivedRecords = $app.findRecordsByFilter(
                'lancamentos',
                'liquidacao_id = {:lid} && tipo_origem = "ajuste_liquidacao"',
                '',
                100,
                0,
                { lid: liqIdToClean },
              )
              for (var dIdx2 = 0; dIdx2 < derivedRecords.length; dIdx2++) {
                $app.delete(derivedRecords[dIdx2])
              }
            } catch (delDerivedErr) {
              console.error('Erro ao deletar lançamentos derivados do grupo:', delDerivedErr)
            }
          }

          lancamento.set('liquidado', false)
          lancamento.set('data_liquidacao', null)
          lancamento.set('conta_liquidacao', null)
          lancamento.set('valor_liquidacao', null)
          lancamento.set('multa', 0)
          lancamento.set('juros', 0)
          lancamento.set('outras_taxas', 0)
          lancamento.set('desconto', 0)
          lancamento.set('liquidacao_id', null)
          lancamento.set('obs_liquidacao', '')
          $app.save(lancamento)

          return e.json(200, {
            success: true,
            message: 'Liquidação desfeita com sucesso.',
            record: {
              id: lancamento.id,
              liquidado: false,
              data_liquidacao: null,
              conta_liquidacao: null,
              valor_liquidacao: null,
              multa: 0,
              juros: 0,
              outras_taxas: 0,
              desconto: 0,
              liquidacao_id: null,
              tipo_origem: lancamento.getString('tipo_origem') || 'lancamento',
              obs_liquidacao: '',
            },
          })
        }
      }

      // -------------------------------------------------------------
      // MODO EM LOTE (ids presente e não-vazio)
      // -------------------------------------------------------------
      if (!liquidado) {
        // Se for reabertura em lote
        var batchFailed = []
        var batchSuccess = 0
        for (var bReabIdx = 0; bReabIdx < targetIds.length; bReabIdx++) {
          var bReabId = targetIds[bReabIdx]
          try {
            var bLanc = $app.findRecordById('lancamentos', bReabId)
            var bIsConciliado =
              bLanc.getBool('conciliado') ||
              Boolean(bLanc.get('conciliado')) ||
              toStr(bLanc.getString('conciliado_mov_id')) !== ''
            if (bIsConciliado) {
              batchFailed.push(bReabId)
              continue
            }

            var bLiqId = toStr(bLanc.getString('liquidacao_id'))
            if (bLiqId) {
              try {
                var bDerived = $app.findRecordsByFilter(
                  'lancamentos',
                  'liquidacao_id = {:lid} && tipo_origem = "ajuste_liquidacao"',
                  '',
                  100,
                  0,
                  { lid: bLiqId },
                )
                for (var bd = 0; bd < bDerived.length; bd++) {
                  $app.delete(bDerived[bd])
                }
              } catch (_) {}
            }
            try {
              var bMovs = $app.findRecordsByFilter(
                'movimentos_extrato',
                'conciliado_com = {:lid}',
                '',
                100,
                0,
                { lid: bReabId },
              )
              for (var bm = 0; bm < bMovs.length; bm++) {
                bMovs[bm].set('conciliado_com', null)
                $app.save(bMovs[bm])
              }
            } catch (_) {}

            bLanc.set('liquidado', false)
            bLanc.set('data_liquidacao', null)
            bLanc.set('conta_liquidacao', null)
            bLanc.set('valor_liquidacao', null)
            bLanc.set('multa', 0)
            bLanc.set('juros', 0)
            bLanc.set('outras_taxas', 0)
            bLanc.set('desconto', 0)
            bLanc.set('liquidacao_id', null)
            bLanc.set('obs_liquidacao', '')
            $app.save(bLanc)
            batchSuccess++
          } catch (_) {
            batchFailed.push(bReabId)
          }
        }

        return e.json(200, {
          success: batchSuccess > 0,
          message: 'Liquidação em lote desfeita com sucesso.',
          count: batchSuccess,
          failed_ids: batchFailed,
        })
      }

      // Validações comuns do lote para liquidação (liquidado === true)
      var rawBatchData = toStr(body.data_liquidacao)
      var parsedBatchDate = parseDateString(rawBatchData)
      if (!parsedBatchDate) {
        return e.json(400, {
          success: false,
          message: 'Data de quitação inválida ou não informada.',
        })
      }

      var batchContaLiqId = toStr(body.conta_liquidacao)
      if (!batchContaLiqId) {
        return e.json(400, {
          success: false,
          message: 'Conta de liquidação não informada.',
        })
      }

      var batchContaRec = null
      try {
        batchContaRec = $app.findRecordById('contas_pagamento', batchContaLiqId)
      } catch (_) {
        return e.json(400, {
          success: false,
          message: 'Conta de liquidação não encontrada.',
        })
      }

      if (!batchContaRec || !batchContaRec.getBool('ativo')) {
        return e.json(400, {
          success: false,
          message: 'A conta de liquidação selecionada não está ativa.',
        })
      }

      var batchContaTipo = toStr(batchContaRec.get('tipo'))
      // Cenário 1 de faturas (v0.0.1510): Cartao Credito PODE liquidar (mesma regra
      // do caminho individual); Cartao Debito segue bloqueado.
      if (batchContaTipo === 'Cartao Debito') {
        return e.json(400, {
          success: false,
          message: 'Conta de cartão de débito não pode liquidar lançamentos.',
        })
      }

      // Refinamento 01/11 (v0.0.1524): REABRIR em lote sobre cartão de crédito é
      // PERMITIDO — é o caminho de reversão da liquidação da fatura (desfazer
      // seleção/fatura inteira liquidada por engano). Só liquidação nova é conjunta.
      var isBatchReopen = liquidado === false
      if (batchContaTipo === 'Cartao Credito' && isBatchReopen) {
        batchContaTipo = ''
      }
      // Refinamento do Fábio (01/11, v0.0.1522): no lote, liquidação sobre cartão
      // de crédito exige que TODOS os ids sejam do MESMO cartão (a fatura é a
      // unidade de liquidação; amortização = seleção dentro de uma fatura).
      if (batchContaTipo === 'Cartao Credito') {
        var cartaoLoteId = toStr(batchContaLiqId)
        for (var ckIdx = 0; ckIdx < targetIds.length; ckIdx++) {
          var ckLanc = null
          try {
            ckLanc = $app.findRecordById('lancamentos', targetIds[ckIdx])
          } catch (_) {
            return e.json(400, {
              success: false,
              message: 'Lançamento não encontrado no lote: ' + targetIds[ckIdx],
            })
          }
          var ckContaPag = toStr(ckLanc.getString('conta_pagamento'))
          if (ckContaPag !== cartaoLoteId) {
            return e.json(400, {
              success: false,
              message:
                'Liquidação de fatura exige que todos os itens sejam do mesmo cartao de credito',
            })
          }
        }
      }

      var rawBatchMulta = body.multa !== undefined && body.multa !== null ? Number(body.multa) : 0
      var rawBatchJuros = body.juros !== undefined && body.juros !== null ? Number(body.juros) : 0
      var rawBatchOutrasTaxas =
        body.outras_taxas !== undefined && body.outras_taxas !== null
          ? Number(body.outras_taxas)
          : 0
      var rawBatchDesconto =
        body.desconto !== undefined && body.desconto !== null ? Number(body.desconto) : 0

      if (
        isNaN(rawBatchMulta) ||
        rawBatchMulta < 0 ||
        isNaN(rawBatchJuros) ||
        rawBatchJuros < 0 ||
        isNaN(rawBatchOutrasTaxas) ||
        rawBatchOutrasTaxas < 0 ||
        isNaN(rawBatchDesconto) ||
        rawBatchDesconto < 0
      ) {
        return e.json(400, {
          success: false,
          message: 'Valores de multa, juros, taxas ou desconto não podem ser negativos.',
        })
      }

      var batchModo = toStr(body.modo).toLowerCase()
      if (batchModo !== 'total') {
        batchModo = 'taxas'
      }

      var batchFinalMulta = round2(rawBatchMulta)
      var batchFinalJuros = round2(rawBatchJuros)
      var batchFinalOutrasTaxas = round2(rawBatchOutrasTaxas)
      var batchFinalDesconto = round2(rawBatchDesconto)

      // Gera um ÚNICO liquidacao_id compartilhado por todo o lote
      var sharedBatchLiqId = generateUid()
      var colBatchLancamentos = $app.findCollectionByNameOrId('lancamentos')

      var batchSuccessCount = 0
      var batchFailedIds = []
      var batchDerivedCount = 0
      // FIX 11/11/2026: as taxas informadas no modal são um atributo do LOTE, não
      // de cada título. Elas caem UMA vez, no primeiro item liquidado com sucesso
      // (mesma regra de src/lib/liquidacao-lote.ts). Antes, o loop aplicava
      // batchFinalMulta em TODOS os itens: 2 títulos com R$ 10 de multa gravavam
      // R$ 20 e geravam 2 linhas de ajuste.
      var taxasDoLoteAplicadas = false

      // Correção v0.0.1790 (bug R$ 0,01 duplicado): as taxas (multa/juros/
      // outras/desconto) informadas no modal são um atributo do LOTE — devem
      // ser aplicadas UMA vez sobre o lote inteiro, nunca por item. Assim a
      // soma dos totais gravados bate exatamente com o Total exibido no modal.
      // Distribuição canônica (src/lib/liquidacao-lote.ts): as taxas caem
      // inteiras no PRIMEIRO item liquidado com sucesso; os demais itens não
      // recebem taxas. (Reabrir em lote não aplica taxas.)
      var feesAssigned = false
      var batchFees = {
        multa: batchFinalMulta,
        juros: batchFinalJuros,
        outras: batchFinalOutrasTaxas,
        desconto: batchFinalDesconto,
      }
      if (isBatchReopen) {
        batchFees = { multa: 0, juros: 0, outras: 0, desconto: 0 }
      }

      for (var tIdx = 0; tIdx < targetIds.length; tIdx++) {
        var tId = targetIds[tIdx]
        try {
          var tLanc = $app.findRecordById('lancamentos', tId)
          if (tLanc.get('ativo') === false || tLanc.getBool('ativo') === false) {
            batchFailedIds.push(tId)
            continue
          }
          var tOrigValor = Number(tLanc.get('valor') || 0)
          var tComputedTotal = 0
          var tMulta = 0
          var tJuros = 0
          var tOutrasTaxas = 0
          var tDesconto = 0

          if (batchModo === 'total') {
            // MODO TOTAL num LOTE (bug do Mútuo, 12/12/2026): o valor informado é
            // UM só para o lote inteiro, mas esta linha roda por item e gravava o
            // MESMO número em todos. Medido: um lote de 4 títulos de 5.553,91 /
            // 1.302,28 / 7.000 / 7.000 recebeu 143,81 em cada um — registrando
            // R$ 20.280,95 de pagamento que nunca existiu.
            //
            // REGRA: o valor do modo total é atributo do LOTE. A parte de cada
            // título é ele mesmo (o lote foi montado para pagá-los integralmente);
            // o que difere entre lote e soma dos títulos são os ajustes, que vêm
            // pelo modo `taxas`. Nunca replicar o total em cada item.
            var rawItemTotal = Number(body.valor_liquidacao)
            if (isNaN(rawItemTotal) || rawItemTotal <= 0) {
              tComputedTotal = tOrigValor
            } else if (targetIds.length > 1) {
              // LOTE com vários títulos: cada um é liquidado pelo próprio valor.
              // (O valor do modo total é atributo do LOTE, nunca de cada item.)
              tComputedTotal = tOrigValor
            } else {
              tComputedTotal = round2(rawItemTotal)
            }
            tMulta = 0
            tJuros = 0
            tOutrasTaxas = 0
            tDesconto = 0
          } else {
            // Taxas do LOTE (v0.0.1790): caem inteiras no primeiro item
            // liquidado com sucesso — a soma do lote bate com o Total do modal
            if (!feesAssigned) {
              tMulta = batchFees.multa
              tJuros = batchFees.juros
              tOutrasTaxas = batchFees.outras
              tDesconto = batchFees.desconto
            }
            tComputedTotal = round2(tOrigValor + tMulta + tJuros + tOutrasTaxas - tDesconto)
            if (tComputedTotal < 0) {
              batchFailedIds.push(tId)
              continue
            }
          }

          // Limpa ajustes derivados anteriores desse lançamento se existiam
          var tPrevLiqId = toStr(tLanc.getString('liquidacao_id'))
          if (tPrevLiqId) {
            try {
              var tPrevDerived = $app.findRecordsByFilter(
                'lancamentos',
                'liquidacao_id = {:lid} && tipo_origem = "ajuste_liquidacao"',
                '',
                100,
                0,
                { lid: tPrevLiqId },
              )
              for (var tpd = 0; tpd < tPrevDerived.length; tpd++) {
                $app.delete(tPrevDerived[tpd])
              }
            } catch (_) {}
          }

          // Atualiza lançamento
          tLanc.set('liquidado', true)
          tLanc.set('data_liquidacao', parsedBatchDate)
          tLanc.set('conta_liquidacao', batchContaLiqId)
          tLanc.set('valor_liquidacao', tComputedTotal)
          tLanc.set('multa', tMulta)
          tLanc.set('juros', tJuros)
          tLanc.set('outras_taxas', tOutrasTaxas)
          tLanc.set('desconto', tDesconto)
          tLanc.set('liquidacao_id', sharedBatchLiqId)
          tLanc.set('tipo_origem', 'lancamento')
          if (body.obs_liquidacao !== undefined) {
            var rawBatchObs = toStr(body.obs_liquidacao)
            tLanc.set(
              'obs_liquidacao',
              rawBatchObs.length > 200 ? rawBatchObs.substring(0, 200) : rawBatchObs,
            )
          }
          $app.save(tLanc)

          // Taxas atribuídas com sucesso: não replicar nos demais itens
          if (batchModo === 'taxas' && !feesAssigned) {
            feesAssigned = true
          }

          // Lançamentos derivados para este título do lote
          var tFilial = tLanc.getString('filial')
          var tFavorecido = tLanc.getString('favorecido')
          var tDocumento = tLanc.getString('documento')
          var tContaPgto = tLanc.getString('conta_pagamento')

          var createBatchDerived = function (descNome, contaId, tipo, natureza, valorAjuste) {
            if (!valorAjuste || valorAjuste <= 0) return null
            var rec = new Record(colBatchLancamentos)
            rec.set('data', parsedBatchDate)
            rec.set('vencimento', parsedBatchDate)
            rec.set('conta', contaId)
            rec.set('filial', tFilial)
            rec.set('valor', round2(valorAjuste))
            rec.set('tipo', tipo)
            rec.set('natureza', natureza)
            rec.set('descricao', 'Ajuste de liquidacao ' + descNome)
            if (tDocumento) rec.set('documento', tDocumento)
            if (tFavorecido) rec.set('favorecido', tFavorecido)
            if (tContaPgto) rec.set('conta_pagamento', tContaPgto)
            rec.set('conta_liquidacao', batchContaLiqId)
            rec.set('data_liquidacao', parsedBatchDate)
            rec.set('liquidado', true)
            rec.set('conciliado', false)
            rec.set('ativo', true)
            rec.set('liquidacao_id', sharedBatchLiqId)
            rec.set('tipo_origem', 'ajuste_liquidacao')
            $app.save(rec)
            return rec
          }

          if (batchModo === 'taxas') {
            if (tMulta > 0) {
              createBatchDerived('Multa', CONTA_ENCARGOS_ID, 'Debito', 'Debito', tMulta)
              batchDerivedCount++
            }
            if (tJuros > 0) {
              createBatchDerived('Juros', CONTA_ENCARGOS_ID, 'Debito', 'Debito', tJuros)
              batchDerivedCount++
            }
            if (tOutrasTaxas > 0) {
              createBatchDerived(
                'Outras taxas',
                CONTA_ENCARGOS_ID,
                'Debito',
                'Debito',
                tOutrasTaxas,
              )
              batchDerivedCount++
            }
            if (tDesconto > 0) {
              createBatchDerived('Desconto', CONTA_DESCONTO_ID, 'Credito', 'Credito', tDesconto)
              batchDerivedCount++
            }
          } else {
            // batchModo === 'total'
            var tDiff = round2(tComputedTotal - tOrigValor)
            if (tDiff > 0.0001) {
              createBatchDerived('Encargos', CONTA_ENCARGOS_ID, 'Debito', 'Debito', tDiff)
              batchDerivedCount++
            } else if (tDiff < -0.0001) {
              createBatchDerived(
                'Desconto',
                CONTA_DESCONTO_ID,
                'Credito',
                'Credito',
                Math.abs(tDiff),
              )
              batchDerivedCount++
            }
          }

          batchSuccessCount++
        } catch (itemErr) {
          console.error('Erro ao liquidar item em lote:', itemErr)
          batchFailedIds.push(tId)
        }
      }

      return e.json(200, {
        success: batchSuccessCount > 0,
        message:
          batchFailedIds.length === 0
            ? 'Lançamentos liquidados com sucesso.'
            : 'Liquidação em lote concluída com falhas parciais.',
        count: batchSuccessCount,
        failed_ids: batchFailedIds,
        liquidacao_id: sharedBatchLiqId,
        has_ajustes: batchDerivedCount > 0,
      })
    } catch (err) {
      console.error('Erro na liquidação do lançamento:', err)
      return e.json(500, {
        success: false,
        message: 'Não foi possível atualizar a liquidação.',
      })
    }
  },
  $apis.requireAuth(),
)
