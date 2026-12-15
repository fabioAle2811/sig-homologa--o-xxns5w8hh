/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0317: Sincronização CERBERO — Atualização idempotente da regra
 * "Filial obrigatória preenchida na criação" com origem v0.0.1356.
 *
 * Módulo: "Lancamentos"
 * Título: "Filial obrigatória preenchida na criação"
 * Status: "Ativa"
 * Origem: "v0.0.1356"
 * Texto da regra (DADO/QUANDO/ENTÃO):
 * "DADO um lançamento criado ou atualizado, incluindo rateio mestre e parcelas filhas, QUANDO o registro é gravado, ENTÃO o campo filial é sempre preenchido com o id da filial desde a criação, o campo destino nunca substitui filial como fonte da informação de filial, registros históricos com filial vazio são reparados a partir do campo destino apenas quando o valor resolve para exatamente uma filial, e registros sem destino resolvível são reportados e nunca recebem valor inventado."
 *
 * Idempotente: atualiza se já existir regra com o mesmo título, ou insere se não existir.
 */
migrate(
  (app) => {
    const TITULO = 'Filial obrigatória preenchida na criação'
    const MODULO = 'Lancamentos'
    const STATUS = 'Ativa'
    const ORIGEM = 'v0.0.1356'
    const REGRA =
      'DADO um lançamento criado ou atualizado, incluindo rateio mestre e parcelas filhas, QUANDO o registro é gravado, ENTÃO o campo filial é sempre preenchido com o id da filial desde a criação, o campo destino nunca substitui filial como fonte da informação de filial, registros históricos com filial vazio são reparados a partir do campo destino apenas quando o valor resolve para exatamente uma filial, e registros sem destino resolvível são reportados e nunca recebem valor inventado.'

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
        '[0317_regra_cerbero_filial_obrigatoria_criacao_origem] Regra CERBERO atualizada: "' +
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
        '[0317_regra_cerbero_filial_obrigatoria_criacao_origem] Regra CERBERO criada: "' +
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
    // Reverter para a versão anterior v0.0.1353 se existir
    try {
      const existing = app.findFirstRecordByFilter('regras_negocio', 'titulo = {:titulo}', {
        titulo: 'Filial obrigatória preenchida na criação',
      })
      if (existing) {
        existing.set('origem', 'v0.0.1353')
        app.save(existing)
      }
    } catch (_) {}
  },
)
