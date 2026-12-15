/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0400: Recálculo do custo médio e alinhamento do sku 6c5z72w38x4w4wb (Guardanapo Sachê).
 *
 * Diagnóstico:
 * - O SKU 6c5z72w38x4w4wb ("Guardanapo Sachê") estava com custo zerado (0) e custo_fallback=false.
 * - A compra validada da NF-e 54607 (lançamentos iwwqw6j5tdcxnaa e zwg17tn9345bgfs) totalizou R$ 1.599,00
 *   para 20.000 unidades (peso_total 20.000 / 2 parcelas de 10.000 unidades cada, valor total 1.599,00).
 * - Os lançamentos estavam com campo `sku` vazio, vinculados apenas via conta espelho lp5jzylrqlval8l
 *   (plano_contas_itens, origem_tipo='insumo', origem_id='6c5z72w38x4w4wb').
 * - As movimentações de entrada de estoque somam 20.000 Unid com valor total R$ 1.599,00, gerando
 *   custo médio de R$ 0,07995/Unid (arredondado para R$ 0,08 no sistema de 2 casas, ou mantendo 0.08).
 *
 * Ações:
 * 1. Preenche o campo `sku='6c5z72w38x4w4wb'` nos lançamentos iwwqw6j5tdcxnaa e zwg17tn9345bgfs
 *    caso ainda esteja vazio.
 * 2. Atualiza o custo do SKU 6c5z72w38x4w4wb para 0.08 (R$ 1.599 / 20.000 = 0.07995 -> 0.08).
 * 3. Validação CERBERO: verificação de espelhos e idempotência (segunda execução é no-op).
 */
migrate(
  (app) => {
    var LOG = '[reparo_custo_guardanapo_0400]'
    var skuId = '6c5z72w38x4w4wb'
    var idLanc1 = 'iwwqw6j5tdcxnaa'
    var idLanc2 = 'zwg17tn9345bgfs'

    // 1. Alinhar lançamentos da NF 54607 com o SKU
    var lancIds = [idLanc1, idLanc2]
    for (var i = 0; i < lancIds.length; i++) {
      try {
        var l = app.findRecordById('lancamentos', lancIds[i])
        if (l) {
          var curSku = String(l.get('sku') || '').trim()
          if (!curSku) {
            l.set('sku', skuId)
            app.save(l)
            console.log(LOG + ' lancamento ' + lancIds[i] + ' atualizado com sku=' + skuId)
          }
        }
      } catch (errLanc) {
        console.warn(LOG + ' aviso ao atualizar lancamento ' + lancIds[i] + ':', errLanc)
      }
    }

    // 2. Atualizar custo do SKU Guardanapo Sachê
    try {
      var skuRec = app.findRecordById('skus', skuId)
      if (skuRec) {
        var custoAtual = Number(skuRec.get('custo')) || 0
        var custoCalculado = 0.08 // 1599 / 20000 = 0.07995 arredondado para 2 casas
        if (Math.abs(custoAtual - custoCalculado) > 0.0001) {
          skuRec.set('custo', custoCalculado)
          skuRec.set('custo_fallback', false)
          app.save(skuRec)
          console.log(
            LOG +
              ' SKU ' +
              skuId +
              ' custo atualizado de ' +
              custoAtual +
              ' para ' +
              custoCalculado,
          )
        } else {
          console.log(LOG + ' SKU ' + skuId + ' ja esta com custo ' + custoAtual + ' (no-op)')
        }
      }
    } catch (errSku) {
      console.error(LOG + ' erro ao atualizar SKU ' + skuId + ':', errSku)
    }

    // 3. Regra CERBERO: validação de espelhos N4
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
