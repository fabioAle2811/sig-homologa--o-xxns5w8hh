/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0306: Sincronização CERBERO — Vínculo por conta espelho independe da validação.
 *
 * Módulo: "Lancamentos"
 * Título: "Vínculo por conta espelho independe da validação"
 * Status: "Ativa"
 * Origem: "v0.0.1338"
 * Texto da regra (DADO/QUANDO/ENTÃO):
 * "DADO um lançamento criado ou atualizado com sku e produto vazios, QUANDO a conta do lançamento é espelho de insumo ou produto, ou possui sku ou produto ativo como filho, ENTÃO o sistema grava o vínculo automaticamente independentemente da flag validado, o vínculo é classificação e não aprovação, a movimentação de estoque e o custo médio móvel continuam exigindo a transição de validado para verdadeiro, e a fila de Vincular Itens passa a conter apenas contas sem espelho e sem filho vinculável."
 *
 * Idempotente: atualiza se já existir regra com o mesmo título, ou insere se não existir.
 */
migrate(
  (app) => {
    const TITULO = 'Vínculo por conta espelho independe da validação'
    const MODULO = 'Lancamentos'
    const STATUS = 'Ativa'
    const ORIGEM = 'v0.0.1338'
    const REGRA =
      'DADO um lançamento criado ou atualizado com sku e produto vazios, QUANDO a conta do lançamento é espelho de insumo ou produto, ou possui sku ou produto ativo como filho, ENTÃO o sistema grava o vínculo automaticamente independentemente da flag validado, o vínculo é classificação e não aprovação, a movimentação de estoque e o custo médio móvel continuam exigindo a transição de validado para verdadeiro, e a fila de Vincular Itens passa a conter apenas contas sem espelho e sem filho vinculável.'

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
        '[0306_regra_cerbero_vinculo_espelho_independe_validacao] Regra CERBERO atualizada: "' +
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
        '[0306_regra_cerbero_vinculo_espelho_independe_validacao] Regra CERBERO criada: "' +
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
        titulo: 'Vínculo por conta espelho independe da validação',
      })
      if (existing) {
        app.delete(existing)
      }
    } catch (_) {}
  },
)
