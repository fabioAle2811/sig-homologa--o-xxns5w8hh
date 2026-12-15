/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0404: Reparo NF-e 40216 (Sêmola e Tomate Pelado).
 *
 * Contexto:
 *   - Lançamento ggwoptg68nxdx7x (Sêmola, conta glyrddnqxl05kos):
 *       validado: true, aguardando_aprovacao: false, tipo_mov: 'Gera XML', sku: 'yogfvpjgmo3pqxn'
 *   - Lançamento hzfjidxutfjkvaf (Tomate Pelado, conta 57kf6z1idhnbq33):
 *       validado: true, aguardando_aprovacao: false, tipo_mov: 'Gera XML', sku: 'tl6afw03m6sz1jc'
 *   - Favorecido gm3ofeax57x5xaa (Le 5), filial alx0niqww620p6p (Spazio Santo Disco),
 *     valores 319,00 e 1402,20.
 *   - Inserir movimentações de estoque caso não existam (origem: 'nfe', tipo: 'entrada',
 *     item_tipo: 'sku', quantidade = peso_total ÷ num_parcelas, com num_parcelas fallback 1).
 *   - Recalcular saldo_resultante cronológico e estoque_atual para os dois skus.
 *   - Regras CERBERO: nunca deletar; segunda execução é no-op estrito; validar espelhos N4.
 */
migrate(
  (app) => {
    var LOG = '[migracao_0404_reparo_nfe_40216]'

    var idLancSemola = 'ggwoptg68nxdx7x'
    var idLancTomate = 'hzfjidxutfjkvaf'
    var idSkuSemola = 'yogfvpjgmo3pqxn'
    var idSkuTomate = 'tl6afw03m6sz1jc'
    var idContaSemola = 'glyrddnqxl05kos'
    var idContaTomate = '57kf6z1idhnbq33'

    var configLancamentos = [
      {
        id: idLancSemola,
        conta: idContaSemola,
        sku: idSkuSemola,
        valor: 319.0,
        pesoPadrao: 20.0,
        itemNome: 'Sêmola',
      },
      {
        id: idLancTomate,
        conta: idContaTomate,
        sku: idSkuTomate,
        valor: 1402.2,
        pesoPadrao: 91.8,
        itemNome: 'Tomate Pelado',
      },
    ]

    // 1. Atualizar e reparar os lançamentos da NF-e 40216
    for (var i = 0; i < configLancamentos.length; i++) {
      var cfg = configLancamentos[i]
      try {
        var lanc = app.findRecordById('lancamentos', cfg.id)
        if (lanc) {
          var alterou = false
          if (lanc.get('validado') !== true) {
            lanc.set('validado', true)
            alterou = true
          }
          if (lanc.get('aguardando_aprovacao') !== false) {
            lanc.set('aguardando_aprovacao', false)
            alterou = true
          }
          if (lanc.get('tipo_mov') !== 'Gera XML') {
            lanc.set('tipo_mov', 'Gera XML')
            alterou = true
          }
          if (lanc.get('sku') !== cfg.sku) {
            lanc.set('sku', cfg.sku)
            alterou = true
          }
          if (lanc.get('conta') !== cfg.conta) {
            lanc.set('conta', cfg.conta)
            alterou = true
          }
          if (alterou) {
            app.save(lanc)
            console.log(
              LOG + ' Lancamento ' + cfg.id + ' (' + cfg.itemNome + ') reparado com sucesso',
            )
          }
        } else {
          console.warn(LOG + ' Lancamento nao encontrado: ' + cfg.id)
        }
      } catch (errLanc) {
        console.warn(LOG + ' Erro ao processar lancamento ' + cfg.id + ':', errLanc)
      }
    }

    // 2. Garantir existência de movimentações_estoque para cada lançamento
    var movsCollection = app.findCollectionByNameOrId('movimentacoes_estoque')

    for (var j = 0; j < configLancamentos.length; j++) {
      var cMov = configLancamentos[j]
      try {
        var lancRec = app.findRecordById('lancamentos', cMov.id)
        if (!lancRec) continue

        // Buscar movimentação associada pelo campo documento
        var movsExistentes =
          app.findRecordsByFilter(
            'movimentacoes_estoque',
            'documento = "' + cMov.id + '"',
            'created',
            10,
            0,
          ) || []

        // Se não achou por documento exato, tentar por observação contendo o ID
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

        var qtdCalculada = cMov.pesoPadrao
        var pesoTotal = Number(lancRec.get('peso_total')) || 0
        var numParcelas = Number(lancRec.get('num_parcelas')) || 0
        if (pesoTotal > 0) {
          qtdCalculada = numParcelas > 1 ? pesoTotal / numParcelas : pesoTotal
        }

        var dataMov =
          lancRec.getString('data') ||
          lancRec.getString('data_competencia') ||
          '2026-10-20 00:00:00.000Z'
        var filialMov = lancRec.getString('filial') || 'alx0niqww620p6p'

        if (movsExistentes.length === 0) {
          // Criar nova movimentação de entrada
          var Record = $app.models ? $app.models.Record : null
          var novaMov = new Record(movsCollection)
          novaMov.set('item_tipo', 'sku')
          novaMov.set('item_sku', cMov.sku)
          novaMov.set('item_produto', '')
          novaMov.set('tipo', 'entrada')
          novaMov.set('quantidade', qtdCalculada)
          novaMov.set('data', dataMov)
          novaMov.set('documento', cMov.id)
          novaMov.set('filial', filialMov)
          novaMov.set('origem', 'nfe')
          novaMov.set('unidade', 'KG')
          novaMov.set(
            'observacao',
            'Compra validada via lançamento id=' + cMov.id + ' (NF-e 40216)',
          )
          app.save(novaMov)
          console.log(
            LOG +
              ' Movimentacao de estoque criada para ' +
              cMov.itemNome +
              ' (lancamento ' +
              cMov.id +
              '), qtd=' +
              qtdCalculada,
          )
        } else {
          // Verificar se a movimentação existente aponta para o sku e campos corretos
          for (var m = 0; m < movsExistentes.length; m++) {
            var exMov = movsExistentes[m]
            var mAlterou = false
            if (exMov.get('item_sku') !== cMov.sku) {
              exMov.set('item_sku', cMov.sku)
              mAlterou = true
            }
            if (exMov.get('item_tipo') !== 'sku') {
              exMov.set('item_tipo', 'sku')
              mAlterou = true
            }
            if (exMov.get('documento') !== cMov.id) {
              exMov.set('documento', cMov.id)
              mAlterou = true
            }
            if (mAlterou) {
              app.save(exMov)
              console.log(
                LOG + ' Movimentacao existente ' + exMov.id + ' alinhada para ' + cMov.itemNome,
              )
            }
          }
        }
      } catch (errMov) {
        console.warn(LOG + ' Erro ao checar/criar movimentacao para ' + cMov.id + ':', errMov)
      }
    }

    // 3. Recalcular saldo_resultante cronológico e estoque_atual para os dois skus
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

      if (Math.abs(estAtualAnt - saldoFinal) > 0.0001) {
        skuRec.set('estoque_atual', saldoFinal)
        app.save(skuRec)
        console.log(
          LOG + ' ' + nomeSku + ' estoque_atual atualizado: ' + estAtualAnt + ' -> ' + saldoFinal,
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

    recalcularCadeiaSku(idSkuSemola, 'Sêmola')
    recalcularCadeiaSku(idSkuTomate, 'Tomate Pelado')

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
