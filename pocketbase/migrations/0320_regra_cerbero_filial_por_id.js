/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0320: Sincronização CERBERO — Regra "Filial sempre gravada por id nas ingestões".
 *
 * Módulo: "Vendas"
 * Título: "Filial sempre gravada por id nas ingestões"
 * Status: "Ativa"
 * Origem: "0.0.1361"
 * Regra: DADO qualquer consolidação, pull, importação de NF-e ou criação de lançamento conciliado que grave o campo filial, QUANDO o registro é persistido, ENTÃO o valor gravado é sempre o id da filial resolvido a partir da coleção filiais e nunca o rótulo em texto, todo resolvedor devolve vazio apenas quando não há correspondência e nesse caso o processo falha de forma visível ou rejeita o item em vez de gravar vazio, e registros históricos com filial vazio são reparados pelo lote_id quando ele contém o slug da filial e pela conta bancária ou descrição caso contrário, nunca por valor inventado.
 */
migrate(
  (app) => {
    const TITULO = 'Filial sempre gravada por id nas ingestões'
    const MODULO = 'Vendas'
    const STATUS = 'Ativa'
    const ORIGEM = '0.0.1361'
    const REGRA =
      'DADO qualquer consolidação, pull, importação de NF-e ou criação de lançamento conciliado que grave o campo filial, QUANDO o registro é persistido, ENTÃO o valor gravado é sempre o id da filial resolvido a partir da coleção filiais e nunca o rótulo em texto, todo resolvedor devolve vazio apenas quando não há correspondência e nesse caso o processo falha de forma visível ou rejeita o item em vez de gravar vazio, e registros históricos com filial vazio são reparados pelo lote_id quando ele contém o slug da filial e pela conta bancária ou descrição caso contrário, nunca por valor inventado.'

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
        '[0320_regra_cerbero_filial_por_id] Regra CERBERO atualizada: "' +
          TITULO +
          '" (id: ' +
          existing.id +
          ', origem: ' +
          ORIGEM +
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
        '[0320_regra_cerbero_filial_por_id] Regra CERBERO criada: "' +
          TITULO +
          '" (id: ' +
          record.id +
          ', origem: ' +
          ORIGEM +
          ')',
      )
    }
  },
  (app) => {
    try {
      const existing = app.findFirstRecordByFilter('regras_negocio', 'titulo = {:titulo}', {
        titulo: 'Filial sempre gravada por id nas ingestões',
      })
      if (existing) {
        app.delete(existing)
      }
    } catch (_) {}
  },
)
