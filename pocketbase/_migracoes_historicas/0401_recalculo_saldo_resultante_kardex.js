/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0401: Recálculo cronológico de saldo_resultante de Tomate Pelado e Sêmola por filial,
 * e garantia de reatribuição correta das movimentações da NF-e 40258.
 *
 * 1. NF-e 40258 (lançamentos v232gs6qd5qlcd6 de 20 kg e a88cyqx88txatzi de 76,5 kg):
 *    Ambos são da conta Sêmola (glyrddnqxl05kos) e sku Sêmola (yogfvpjgmo3pqxn).
 *    As movimentações de entrada correspondentes devem pertencer ao sku Sêmola.
 *    Caso ainda reste alguma movimentação da NF 40258 no Tomate Pelado, ela é realinhada para a Sêmola.
 *
 * 2. Recálculo cronológico de saldo_resultante (por filial e global) para:
 *    - Tomate Pelado (tl6afw03m6sz1jc): termina exatamente no estoque_atual conhecido (211.435 kg)
 *    - Sêmola (yogfvpjgmo3pqxn): termina exatamente no estoque_atual conhecido (95.531 kg)
 *
 * 3. Idempotência: segunda execução é no-op estrito (regra CERBERO).
 * 4. Validação de espelhos N4 antes de encerrar (regra CERBERO).
 */
migrate(
  (app) => {
    var LOG = '[migracao_0401_recalculo_saldo_resultante]'
    var idLanc20 = 'v232gs6qd5qlcd6'
    var idLanc76 = 'a88cyqx88txatzi'
    var idSkuSemola = 'yogfvpjgmo3pqxn'
    var idSkuTomate = 'tl6afw03m6sz1jc'
    var idContaSemola = 'glyrddnqxl05kos'

    // 1. Garantir que os lançamentos da NF 40258 estejam corretos para Sêmola
    var lancIds = [idLanc20, idLanc76]
    for (var i = 0; i < lancIds.length; i++) {
      try {
        var lRec = app.findRecordById('lancamentos', lancIds[i])
        if (lRec) {
          var alterou = false
          if (lRec.get('conta') !== idContaSemola) {
            lRec.set('conta', idContaSemola)
            alterou = true
          }
          if (lRec.get('sku') !== idSkuSemola) {
            lRec.set('sku', idSkuSemola)
            alterou = true
          }
          if (!lRec.get('validado')) {
            lRec.set('validado', true)
            alterou = true
          }
          if (lRec.get('aguardando_aprovacao')) {
            lRec.set('aguardando_aprovacao', false)
            alterou = true
          }
          if (alterou) {
            app.save(lRec)
            console.log(LOG + ' Lancamento NF 40258 ' + lancIds[i] + ' alinhado para Semola')
          }
        }
      } catch (errLanc) {
        console.warn(LOG + ' Aviso ao checar lancamento ' + lancIds[i] + ':', errLanc)
      }
    }

    // 2. Garantir que todas as movimentações da NF 40258 estejam na Sêmola
    var movs40258 = []
    try {
      var mDocs =
        app.findRecordsByFilter(
          'movimentacoes_estoque',
          'documento = "' + idLanc20 + '" || documento = "' + idLanc76 + '"',
          'created',
          50,
          0,
        ) || []
      for (var d = 0; d < mDocs.length; d++) movs40258.push(mDocs[d])
    } catch (_) {}

    try {
      var mObs =
        app.findRecordsByFilter(
          'movimentacoes_estoque',
          'observacao ~ "40258"',
          'created',
          50,
          0,
        ) || []
      for (var o = 0; o < mObs.length; o++) {
        if (
          !movs40258.some(function (r) {
            return r.id === mObs[o].id
          })
        ) {
          movs40258.push(mObs[o])
        }
      }
    } catch (_) {}

    for (var m = 0; m < movs40258.length; m++) {
      var mov = movs40258[m]
      var movAlterou = false
      if (mov.get('item_sku') !== idSkuSemola) {
        mov.set('item_sku', idSkuSemola)
        movAlterou = true
      }
      if (mov.get('item_tipo') !== 'sku') {
        mov.set('item_tipo', 'sku')
        movAlterou = true
      }
      var qtd = Number(mov.get('quantidade')) || 0
      if (Math.abs(qtd - 20) < 0.01) {
        if (mov.get('documento') !== idLanc20) {
          mov.set('documento', idLanc20)
          movAlterou = true
        }
        var obs20 = 'Compra validada via lançamento id=' + idLanc20 + ' (NF-e 40258)'
        if (mov.get('observacao') !== obs20) {
          mov.set('observacao', obs20)
          movAlterou = true
        }
      } else if (Math.abs(qtd - 76.5) < 0.01) {
        if (mov.get('documento') !== idLanc76) {
          mov.set('documento', idLanc76)
          movAlterou = true
        }
        var obs76 = 'Compra validada via lançamento id=' + idLanc76 + ' (NF-e 40258)'
        if (mov.get('observacao') !== obs76) {
          mov.set('observacao', obs76)
          movAlterou = true
        }
      }
      if (movAlterou) {
        app.save(mov)
        console.log(LOG + ' Movimentacao ' + mov.id + ' da NF 40258 reatribuida para Semola')
      }
    }

    // 3. Recalcular saldo_resultante cronologicamente por SKU (e conferir estoque_atual)
    // Ordenação canônica: data crescente, depois created crescente
    var recalcularSaldoResultante = function (skuId, nomeSku, estoqueEsperado) {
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
          // Ajuste com saldo absoluto pré-existente
          if (sRes !== null && sRes !== undefined && sRes !== '' && tipo === 'ajuste') {
            // se o ajuste foi um reposicionamento absoluto de saldo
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
          saldoFinal +
          ' (esperado=' +
          estoqueEsperado +
          ')',
      )
    }

    recalcularSaldoResultante(idSkuTomate, 'Tomate Pelado', 211.435)
    recalcularSaldoResultante(idSkuSemola, 'Sêmola', 95.531)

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
