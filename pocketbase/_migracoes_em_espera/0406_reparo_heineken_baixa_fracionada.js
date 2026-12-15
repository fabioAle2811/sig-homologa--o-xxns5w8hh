/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0406: Reparo da movimentação de estoque da Heineken 330ml (baixa fracionada 1.01 -> 1)
 *
 * Contexto:
 * - sku Heineken 330ml (id '5gd89v4ilrhhpzk'): item unitário, fator_correcao=0, controle de estoque ativo.
 * - movimentacoes_estoque 'o7ryqqgyrym6ebs': gerada com quantidade 1.01 (fração indevida).
 * - A quantidade correta da unidade vendida é exatamente 1.
 * - Ajusta quantidade para 1, recalculando toda a cadeia de saldo_resultante do SKU em ordem cronológica
 *   (data, created) e atualizando o estoque_atual do SKU (de 31.99 para 32.00).
 * - Registra snapshot preventivo em `snapshot_recalculo_estoque` caso a coleção exista.
 * - Regra CERBERO: Idempotente (segunda execução é no-op).
 * - Regra CERBERO: Valida espelhos de plano_contas_itens (origem_tipo produto|insumo|manual) antes de encerrar.
 */
migrate(
  (app) => {
    var LOG = '[mig 0406_reparo_heineken_baixa_fracionada]'
    console.log(LOG + ' Iniciando reparo...')

    var skuId = '5gd89v4ilrhhpzk'
    var movId = 'o7ryqqgyrym6ebs'

    // 1. Snapshot preventivo (se a coleção snapshot_recalculo_estoque existir)
    var snapCol = null
    try {
      snapCol = app.findCollectionByNameOrId('snapshot_recalculo_estoque')
    } catch (_) {
      snapCol = null
    }

    var movRec = null
    try {
      movRec = app.findRecordById('movimentacoes_estoque', movId)
    } catch (errMov) {
      console.warn(LOG + ' Movimentacao ' + movId + ' nao encontrada:', errMov)
      movRec = null
    }

    if (movRec) {
      var qtdAtual = Number(movRec.get('quantidade')) || 0
      if (Math.abs(qtdAtual - 1) > 0.0001) {
        if (snapCol) {
          try {
            var snapRec = new Record(snapCol)
            snapRec.set('tipo_registro', 'movimentacao')
            snapRec.set('item_tipo', 'sku')
            snapRec.set('item_id', skuId)
            snapRec.set('item_codigo', '3004015')
            snapRec.set('item_nome', 'Heineken 330ml')
            snapRec.set('estoque_atual_anterior', qtdAtual)
            snapRec.set('movimento_id', movId)
            snapRec.set(
              'motivo',
              'Migracao 0406: ajuste de quantidade fracionaria 1.01 para 1 na baixa da Heineken',
            )
            snapRec.set('dados_completos', {
              id: movRec.id,
              item_tipo: movRec.getString('item_tipo'),
              item_sku: movRec.getString('item_sku'),
              tipo: movRec.getString('tipo'),
              quantidade_anterior: qtdAtual,
              quantidade_nova: 1,
              saldo_resultante: movRec.get('saldo_resultante'),
              observacao: movRec.getString('observacao'),
              documento: movRec.getString('documento'),
            })
            app.save(snapRec)
          } catch (errSnap) {
            console.warn(LOG + ' Falha ao gravar snapshot preventivo:', errSnap)
          }
        }

        console.log(
          LOG + ' Ajustando movimentacao ' + movId + ': quantidade de ' + qtdAtual + ' para 1',
        )
        movRec.set('quantidade', 1)
        if (!movRec.getString('item_tipo')) {
          movRec.set('item_tipo', 'sku')
        }
        app.save(movRec)
      } else {
        console.log(LOG + ' Movimentacao ' + movId + ' ja possui quantidade 1 (no-op)')
      }
    }

    // 2. Recalcular cadeia cronológica de saldo_resultante e estoque_atual para o SKU
    var recalcularCadeiaSku = function (targetSkuId, nomeSku) {
      var skuRec = null
      try {
        skuRec = app.findRecordById('skus', targetSkuId)
      } catch (_) {
        return
      }
      if (!skuRec) return

      var allMovs =
        app.findRecordsByFilter(
          'movimentacoes_estoque',
          'item_sku = "' + targetSkuId + '"',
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
          // Garante item_tipo preenchido (memoria do projeto: item_tipo é select required)
          if (!cur.getString('item_tipo')) {
            cur.set('item_tipo', 'sku')
          }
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
      } else {
        console.log(LOG + ' ' + nomeSku + ' estoque_atual ja esta alinhado em ' + saldoFinal)
      }

      console.log(
        LOG +
          ' ' +
          nomeSku +
          ': ' +
          list.length +
          ' movimentacoes processadas (' +
          alterados +
          ' saldos ajustados), saldo final=' +
          saldoFinal,
      )
    }

    recalcularCadeiaSku(skuId, 'Heineken 330ml (codigo 3004015)')

    // 3. Regra CERBERO: validação de espelhos N4 antes de encerrar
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

    console.log(LOG + ' Concluído com sucesso!')
  },
  (app) => {},
)
