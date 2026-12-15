/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0397:
 * Reparo definitivo do estoque da Sêmola vs Tomate Pelado (NF-e 40258):
 * 1. Re-vincula os lançamentos da NF 40258 (kmb9hi72h30civ1 e p00qabpa11xdlfr) à Sêmola (yogfvpjgmo3pqxn)
 *    e conta correta glyrddnqxl05kos.
 * 2. Re-vincula as movimentações de entrada da NF 40258 (20 kg e 76,5 kg, id dcjhzap8uvo2hvb e correspondente)
 *    do Tomate Pelado (tl6afw03m6sz1jc) para a Sêmola (yogfvpjgmo3pqxn).
 * 3. Recalcula ordenadamente saldo_resultante de todas as movimentações ativas da Sêmola e do Tomate Pelado.
 * 4. Recalcula estoque_atual dos DOIS SKUs (Sêmola ganha +96,5 kg; Tomate Pelado perde essas entradas).
 * 5. Respeita as regras CERBERO:
 *    - "Segunda execucao de reparo e no-op"
 *    - "Toda migracao em lote verifica os espelhos antes de encerrar"
 *    - estoque_atual é system-managed (v0.0.1179) e derivado do saldo das movimentações
 */
migrate(
  (app) => {
    const LOG = '[reparo_semola_40258_definitivo]'
    console.log(LOG + ' Iniciando migração 0397...')

    const SKU_SEMOLA = 'yogfvpjgmo3pqxn'
    const SKU_TOMATE = 'tl6afw03m6sz1jc'
    const CONTA_SEMOLA = 'glyrddnqxl05kos'

    // 1. Corrigir lançamentos da NF 40258
    const lancRecordsToFix = []
    try {
      const porDoc =
        app.findRecordsByFilter('lancamentos', 'documento = "40258"', 'created', 50, 0) || []
      for (let d = 0; d < porDoc.length; d++) {
        lancRecordsToFix.push(porDoc[d])
      }
    } catch (errDoc) {
      console.warn(LOG + ' Aviso ao buscar lancamentos por documento 40258:', errDoc)
    }

    const KNOWN_LANC_IDS = [
      'kmb9hi72h30civ1',
      'p00qabpa11xdlfr',
      'b8n74k5v3h7whg2',
      '8u0677wcfx488qg',
    ]
    for (let k = 0; k < KNOWN_LANC_IDS.length; k++) {
      const kId = KNOWN_LANC_IDS[k]
      try {
        const kRec = app.findRecordById('lancamentos', kId)
        if (kRec && !lancRecordsToFix.some((r) => r.id === kRec.id)) {
          lancRecordsToFix.push(kRec)
        }
      } catch (_) {}
    }

    const lancIdsCorrigidos = []
    for (let l = 0; l < lancRecordsToFix.length; l++) {
      const lancRec = lancRecordsToFix[l]
      const lancId = String(lancRec.id || '')
      lancIdsCorrigidos.push(lancId)
      try {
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
          console.log(LOG + ' Lançamento ' + lancId + ' corrigido para SKU Sêmola e conta Semola.')
        }
      } catch (errLanc) {
        console.warn(LOG + ' Aviso ao atualizar lançamento ' + lancId + ':', errLanc)
      }
    }

    // 2. Localizar e reatribuir movimentações da NF 40258
    const movRecordsToFix = []

    // 2.a Por IDs conhecidos
    const KNOWN_MOV_IDS = ['dcjhzap8uvo2hvb', 'do0t0eeupvy25ku']
    for (let m = 0; m < KNOWN_MOV_IDS.length; m++) {
      try {
        const movRec = app.findRecordById('movimentacoes_estoque', KNOWN_MOV_IDS[m])
        if (movRec && !movRecordsToFix.some((r) => r.id === movRec.id)) {
          movRecordsToFix.push(movRec)
        }
      } catch (_) {}
    }

    // 2.b Por documento = lancamentoId dos lançamentos da NF 40258
    for (let c = 0; c < lancIdsCorrigidos.length; c++) {
      const dId = lancIdsCorrigidos[c]
      try {
        const movsPorDoc =
          app.findRecordsByFilter(
            'movimentacoes_estoque',
            'documento = {:docId}',
            'created',
            50,
            0,
            { docId: dId },
          ) || []
        for (let mp = 0; mp < movsPorDoc.length; mp++) {
          if (!movRecordsToFix.some((r) => r.id === movsPorDoc[mp].id)) {
            movRecordsToFix.push(movsPorDoc[mp])
          }
        }
      } catch (_) {}
    }

    // 2.c Por observação contendo 40258 ou os IDs dos lançamentos
    try {
      const movsPorObs =
        app.findRecordsByFilter(
          'movimentacoes_estoque',
          'observacao ~ "40258"',
          'created',
          50,
          0,
        ) || []
      for (let mo = 0; mo < movsPorObs.length; mo++) {
        if (!movRecordsToFix.some((r) => r.id === movsPorObs[mo].id)) {
          movRecordsToFix.push(movsPorObs[mo])
        }
      }
    } catch (_) {}

    // Reatribuir as movimentações encontradas para a Sêmola
    for (let idx = 0; idx < movRecordsToFix.length; idx++) {
      const movRec = movRecordsToFix[idx]
      const movId = String(movRec.id || '')
      try {
        const currentSku = String(
          (movRec.getString
            ? movRec.getString('item_sku')
            : movRec.get
              ? movRec.get('item_sku')
              : movRec.item_sku) || '',
        ).trim()
        const currentTipo = String(
          (movRec.getString
            ? movRec.getString('item_tipo')
            : movRec.get
              ? movRec.get('item_tipo')
              : movRec.item_tipo) || '',
        ).trim()

        if (currentSku !== SKU_SEMOLA || currentTipo !== 'sku') {
          movRec.set('item_sku', SKU_SEMOLA)
          movRec.set('item_tipo', 'sku')
          app.save(movRec)
          console.log(
            LOG + ' Movimentação ' + movId + ' reatribuída para SKU Sêmola (' + SKU_SEMOLA + ').',
          )
        }
      } catch (errMov) {
        console.warn(LOG + ' Aviso ao reatribuir movimentação ' + movId + ':', errMov)
      }
    }

    // 3. Recalcular saldo_resultante e estoque_atual de ambos os SKUs
    function recalcularSaldoSku(skuId, nomeSku) {
      const skuRec = app.findRecordById('skus', skuId)
      if (!skuRec) {
        console.warn(LOG + ' SKU não encontrado: ' + skuId)
        return
      }

      // Buscar todas as movimentações do SKU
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
            ') mantido em ' +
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

    console.log(LOG + ' Migração 0397 concluída com sucesso.')
  },
  (app) => {
    // Reversão
  },
)
