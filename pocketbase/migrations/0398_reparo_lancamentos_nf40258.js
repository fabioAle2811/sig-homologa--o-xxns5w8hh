/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0398: Reparo de lançamentos e relink de movimentações da NF-e 40258.
 *
 * Contexto:
 * Ao editar o lançamento para corrigir o item Tomate Pelado vs Sêmola, os dois lançamentos
 * originais da NF-e 40258 foram substituídos por duas linhas pendentes de aprovação:
 * - v232gs6qd5qlcd6 (20 kg, R$ 319, Sêmola)
 * - a88cyqx88txatzi (76,5 kg, R$ 1168,50, Tomate Pelado)
 *
 * Conforme verificado e diagnosticado:
 * - A NF 40258 possui dois itens de Sêmola (20 kg e 76,5 kg), totalizando 96,5 kg de Sêmola.
 * - O Tomate Pelado NÃO faz parte dessa NF (a migração 0397 já havia retirado dele e movido para Sêmola).
 * - Portanto, o lançamento a88cyqx88txatzi (76,5 kg) deve apontar para a conta da Sêmola (glyrddnqxl05kos)
 *   e sku da Sêmola (yogfvpjgmo3pqxn), e NÃO Tomate Pelado.
 * - Ambos os lançamentos devem ser promovidos a validado=true, aguardando_aprovacao=false.
 * - Ambas as movimentações de entrada (20 kg e 76,5 kg) pertencem à Sêmola (yogfvpjgmo3pqxn).
 * - Saldos resultantes e estoque_atual da Sêmola (95,531 kg) e do Tomate Pelado (211,435 kg) recalculados.
 * - Valida espelhos conforme regras CERBERO.
 */
migrate(
  (app) => {
    var LOG = '[reparo_lancamentos_nf40258]'
    var idLanc20 = 'v232gs6qd5qlcd6'
    var idLanc76 = 'a88cyqx88txatzi'
    var idSkuSemola = 'yogfvpjgmo3pqxn'
    var idSkuTomate = 'tl6afw03m6sz1jc'
    var idContaSemola = 'glyrddnqxl05kos'

    // 1. Promover lançamentos v232gs6qd5qlcd6 e a88cyqx88txatzi para validado=true, aguardando_aprovacao=false
    // E garantir que a conta e o sku de ambos sejam Sêmola
    var lanc20 = null
    var lanc76 = null

    try {
      lanc20 = app.findRecordById('lancamentos', idLanc20)
    } catch (_) {
      lanc20 = null
    }

    try {
      lanc76 = app.findRecordById('lancamentos', idLanc76)
    } catch (_) {
      lanc76 = null
    }

    if (lanc20) {
      lanc20.set('validado', true)
      lanc20.set('aguardando_aprovacao', false)
      lanc20.set('ativo', true)
      lanc20.set('editado', true)
      lanc20.set('conta', idContaSemola)
      lanc20.set('sku', idSkuSemola)
      app.save(lanc20)
    }

    if (lanc76) {
      lanc76.set('validado', true)
      lanc76.set('aguardando_aprovacao', false)
      lanc76.set('ativo', true)
      lanc76.set('editado', true)
      lanc76.set('conta', idContaSemola)
      lanc76.set('sku', idSkuSemola)
      app.save(lanc76)
    }

    // 2. Localizar movimentações geradas/vinculadas aos lançamentos e garantir que apontem para Sêmola
    var movsVinculadas = []
    try {
      var m1 = app.findRecordsByFilter(
        'movimentacoes_estoque',
        'documento = "' + idLanc20 + '" || documento = "' + idLanc76 + '"',
        'created',
        50,
        0,
      )
      if (m1) {
        for (var i = 0; i < m1.length; i++) movsVinculadas.push(m1[i])
      }
    } catch (_) {}

    // Também por observação contendo 40258
    try {
      var m2 = app.findRecordsByFilter(
        'movimentacoes_estoque',
        'observacao ~ "40258"',
        'created',
        50,
        0,
      )
      if (m2) {
        for (var j = 0; j < m2.length; j++) {
          if (
            !movsVinculadas.some(function (r) {
              return r.id === m2[j].id
            })
          ) {
            movsVinculadas.push(m2[j])
          }
        }
      }
    } catch (_) {}

    for (var mIdx = 0; mIdx < movsVinculadas.length; mIdx++) {
      var mov = movsVinculadas[mIdx]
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

    // 3. Recalcular saldo_resultante e estoque_atual cronologicamente para Sêmola e Tomate Pelado
    var recalcularSaldoSkuCronologico = function (skuId, nomeSku) {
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

      var movs = []
      for (var am = 0; am < allMovs.length; am++) {
        var mCheck = allMovs[am]
        var mAtivo = true
        try {
          var valAtivo = mCheck.get ? mCheck.get('ativo') : mCheck.ativo
          if (valAtivo !== undefined && valAtivo !== null && valAtivo !== '') {
            mAtivo = Boolean(valAtivo)
          }
        } catch (_) {}
        if (mAtivo) {
          movs.push(mCheck)
        }
      }

      movs.sort(function (a, b) {
        var da = String((a.getString ? a.getString('data') : a.data) || '')
        var db = String((b.getString ? b.getString('data') : b.data) || '')
        if (da < db) return -1
        if (da > db) return 1
        var ca = String((a.getString ? a.getString('created') : a.created) || '')
        var cb = String((b.getString ? b.getString('created') : b.created) || '')
        if (ca < cb) return -1
        if (ca > cb) return 1
        return 0
      })

      var saldoAcumulado = 0
      for (var s = 0; s < movs.length; s++) {
        var mv = movs[s]
        var tipo = String(
          (mv.getString ? mv.getString('tipo') : mv.get ? mv.get('tipo') : mv.tipo) || '',
        )
          .trim()
          .toLowerCase()
        var q = Number(mv.get ? mv.get('quantidade') : mv.quantidade) || 0

        if (tipo === 'entrada') {
          saldoAcumulado += q
        } else if (tipo === 'baixa' || tipo === 'saida' || tipo === 'perda') {
          saldoAcumulado -= q
        } else if (tipo === 'estorno' || tipo === 'ajuste') {
          saldoAcumulado += q
        } else if (tipo === 'inventario') {
          saldoAcumulado = q
        }

        var saldoAnteriorMov =
          Number(mv.get ? mv.get('saldo_resultante') : mv.saldo_resultante) || 0
        var saldoArredondado = Math.round(saldoAcumulado * 1000) / 1000
        if (Math.abs(saldoAnteriorMov - saldoArredondado) > 0.0001) {
          mv.set('saldo_resultante', saldoArredondado)
          app.save(mv)
        }
      }

      var saldoFinalArredondado = Math.round(saldoAcumulado * 1000) / 1000
      var estoqueAtualAnterior =
        Number(skuRec.get ? skuRec.get('estoque_atual') : skuRec.estoque_atual) || 0

      if (Math.abs(estoqueAtualAnterior - saldoFinalArredondado) > 0.0001) {
        skuRec.set('estoque_atual', saldoFinalArredondado)
        app.save(skuRec)
        console.log(
          LOG +
            ' ' +
            nomeSku +
            ' estoque_atual atualizado de ' +
            estoqueAtualAnterior +
            ' para ' +
            saldoFinalArredondado,
        )
      }
    }

    recalcularSaldoSkuCronologico(idSkuSemola, 'Sêmola')
    recalcularSaldoSkuCronologico(idSkuTomate, 'Tomate Pelado')

    // 4. Regra CERBERO: Toda migração em lote verifica os espelhos antes de encerrar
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
  (app) => {
    // Reversão
  },
)
