/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0303: Exclusão definitiva dos 2 lançamentos zumbis autorizada explicitamente pelo usuário.
 *
 * Registros eliminados:
 * 1. g2eangirslz18lx — "Recebimento PIX vendas 2026-10-10 — Santo Disco (banco)", R$ 1.245,95, lote banco-vendas-santo-disco-2026-10-10
 * 2. 4txkv7ojpp3ez1h — "Recebimento PIX vendas 2026-10-11 — Santo Disco (banco)", R$ 702,17, lote banco-vendas-santo-disco-2026-10-11
 *
 * Contexto: créditos bancários agregados legados (desativados, ativo=false, sem vínculo a extrato ou rateio).
 * A receita granular 1:1 de 10/10 e 11/10 já está contada, liquidada e conciliada.
 *
 * Idempotente: se já não existirem, no-op seguro.
 */

migrate(
  (app) => {
    const idsParaExcluir = ['g2eangirslz18lx', '4txkv7ojpp3ez1h']
    let excluidos = 0

    for (let i = 0; i < idsParaExcluir.length; i++) {
      const id = idsParaExcluir[i]
      try {
        const record = app.findRecordById('lancamentos', id)
        if (record) {
          app.delete(record)
          excluidos++
          console.log('[mig 0303] Lançamento zumbi excluído com sucesso id=' + id)
        } else {
          console.log('[mig 0303] Lançamento já não encontrado (no-op) id=' + id)
        }
      } catch (err) {
        // Se findRecordById lançar "record not found", trata como no-op
        console.log('[mig 0303] Registro id=' + id + ' não localizado ou erro:', err)
      }
    }

    console.log('[mig 0303] Total de lançamentos zumbis excluídos: ' + excluidos)
  },
  (app) => {
    // down: exclusão pontual autorizada e definitiva, sem restauração automática de zumbis
  },
)
