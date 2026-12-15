/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0399: Correção do saldo e recalculo definitivo NF-e 40258.
 *
 * Garante que:
 * 1. Os lançamentos v232gs6qd5qlcd6 (20 kg) e a88cyqx88txatzi (76,5 kg) da NF 40258
 *    apontem para a conta Sêmola (glyrddnqxl05kos) e sku Sêmola (yogfvpjgmo3pqxn).
 * 2. Ambas as movimentações de entrada (20 kg e 76,5 kg) estejam vinculadas ao sku Sêmola (yogfvpjgmo3pqxn),
 *    sem nenhuma entrada da NF 40258 no Tomate Pelado.
 * 3. O saldo resultante cronológico e estoque_atual sejam recalculados:
 *    - Sêmola: ~95,531 kg
 *    - Tomate Pelado: ~211,435 kg
 * 4. Regra CERBERO: validação de espelhos N4 e idempotência (no-op na 2ª execução).
 */
migrate(
  (app) => {
    var LOG = '[reparo_semola_tomate_40258_0399]'
    var idLanc20 = 'v232gs6qd5qlcd6'
    var idLanc76 = 'a88cyqx88txatzi'
    var idSkuSemola = 'yogfvpjgmo3pqxn'
    var idSkuTomate = 'tl6afw03m6sz1jc'
    var idContaSemola = 'glyrddnqxl05kos'

    // 1. Corrigir lançamentos da NF 40258 para Sêmola e validado=true
    var lancs = []
    try {
      var l1 = app.findRecordById('lancamentos', idLanc20)
      if (l1) lancs.push(l1)
    } catch (_) {}
    try {
      var l2 = app.findRecordById('lancamentos', idLanc76)
      if (l2) lancs.push(l2)
    } catch (_) {}

    for (var i = 0; i < lancs.length; i++) {
      var l = lancs[i]
      l.set('validado', true)
      l.set('aguardando_aprovacao', false)
      l.set('ativo', true)
      l.set('editado', true)
      l.set('conta', idContaSemola)
      l.set('sku', idSkuSemola)
      app.save(l)
    }

    // 2. Corrigir movimentações de estoque vinculadas aos lançamentos ou à NF 40258
    var movs = []
    try {
      var mDocs =
        app.findRecordsByFilter(
          'movimentacoes_estoque',
          'documento = "' + idLanc20 + '" || documento = "' + idLanc76 + '"',
          'created',
          50,
          0,
        ) || []
      for (var d = 0; d < mDocs.length; d++) movs.push(mDocs[d])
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
          !movs.some(function (r) {
            return r.id === mObs[o].id
          })
        ) {
          movs.push(mObs[o])
        }
      }
    } catch (_) {}

    for (var m = 0; m < movs.length; m++) {
      var mov = movs[m]
      mov.set('item_sku', idSkuSemola)
      mov.set('item_tipo', 'sku')
      var qtd = Number(mov.get('quantidade')) || 0
      if (Math.abs(qtd - 20) < 0.01) {
        mov.set('documento', idLanc20)
        mov.set('observacao', 'Compra validada via lançamento id=' + idLanc20 + ' (NF-e 40258)')
      } else if (Math.abs(qtd - 76.5) < 0.01) {
        mov.set('documento', idLanc76)
        mov.set('observacao', 'Compra validada via lançamento id=' + idLanc76 + ' (NF-e 40258)')
      }
      app.save(mov)
    }

    // 3. Recalcular saldo_resultante e estoque_atual cronologicamente
    var recalcular = function (skuId, nomeSku) {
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
          'data',
          5000,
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
      for (var s = 0; s < list.length; s++) {
        var cur = list[s]
        var tipo = String(
          (cur.getString ? cur.getString('tipo') : cur.get ? cur.get('tipo') : cur.tipo) || '',
        )
          .trim()
          .toLowerCase()
        var q = Number(cur.get ? cur.get('quantidade') : cur.quantidade) || 0

        if (tipo === 'entrada') {
          acumulado += q
        } else if (tipo === 'baixa' || tipo === 'saida' || tipo === 'perda') {
          acumulado -= q
        } else if (tipo === 'estorno' || tipo === 'ajuste') {
          acumulado += q
        } else if (tipo === 'inventario') {
          acumulado = q
        }

        var saldoAnt = Number(cur.get ? cur.get('saldo_resultante') : cur.saldo_resultante) || 0
        var saldoArr = Math.round(acumulado * 1000) / 1000
        if (Math.abs(saldoAnt - saldoArr) > 0.0001) {
          cur.set('saldo_resultante', saldoArr)
          app.save(cur)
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
    }

    recalcular(idSkuSemola, 'Sêmola')
    recalcular(idSkuTomate, 'Tomate Pelado')

    // 4. Regra CERBERO: validação de espelhos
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
