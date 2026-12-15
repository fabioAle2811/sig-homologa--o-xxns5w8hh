/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0314: Sincronização CERBERO — Backfill de vínculo: dry-run antes de executar.
 *
 * Módulo: "Lancamentos"
 * Título: "Backfill de vínculo: dry-run antes de executar"
 * Status: "Ativa"
 * Origem: "v0.0.1352"
 * Texto da regra (DADO/QUANDO/ENTÃO):
 * "DADO lançamentos históricos sem vínculo de sku ou produto, QUANDO é necessário corrigir o passado, ENTÃO o backfill roda pelo endpoint idempotente em lotes controlados, sempre precedido de dry-run com contagens que separam já vinculados de pendentes, nunca por migration que re-salva registros, lançamentos criados já validados com conta espelho geram movimentação de estoque no próprio create sem duplicar, o backfill nunca escreve o campo filial, e o processo é re-executável sem efeito colateral."
 *
 * Idempotente: atualiza se já existir regra com o mesmo título, ou insere se não existir.
 */
migrate(
  (app) => {
    const TITULO = 'Backfill de vínculo: dry-run antes de executar'
    const MODULO = 'Lancamentos'
    const STATUS = 'Ativa'
    const ORIGEM = 'v0.0.1352'
    const REGRA =
      'DADO lançamentos históricos sem vínculo de sku ou produto, QUANDO é necessário corrigir o passado, ENTÃO o backfill roda pelo endpoint idempotente em lotes controlados, sempre precedido de dry-run com contagens que separam já vinculados de pendentes, nunca por migration que re-salva registros, lançamentos criados já validados com conta espelho geram movimentação de estoque no próprio create sem duplicar, o backfill nunca escreve o campo filial, e o processo é re-executável sem efeito colateral.'

    let existing = null
    try {
      existing = app.findFirstRecordByFilter('regras_negocio', 'titulo = {:titulo}', {
        titulo: TITULO,
      })
    } catch (_) {
      existing = null
    }

    if (existing) {
      existing.set('modulo', MODULO)
      existing.set('regra', REGRA)
      existing.set('status', STATUS)
      existing.set('origem', ORIGEM)
      app.save(existing)
      console.log(
        '[0314_regra_cerbero_backfill_dry_run] Regra CERBERO atualizada: "' +
          TITULO +
          '" (id: ' +
          existing.id +
          ')',
      )
    } else {
      const collection = app.findCollectionByNameOrId('regras_negocio')
      const record = new Record(collection)
      record.set('titulo', TITULO)
      record.set('modulo', MODULO)
      record.set('regra', REGRA)
      record.set('status', STATUS)
      record.set('origem', ORIGEM)
      app.save(record)
      console.log(
        '[0314_regra_cerbero_backfill_dry_run] Regra CERBERO criada: "' +
          TITULO +
          '" (id: ' +
          record.id +
          ')',
      )
    }
  },
  (app) => {
    // Reverter para a versão 0310 anterior se necessário
    try {
      const existing = app.findFirstRecordByFilter('regras_negocio', 'titulo = {:titulo}', {
        titulo: 'Backfill de vínculo: dry-run antes de executar',
      })
      if (existing) {
        existing.set('origem', 'v0.0.1347')
        existing.set(
          'regra',
          'DADO lançamentos históricos sem vínculo de sku ou produto, QUANDO é necessário corrigir o passado, ENTÃO o backfill roda pelo endpoint idempotente em lotes controlados, sempre precedido de dry-run com contagens, nunca por migration que re-salva registros, lançamentos criados já validados com conta espelho geram movimentação de estoque no próprio create sem duplicar, e o backfill é re-executável sem efeito colateral.',
        )
        app.save(existing)
      }
    } catch (_) {}
  },
)
