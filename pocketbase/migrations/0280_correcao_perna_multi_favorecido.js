/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0280: Correção pontual e idempotente do lote multi-favorecido
 * 'lote-multifav-santo-disco-20261028-pessoal'.
 *
 * Ajusta todas as pernas (is_rateio_master = false) do lote que possuam:
 * - vencimento diferente de '2026-10-28 00:00:00.000Z' -> atualiza para '2026-10-28 00:00:00.000Z'
 * - recorrencia diferente de 'Sempre' -> atualiza para 'Sempre' (preservando recorrencia_id existente)
 *
 * Idempotente: rodar duas vezes não altera nada. Nunca deleta nada.
 */

migrate(
  (app) => {
    const colLancamentos = app.findCollectionByNameOrId('lancamentos')
    const targetLoteId = 'lote-multifav-santo-disco-20261028-pessoal'
    const targetVencimento = '2026-10-28 00:00:00.000Z'
    const targetRecorrencia = 'Sempre'

    let records = []
    try {
      records = app.findRecordsByFilter(
        colLancamentos,
        'lote_id = {:lote} && is_rateio_master = false',
        'created',
        50,
        0,
        { lote: targetLoteId },
      )
    } catch (err) {
      console.error(
        '[0280_correcao_perna_multi_favorecido] Erro ao buscar pernas do lote ' +
          targetLoteId +
          ':',
        err,
      )
      return
    }

    let ajustadosCount = 0

    for (let i = 0; i < records.length; i++) {
      const rec = records[i]
      const currentVencimento = (rec.getString('vencimento') || '').trim()
      const currentRecorrencia = (rec.getString('recorrencia') || '').trim()

      let alterado = false

      if (currentVencimento !== targetVencimento) {
        rec.set('vencimento', targetVencimento)
        alterado = true
      }

      if (currentRecorrencia !== targetRecorrencia) {
        rec.set('recorrencia', targetRecorrencia)
        alterado = true
      }

      if (alterado) {
        app.save(rec)
        ajustadosCount++
        console.log(
          '[0280_correcao_perna_multi_favorecido] Registro ' +
            rec.id +
            ' ajustado com sucesso. Vencimento: ' +
            targetVencimento +
            ', Recorrencia: ' +
            targetRecorrencia +
            ', Recorrencia_ID preservado: ' +
            rec.getString('recorrencia_id'),
        )
      }
    }

    if (ajustadosCount > 0) {
      console.log(
        '[0280_correcao_perna_multi_favorecido] Total de ' +
          ajustadosCount +
          ' registro(s) ajustado(s) no lote ' +
          targetLoteId +
          '.',
      )
    } else {
      console.log(
        '[0280_correcao_perna_multi_favorecido] Nenhum registro precisou de ajuste no lote ' +
          targetLoteId +
          '. Operação idempotente.',
      )
    }
  },
  (_app) => {
    // Migration de correção de dados cirúrgica e segura; reversão sem ação destrutiva.
  },
)
