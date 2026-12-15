/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0217: Backfill do campo conciliado_mov_id em lancamentos
 *
 * Para cada registro em lancamentos com conciliado = true e conciliado_mov_id vazio:
 * Define conciliado_mov_id com o id do registro de movimentos_extrato cujo conciliado_com
 * aponta para o id desse lançamento.
 *
 * Se mais de um movimento apontar para o mesmo lançamento (caso 1 -> N),
 * seleciona o mais recentemente atualizado (-updated).
 * Se nenhum movimento apontar para o lançamento, mantém o lançamento inalterado.
 * Idempotente: execuções subsequentes não alteram registros já preenchidos.
 */

migrate(
  (app) => {
    // 1. Busca todos os lançamentos com conciliado = true e conciliado_mov_id vazio
    var lancamentos = []
    try {
      lancamentos = app.findRecordsByFilter(
        'lancamentos',
        'conciliado = true && (conciliado_mov_id = "" || conciliado_mov_id = null)',
        'created',
        0,
        0,
      )
    } catch (err) {
      console.log('[mig 0217] Erro ao buscar lançamentos pendentes de conciliado_mov_id:', err)
      return
    }

    if (!lancamentos || lancamentos.length === 0) {
      console.log('[mig 0217] Nenhum lançamento pendente de backfill em conciliado_mov_id.')
      return
    }

    console.log('[mig 0217] Lançamentos encontrados para backfill: ' + lancamentos.length)

    var updatedCount = 0

    for (var i = 0; i < lancamentos.length; i++) {
      var lanc = lancamentos[i]
      var lancId = lanc.id

      try {
        // Busca movimentos_extrato que apontam para este lançamento em conciliado_com
        // Ordenados por -updated para que o primeiro seja o mais recente
        var movs = app.findRecordsByFilter(
          'movimentos_extrato',
          'conciliado_com = {:lancId}',
          '-updated',
          0,
          0,
          { lancId: lancId },
        )

        if (movs && movs.length > 0) {
          var chosenMov = movs[0]
          lanc.set('conciliado_mov_id', chosenMov.id)
          app.save(lanc)
          updatedCount++
          console.log(
            '[mig 0217] Lançamento ' +
              lancId +
              ' associado ao movimento ' +
              chosenMov.id +
              (movs.length > 1 ? ' (entre ' + movs.length + ' movimentos)' : ''),
          )
        } else {
          console.log(
            '[mig 0217] Lançamento ' +
              lancId +
              ' sem movimento em conciliado_com; mantido inalterado.',
          )
        }
      } catch (lancErr) {
        console.log('[mig 0217] Erro ao processar lançamento ' + lancId + ':', lancErr)
      }
    }

    console.log('[mig 0217] Backfill concluído. Total atualizado: ' + updatedCount)
  },
  (app) => {
    // Reversão no-op intencional para preservar consistência dos dados preenchidos
    console.log('[mig 0217] Down: no-op (preservando conciliado_mov_id)')
  },
)
