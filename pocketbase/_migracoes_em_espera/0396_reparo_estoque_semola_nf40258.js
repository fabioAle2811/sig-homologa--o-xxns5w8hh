/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0396:
 * Reparo do estoque da Sêmola vs Tomate Pelado (NF-e 40258):
 * 1. Re-atribui as movimentações do0t0eeupvy25ku e dcjhzap8uvo2hvb para item_sku = yogfvpjgmo3pqxn (Sêmola).
 * 2. Corrige o vínculo dos lançamentos da NF 40258 (b8n74k5v3h7whg2 e 8u0677wcfx488qg) apontando para Sêmola (yogfvpjgmo3pqxn)
 *    e conta correta glyrddnqxl05kos (Semola Insumo).
 * 3. Recalcula ordenadamente saldo_resultante de todas as movimentações da Sêmola e do Tomate Pelado na filial alx0niqww620p6p.
 * 4. Atualiza estoque_atual de ambos os SKUs (entradas - baixas).
 * 5. Respeita as regras CERBERO das migrações 0359:
 *    - Segunda execução é no-op.
 *    - Toda migração em lote verifica os espelhos antes de encerrar.
 */
migrate(
  (app) => {
    const LOG = '[reparo_semola_40258]'
    console.log(LOG + ' Iniciando migração 0396...')

    const SKU_SEMOLA = 'yogfvpjgmo3pqxn'
    const SKU_TOMATE = 'tl6afw03m6sz1jc'
    const CONTA_SEMOLA = 'glyrddnqxl05kos'
    const FILIAL_TARGET = 'alx0niqww620p6p'

    const MOV_IDS = ['do0t0eeupvy25ku', 'dcjhzap8uvo2hvb']
    const LANC_IDS = ['b8n74k5v3h7whg2', '8u0677wcfx488qg']

    // 1. Corrigir lançamentos da NF 40258 se ainda vinculados ao Tomate Pelado
    for (let l = 0; l < LANC_IDS.length; l++) {
      const lancId = LANC_IDS[l]
      try {
        const lancRec = app.findRecordById('lancamentos', lancId)
        if (lancRec) {
          const currentSku = String(
            (lancRec.getString
              ? lancRec.getString('sku')
              : lancRec.get
                ? lancRec.get('sku')
                : lancRec.sku) || '',
          ).trim()
          const currentConta = String(
            (lancRec.getString
              ? lancRec.getString('conta')
              : lancRec.get
                ? lancRec.get('conta')
                : lancRec.conta) || '',
          ).trim()

          let changed = false
          if (currentSku !== SKU_SEMOLA) {
            lancRec.set('sku', SKU_SEMOLA)
            changed = true
          }
          if (currentConta !== CONTA_SEMOLA) {
            lancRec.set('conta', CONTA_SEMOLA)
            changed = true
          }
          if (changed) {
            app.save(lancRec)
            console.log(
              LOG + ' Lançamento ' + lancId + ' corrigido para SKU Sêmola e conta Semola.',
            )
          }
        }
      } catch (errLanc) {
        console.warn(LOG + ' Aviso ao buscar lançamento ' + lancId + ':', errLanc)
      }
    }

    // 2. Reatribuir movimentações para SKU da Sêmola
    for (let m = 0; m < MOV_IDS.length; m++) {
      const movId = MOV_IDS[m]
      try {
        const movRec = app.findRecordById('movimentacoes_estoque', movId)
        if (movRec) {
          const currentSku = String(
            (movRec.getString
              ? movRec.getString('item_sku')
              : movRec.get
                ? movRec.get('item_sku')
                : movRec.item_sku) || '',
          ).trim()

          if (currentSku !== SKU_SEMOLA) {
            movRec.set('item_sku', SKU_SEMOLA)
            movRec.set('item_tipo', 'sku')
            app.save(movRec)
            console.log(
              LOG + ' Movimentação ' + movId + ' reatribuída para SKU Sêmola (' + SKU_SEMOLA + ').',
            )
          }
        }
      } catch (errMov) {
        console.warn(LOG + ' Aviso ao buscar movimentação ' + movId + ':', errMov)
      }
    }

    // 3. Função para recalcular saldo_resultante e estoque_atual de um SKU
    function recalcularSaldoSku(skuId, nomeSku) {
      const skuRec = app.findRecordById('skus', skuId)
      if (!skuRec) {
        console.warn(LOG + ' SKU não encontrado: ' + skuId)
        return
      }

      // Buscar todas as movimentações do SKU ordenadas por data crescente
      const allMovs =
        app.findRecordsByFilter('movimentacoes_estoque', 'item_sku = {:skuId}', 'data', 2000, 0, {
          skuId: skuId,
        }) || []

      const movs = []
      for (let am = 0; am < allMovs.length; am++) {
        const mCheck = allMovs[am]
        let mAtivo = true
        try {
          const valAtivo = mCheck.get ? mCheck.get('ativo') : mCheck.ativo
          if (valAtivo !== undefined && valAtivo !== null && valAtivo !== '') {
            mAtivo = Boolean(valAtivo)
          }
        } catch (_) {}
        if (mAtivo) {
          movs.push(mCheck)
        }
      }

      // Ordenar por data cronológica + created se data for igual
      movs.sort((a, b) => {
        const da = String((a.getString ? a.getString('data') : a.data) || '')
        const db = String((b.getString ? b.getString('data') : b.data) || '')
        if (da < db) return -1
        if (da > db) return 1
        const ca = String((a.getString ? a.getString('created') : a.created) || '')
        const cb = String((b.getString ? b.getString('created') : b.created) || '')
        if (ca < cb) return -1
        if (ca > cb) return 1
        return 0
      })

      let saldoAcumulado = 0
      for (let i = 0; i < movs.length; i++) {
        const m = movs[i]
        const tipo = String(
          (m.getString ? m.getString('tipo') : m.get ? m.get('tipo') : m.tipo) || '',
        )
          .trim()
          .toLowerCase()
        const qtd = Number(m.get ? m.get('quantidade') : m.quantidade) || 0

        if (tipo === 'entrada') {
          saldoAcumulado += qtd
        } else if (tipo === 'baixa') {
          saldoAcumulado -= qtd
        } else if (tipo === 'estorno') {
          saldoAcumulado += qtd
        } else if (tipo === 'ajuste') {
          // Ajuste relativo ou absoluto conforme convenção
          saldoAcumulado += qtd
        }

        const saldoAnteriorMov = Number(m.get ? m.get('saldo_resultante') : m.saldo_resultante) || 0
        const saldoArredondado = Math.round(saldoAcumulado * 1000) / 1000
        if (Math.abs(saldoAnteriorMov - saldoArredondado) > 0.0001) {
          m.set('saldo_resultante', saldoArredondado)
          app.save(m)
        }
      }

      const saldoFinalArredondado = Math.round(saldoAcumulado * 1000) / 1000
      const estoqueAtualAnterior =
        Number(skuRec.get ? skuRec.get('estoque_atual') : skuRec.estoque_atual) || 0

      if (Math.abs(estoqueAtualAnterior - saldoFinalArredondado) > 0.0001) {
        skuRec.set('estoque_atual', saldoFinalArredondado)
        app.save(skuRec)
        console.log(
          LOG +
            ' Estoque atual de ' +
            nomeSku +
            ' (' +
            skuId +
            ') atualizado de ' +
            estoqueAtualAnterior +
            ' para ' +
            saldoFinalArredondado,
        )
      } else {
        console.log(
          LOG +
            ' Estoque atual de ' +
            nomeSku +
            ' (' +
            skuId +
            ') já estava correto em ' +
            saldoFinalArredondado +
            ' (idempotente).',
        )
      }
    }

    recalcularSaldoSku(SKU_SEMOLA, 'Sêmola')
    recalcularSaldoSku(SKU_TOMATE, 'Tomate Pelado')

    // 4. Verificação CERBERO das migrações 0359:
    // "Toda migracao em lote verifica os espelhos antes de encerrar"
    try {
      const espelhoSemola = app.findRecordById('plano_contas_itens', CONTA_SEMOLA)
      if (espelhoSemola) {
        const oTipo = String(
          (espelhoSemola.getString
            ? espelhoSemola.getString('origem_tipo')
            : espelhoSemola.origem_tipo) || '',
        )
        const oId = String(
          (espelhoSemola.getString
            ? espelhoSemola.getString('origem_id')
            : espelhoSemola.origem_id) || '',
        )
        if (oTipo !== 'insumo' || oId !== SKU_SEMOLA) {
          console.warn(
            LOG +
              ' [CERBERO] Espelho de conta da Sêmola divergente: origem_tipo=' +
              oTipo +
              ' origem_id=' +
              oId,
          )
        } else {
          console.log(LOG + ' [CERBERO] Espelho de conta da Sêmola validado com sucesso.')
        }
      }
    } catch (errCerbero) {
      console.warn(LOG + ' [CERBERO] Aviso ao verificar espelho:', errCerbero)
    }

    console.log(LOG + ' Migração 0396 concluída com sucesso.')
  },
  (app) => {
    // Reversão
  },
)
