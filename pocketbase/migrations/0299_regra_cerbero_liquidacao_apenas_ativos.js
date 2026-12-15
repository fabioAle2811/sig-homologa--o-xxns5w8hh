/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0299: Sincronização CERBERO — Liquidação apenas para lançamentos ativos.
 *
 * Regra: "Liquidação apenas para lançamentos ativos"
 * Módulo: "Lancamentos"
 * Status: "Ativa"
 * Origem: "v0.0.1320"
 * Texto (DADO/QUANDO/ENTÃO):
 * "DADO um lançamento inativo, QUANDO alguém tenta liquidá-lo, individualmente ou em lote, ENTÃO a liquidação é recusada na interface e no backend, inclusive por API direta, exigindo que o lançamento seja reativado antes, e lançamentos liquidados inativos ficam invisíveis à conciliação bancária"
 *
 * Idempotente: atualiza se já existir regra com o mesmo título, ou insere se não existir.
 */
migrate(
  (app) => {
    const TITULO = 'Liquidação apenas para lançamentos ativos'
    const MODULO = 'Lancamentos'
    const STATUS = 'Ativa'
    const ORIGEM = 'v0.0.1320'
    const REGRA =
      'DADO um lançamento inativo, QUANDO alguém tenta liquidá-lo, individualmente ou em lote, ENTÃO a liquidação é recusada na interface e no backend, inclusive por API direta, exigindo que o lançamento seja reativado antes, e lançamentos liquidados inativos ficam invisíveis à conciliação bancária'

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
        '[0299_regra_cerbero_liquidacao_apenas_ativos] Regra CERBERO atualizada: "' +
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
        '[0299_regra_cerbero_liquidacao_apenas_ativos] Regra CERBERO criada: "' +
          TITULO +
          '" (id: ' +
          record.id +
          ')',
      )
    }
  },
  (app) => {
    try {
      const existing = app.findFirstRecordByFilter('regras_negocio', 'titulo = {:titulo}', {
        titulo: 'Liquidação apenas para lançamentos ativos',
      })
      if (existing) {
        app.delete(existing)
      }
    } catch (_) {}
  },
)
