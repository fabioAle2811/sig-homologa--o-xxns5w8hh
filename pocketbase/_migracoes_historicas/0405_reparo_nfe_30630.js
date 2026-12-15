/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0405: Reparo NF-e 30630 (PINHEIRO COM DE PAPEIS E EMBALAGENS).
 *
 * Contexto:
 *   - Lançamento original TRANSITÓRIA (ncdpihkjz9ahimv, R$ 1.060,40, 'Pendente conferência'):
 *       Inativar: ativo = false (NUNCA deletar).
 *   - 7 linhas da NF-e 30630 recriadas como rascunho na edição do XML (chave 35261059699256000343550010000306301334021599):
 *       1rhf6i2ib3lcpgk (Pote Mix 180ml Sobremesa, conta z49gf9pyl3sasr5 -> sku tf44uaqfsaj4qx9, valor 268.90, peso 280)
 *       649p0weh6wnp3du (Embalagem 1150ml, conta lsw8jwrwl2wmx3c -> sku frcyegodjsog69k, valor 117.15, peso 100)
 *       0xi6wuqg4t4ptm6 (Embalagem 1500ml, conta 3h17c13bz6fcgjd -> sku z47prrgv5kyt89q, valor 310.50, peso 200)
 *       141nlc3f9jp4vwh (Embalagem 1000ml, conta aa5yg22huv8054m -> sku ttvnfb616hwgkb9, valor 145.55, peso 100)
 *       xx422rjrjw5w9ie (Sabonete Antisséptico, conta 0hnwnr0f5rutyio -> sku y2urg0nswc7q3ww, valor 55.70, peso 5)
 *       7ywieknunma7f72 (Saco Descarte 100l, conta zot6hu038r98rae -> sku fxwxfghe5xb2srh, valor 70.40, peso 22)
 *       g7lq3tkryfqxluo (Embalagem 750ml, conta 8u5na06jgtlp6lq -> sku vt5xmc473c9lc2b, valor 92.20, peso 100)
 *   - Revalidá-las: validado = true, aguardando_aprovacao = false, ativo = true, tipo_mov = 'Gera XML',
 *     e gravar sku resolvido pelo espelho da conta (origem_id da conta plano_contas_itens).
 *   - Criar movimentações_estoque (origem: 'nfe', tipo: 'entrada', item_tipo: 'sku', quantidade = peso_total ÷ num_parcelas,
 *     qtd sempre 1).
 *   - Recalcular saldo_resultante histórico cronológico de cada sku e atualizar estoque_atual e custo do sku.
 *   - Idempotente: segunda execução é no-op. Validar espelhos N4 antes de encerrar (regra CERBERO).
 */
