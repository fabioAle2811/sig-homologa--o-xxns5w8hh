/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0300: Sincronização CERBERO — Reativação manual de lançamento inativo.
 *
 * Regra: "Reativação manual de lançamento inativo"
 * Módulo: "Lancamentos"
 * Status: "Ativa"
 * Origem: "v0.0.1321"
 * Texto (DADO/QUANDO/ENTÃO):
 * "DADO um lançamento com ativo false exibido na listagem, QUANDO o usuário aciona a ação Reativar, ENTÃO o registro volta a ativo true sem alterar qualquer outro campo, a reativação é permitida independentemente de liquidação, conciliação ou validação, a desativação manual pela listagem não existe e continua exclusiva do fluxo de parar recorrência, e lançamentos inativos são sinalizados visualmente na listagem para nunca mais parecerem ativos."
 *
 * Idempotente: atualiza se já existir regra com o mesmo título, ou insere se não existir.
 */
migrate(
  (app) => {
    const TITULO = 'Reativação manual de lançamento inativo'
    const MODULO = 'Lancamentos'
    const STATUS = 'Ativa'
    const ORIGEM = 'v0.0.1321'
    const REGRA =
      'DADO um lançamento com ativo false exibido na listagem, QUANDO o usuário aciona a ação Reativar, ENTÃO o registro volta a ativo true sem alterar qualquer outro campo, a reativação é permitida independentemente de liquidação, conciliação ou validação, a desativação manual pela listagem não existe e continua exclusiva do fluxo de parar recorrência, e lançamentos inativos são sinalizados visualmente na listagem para nunca mais parecerem ativos.'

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
        '[0300_regra_cerbero_reativacao_lancamento] Regra CERBERO atualizada: "' +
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
        '[0300_regra_cerbero_reativacao_lancamento] Regra CERBERO criada: "' +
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
        titulo: 'Reativação manual de lançamento inativo',
      })
      if (existing) {
        app.delete(existing)
      }
    } catch (_) {}
  },
)
