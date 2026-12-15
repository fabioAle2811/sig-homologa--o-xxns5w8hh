/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0305: Sincronização CERBERO — Fila de vínculo: só insumos e produtos de revenda.
 *
 * Módulo: "Vinculacao Itens"
 * Título: "Fila de vínculo: só insumos e produtos de revenda"
 * Status: "Ativa"
 * Origem: "v0.0.1332"
 * Texto da regra (DADO/QUANDO/ENTÃO):
 * "DADO um lançamento com quantidade e sem vínculo de sku ou produto, QUANDO a fila da tela Vincular Itens é calculada, ENTÃO entram apenas lançamentos cuja conta é espelho de produto ou insumo pela origem_tipo ou pertence aos ramos CMV - INSUMOS (REAL) de codigo 3010000, CMV - PRODUTOS de codigo 3000050 e subárvores MPP; despesas fixas, imobilizado, empréstimos e registros desativados nunca entram na fila, e os filtros de data, favorecido e descrição continuam funcionando sobre a fila filtrada."
 *
 * Idempotente: atualiza se já existir regra com o mesmo título, ou insere se não existir.
 */
migrate(
  (app) => {
    const TITULO = 'Fila de vínculo: só insumos e produtos de revenda'
    const MODULO = 'Vinculacao Itens'
    const STATUS = 'Ativa'
    const ORIGEM = 'v0.0.1332'
    const REGRA =
      'DADO um lançamento com quantidade e sem vínculo de sku ou produto, QUANDO a fila da tela Vincular Itens é calculada, ENTÃO entram apenas lançamentos cuja conta é espelho de produto ou insumo pela origem_tipo ou pertence aos ramos CMV - INSUMOS (REAL) de codigo 3010000, CMV - PRODUTOS de codigo 3000050 e subárvores MPP; despesas fixas, imobilizado, empréstimos e registros desativados nunca entram na fila, e os filtros de data, favorecido e descrição continuam funcionando sobre a fila filtrada.'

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
        '[0305_regra_cerbero_fila_vinculo_insumos_revenda] Regra CERBERO atualizada: "' +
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
        '[0305_regra_cerbero_fila_vinculo_insumos_revenda] Regra CERBERO criada: "' +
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
        titulo: 'Fila de vínculo: só insumos e produtos de revenda',
      })
      if (existing) {
        app.delete(existing)
      }
    } catch (_) {}
  },
)