migrate(
  (app) => {
    var LOG = '[migracao_0405_reparo_nfe_30630]'

    var idTransitoria = 'ncdpihkjz9ahimv'
    var chaveNfe30630 = '35261059699256000343550010000306301334021599'

    // a & b) Inativar lançamento original TRANSITÓRIA
    try {
      var lancTrans = app.findRecordById('lancamentos', idTransitoria)
      if (lancTrans) {
        if (lancTrans.get('ativo') !== false) {
          lancTrans.set('ativo', false)
          app.save(lancTrans)
          console.log(
            LOG +
              ' Lancamento transitoria ' +
              idTransitoria +
              ' inativado com sucesso (ativo=false)',
          )
        } else {
          console.log(LOG + ' Lancamento transitoria ' + idTransitoria + ' ja estava inativo')
        }
      }
    } catch (errTrans) {
      console.warn(
        LOG + ' Erro ao inativar lancamento transitoria ' + idTransitoria + ':',
        errTrans,
      )
    }

    // Configuração das 7 linhas conhecidas
    var configLinhas = [
      {
        id: '1rhf6i2ib3lcpgk',
        conta: 'z49gf9pyl3sasr5',
        skuFallback: 'tf44uaqfsaj4qx9',
        pesoPadrao: 280,
        valor: 268.9,
        itemNome: 'Pote Mix 180ml Sobremesa',
      },
      {
        id: '649p0weh6wnp3du',
        conta: 'lsw8jwrwl2wmx3c',
        skuFallback: 'frcyegodjsog69k',
        pesoPadrao: 100,
        valor: 117.15,
        itemNome: 'Embalagem 1150ml',
      },
      {
        id: '0xi6wuqg4t4ptm6',
        conta: '3h17c13bz6fcgjd',
        skuFallback: 'z47prrgv5kyt89q',
        pesoPadrao: 200,
        valor: 310.5,
        itemNome: 'Embalagem 1500ml',
      },
      {
        id: '141nlc3f9jp4vwh',
        conta: 'aa5yg22huv8054m',
        skuFallback: 'ttvnfb616hwgkb9',
        pesoPadrao: 100,
        valor: 145.55,
        itemNome: 'Embalagem 1000ml',
      },
      {
        id: 'xx422rjrjw5w9ie',
        conta: '0hnwnr0f5rutyio',
        skuFallback: 'y2urg0nswc7q3ww',
        pesoPadrao: 5,
        valor: 55.7,
        itemNome: 'Sabonete Antisséptico',
      },
      {
        id: '7ywieknunma7f72',
        conta: 'zot6hu038r98rae',
        skuFallback: 'fxwxfghe5xb2srh',
        pesoPadrao: 22,
        valor: 70.4,
        itemNome: 'Saco Descarte 100l',
      },
      {
        id: 'g7lq3tkryfqxluo',
        conta: '8u5na06jgtlp6lq',
        skuFallback: 'vt5xmc473c9lc2b',
        pesoPadrao: 100,
        valor: 92.2,
        itemNome: 'Embalagem 750ml',
      },
    ]

    var skusAfetados = {}

    // 1. Revalidar as 7 linhas e associar sku a partir do espelho da conta
    for (var i = 0; i < configLinhas.length; i++) {
      var itemCfg = configLinhas[i]
      try {
        var lanc = app.findRecordById('lancamentos', itemCfg.id)
        if (!lanc) {
          console.warn(LOG + ' Lancamento ' + itemCfg.id + ' nao encontrado')
          continue
        }

        var contaId = lanc.getString('conta') || itemCfg.conta
        var resolvedSku = ''

        // Resolução pelo espelho da conta (origem_id quando origem_tipo == 'insumo' ou 'produto')
        if (contaId) {
          try {
            var contaRec = app.findRecordById('plano_contas_itens', contaId)
            if (contaRec) {
              var oTipo = contaRec.getString('origem_tipo')
              var oId = contaRec.getString('origem_id')
              if ((oTipo === 'insumo' || oTipo === 'produto') && oId) {
                resolvedSku = oId
              }
            }
          } catch (eConta) {
            console.warn(LOG + ' Erro ao ler conta espelho ' + contaId + ':', eConta)
          }
        }

        if (!resolvedSku) {
          resolvedSku = itemCfg.skuFallback
        }

        skusAfetados[resolvedSku] = itemCfg.itemNome

        var alterou = false
        if (lanc.get('validado') !== true) {
          lanc.set('validado', true)
          alterou = true
        }
        if (lanc.get('aguardando_aprovacao') !== false) {
          lanc.set('aguardando_aprovacao', false)
          alterou = true
        }
        if (lanc.get('ativo') !== true) {
          lanc.set('ativo', true)
          alterou = true
        }
        if (lanc.get('tipo_mov') !== 'Gera XML') {
          lanc.set('tipo_mov', 'Gera XML')
          alterou = true
        }
        if (lanc.getString('sku') !== resolvedSku) {
          lanc.set('sku', resolvedSku)
          alterou = true
        }

        if (alterou) {
          app.save(lanc)
          console.log(
            LOG +
              ' Lancamento ' +
              itemCfg.id +
              ' (' +
              itemCfg.itemNome +
              ') revalidado com sku=' +
              resolvedSku,
          )
        } else {
          console.log(LOG + ' Lancamento ' + itemCfg.id + ' ja estava revalidado')
        }
      } catch (errLanc) {
        console.warn(LOG + ' Erro ao revalidar lancamento ' + itemCfg.id + ':', errLanc)
      }
    }

    // 2. Criar ou alinhar movimentações de estoque
    var movsCollection = app.findCollectionByNameOrId('movimentacoes_estoque')

    for (var j = 0; j < configLinhas.length; j++) {
      var cMov = configLinhas[j]
      try {
        var lancRec = app.findRecordById('lancamentos', cMov.id)
        if (!lancRec) continue

        var skuDaLinha = lancRec.getString('sku') || cMov.skuFallback
        var pesoTotal = Number(lancRec.get('peso_total')) || cMov.pesoPadrao
        var numParcelas = Number(lancRec.get('num_parcelas')) || 0
        var qtdCalculada = numParcelas > 1 ? pesoTotal / numParcelas : pesoTotal
        if (qtdCalculada <= 0) qtdCalculada = cMov.pesoPadrao

        var dataMov =
          lancRec.getString('data') ||
          lancRec.getString('data_competencia') ||
          '2026-10-13 00:00:00.000Z'
        var filialMov = lancRec.getString('filial') || 'alx0niqww620p6p'

        var movsExistentes =
          app.findRecordsByFilter(
            'movimentacoes_estoque',
            'documento = "' + cMov.id + '"',
            'created',
            10,
            0,
          ) || []

        if (movsExistentes.length === 0) {
          movsExistentes =
            app.findRecordsByFilter(
              'movimentacoes_estoque',
              'observacao ~ "' + cMov.id + '"',
              'created',
              10,
              0,
            ) || []
        }

        if (movsExistentes.length === 0) {
          var Record = $app.models ? $app.models.Record : null
          var novaMov = new Record(movsCollection)
          novaMov.set('item_tipo', 'sku')
          novaMov.set('item_sku', skuDaLinha)
          novaMov.set('item_produto', '')
          novaMov.set('tipo', 'entrada')
          novaMov.set('quantidade', qtdCalculada)
          novaMov.set('data', dataMov)
          novaMov.set('documento', cMov.id)
          novaMov.set('filial', filialMov)
          novaMov.set('origem', 'nfe')
          novaMov.set('unidade', lancRec.getString('unidade_medida') || 'Unid')
          novaMov.set(
            'observacao',
            'Compra validada via lançamento id=' +
              cMov.id +
              ' (NF-e 30630 - ' +
              cMov.itemNome +
              ')',
          )
          app.save(novaMov)
          console.log(
            LOG +
              ' Movimentacao criada para ' +
              cMov.itemNome +
              ' (lancamento ' +
              cMov.id +
              '), qtd=' +
              qtdCalculada,
          )
        } else {
          for (var m = 0; m < movsExistentes.length; m++) {
            var exMov = movsExistentes[m]
            var mAlterou = false
            if (exMov.getString('item_sku') !== skuDaLinha) {
              exMov.set('item_sku', skuDaLinha)
              mAlterou = true
            }
            if (exMov.getString('item_tipo') !== 'sku') {
              exMov.set('item_tipo', 'sku')
              mAlterou = true
            }
            if (exMov.getString('documento') !== cMov.id) {
              exMov.set('documento', cMov.id)
              mAlterou = true
            }
            if (mAlterou) {
              app.save(exMov)
              console.log(LOG + ' Movimentacao ' + exMov.id + ' alinhada com sku ' + skuDaLinha)
            }
          }
        }
      } catch (errMov) {
        console.warn(LOG + ' Erro ao criar/alinhar movimentacao para ' + cMov.id + ':', errMov)
      }
    }

    // 3. Recalcular saldo_resultante cronológico e estoque_atual para todos os skus afetados
    var recalcularCadeiaSku = function (skuId, nomeSku) {
      var skuRec = null
      try {
        skuRec = app.findRecordById('skus', skuId)
      } catch (_) {
        return
      }
      if (!skuRec) return

      var allMovs =
        app.findRecordsByFilter(
          'movimentacoes_estoque',
          'item_sku = "' + skuId + '"',
          'data,created',
          10000,
          0,
        ) || []

      var list = []
      for (var a = 0; a < allMovs.length; a++) {
        var item = allMovs[a]
        var ativo = true
        try {
          var vAtivo = item.get ? item.get('ativo') : item.ativo
          if (vAtivo !== undefined && vAtivo !== null && vAtivo !== '') {
            ativo = Boolean(vAtivo)
          }
        } catch (_) {}
        if (ativo) list.push(item)
      }

      list.sort(function (x, y) {
        var dx = String((x.getString ? x.getString('data') : x.data) || '')
        var dy = String((y.getString ? y.getString('data') : y.data) || '')
        if (dx < dy) return -1
        if (dx > dy) return 1
        var cx = String((x.getString ? x.getString('created') : x.created) || '')
        var cy = String((y.getString ? y.getString('created') : y.created) || '')
        if (cx < cy) return -1
        if (cx > cy) return 1
        return 0
      })

      var acumulado = 0
      var alterados = 0

      for (var s = 0; s < list.length; s++) {
        var cur = list[s]
        var tipo = String(
          (cur.getString ? cur.getString('tipo') : cur.get ? cur.get('tipo') : cur.tipo) || '',
        )
          .trim()
          .toLowerCase()
        var q = Number(cur.get ? cur.get('quantidade') : cur.quantidade) || 0
        var sRes = cur.get ? cur.get('saldo_resultante') : cur.saldo_resultante

        if (tipo === 'entrada' || tipo === 'estorno') {
          acumulado += q
        } else if (tipo === 'baixa' || tipo === 'saida' || tipo === 'perda') {
          acumulado -= q
        } else if (tipo === 'ajuste' || tipo === 'inventario') {
          if (sRes !== null && sRes !== undefined && sRes !== '' && tipo === 'ajuste') {
            acumulado = Number(sRes) || 0
          } else {
            acumulado += q
          }
        }

        var saldoAnt = Number(sRes) || 0
        var saldoArr = Math.round(acumulado * 1000) / 1000
        if (Math.abs(saldoAnt - saldoArr) > 0.0001) {
          cur.set('saldo_resultante', saldoArr)
          app.save(cur)
          alterados++
        }
      }

      var saldoFinal = Math.round(acumulado * 1000) / 1000
      var estAtualAnt = Number(skuRec.get ? skuRec.get('estoque_atual') : skuRec.estoque_atual) || 0

      var skuAlterou = false
      if (Math.abs(estAtualAnt - saldoFinal) > 0.0001) {
        skuRec.set('estoque_atual', saldoFinal)
        skuAlterou = true
      }

      // Atualizar custo se estiver zerado e tivermos custo na NF
      var custoAtual = Number(skuRec.get ? skuRec.get('custo') : skuRec.custo) || 0
      if (custoAtual <= 0) {
        // Encontrar valor e peso da linha correspondente
        for (var cIdx = 0; cIdx < configLinhas.length; cIdx++) {
          if (configLinhas[cIdx].skuFallback === skuId && configLinhas[cIdx].pesoPadrao > 0) {
            var custoUnit =
              Math.round((configLinhas[cIdx].valor / configLinhas[cIdx].pesoPadrao) * 100) / 100
            if (custoUnit > 0) {
              skuRec.set('custo', custoUnit)
              skuAlterou = true
              console.log(LOG + ' ' + nomeSku + ' custo atualizado de 0 para ' + custoUnit)
            }
            break
          }
        }
      }

      if (skuAlterou) {
        app.save(skuRec)
        console.log(
          LOG +
            ' ' +
            nomeSku +
            ' atualizado (estoque_atual: ' +
            estAtualAnt +
            ' -> ' +
            saldoFinal +
            ')',
        )
      }

      console.log(
        LOG +
          ' ' +
          nomeSku +
          ': ' +
          list.length +
          ' movimentacoes processadas (' +
          alterados +
          ' alteradas), saldo final=' +
          saldoFinal,
      )
    }

    var chavesSkus = Object.keys(skusAfetados)
    for (var kSku = 0; kSku < chavesSkus.length; kSku++) {
      var sId = chavesSkus[kSku]
      recalcularCadeiaSku(sId, skusAfetados[sId] || sId)
    }

    // 4. Regra CERBERO: validação de espelhos N4 antes de encerrar
    var espelhos = app.findRecordsByFilter(
      'plano_contas_itens',
      'origem_tipo != "" && origem_tipo != null',
      '',
      500,
      0,
    )
    for (var k = 0; k < espelhos.length; k++) {
      var esp = espelhos[k]
      var oTipo = String(esp.get('origem_tipo') || '').trim()
      if (oTipo !== 'produto' && oTipo !== 'insumo' && oTipo !== 'manual') {
        throw new Error(
          '[CERBERO] Espelho N4 inválido id=' +
            esp.id +
            ' origem_tipo=' +
            oTipo +
            ' (deve ser produto|insumo|manual)',
        )
      }
    }
  },
  (app) => {},
)
