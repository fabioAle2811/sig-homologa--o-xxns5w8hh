/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0308: Sincronização CERBERO — Filial armazenada como ID, exibida como Nome.
 *
 * Módulo: "Padronização Filial"
 * Título: "Filial armazenada como ID, exibida como Nome"
 * Status: "Ativa"
 * Origem: "v0.0.1344"
 * Texto da regra (DADO/QUANDO/ENTÃO):
 * "DADO qualquer registro de lancamentos, vendas, recebiveis, ifood_fin_events, clientes_alias, rateio_padrao, depara_mogo, movimentacoes_estoque ou caixas que referencie uma filial, QUANDO o sistema grava ou consulta esse vínculo, ENTÃO o campo filial armazena sempre o ID da coleção filiais — nunca o nome ou alias —, hooks de ingestão e criação resolvem nome recebido em payload para o ID da filial antes de gravar, e toda exibição na interface resolve o ID de volta para o Nome da filial, com fallback gracioso para valor bruto ou vazio quando o ID não resolver."
 *
 * Idempotente: atualiza se já existir regra com o mesmo título, ou insere se não existir.
 */
migrate(
  (app) => {
    const TITULO = 'Filial armazenada como ID, exibida como Nome'
    const MODULO = 'Padronização Filial'
    const STATUS = 'Ativa'
    const ORIGEM = 'v0.0.1344'
    const REGRA =
      'DADO qualquer registro de lancamentos, vendas, recebiveis, ifood_fin_events, clientes_alias, rateio_padrao, depara_mogo, movimentacoes_estoque ou caixas que referencie uma filial, QUANDO o sistema grava ou consulta esse vínculo, ENTÃO o campo filial armazena sempre o ID da coleção filiais — nunca o nome ou alias —, hooks de ingestão e criação resolvem nome recebido em payload para o ID da filial antes de gravar, e toda exibição na interface resolve o ID de volta para o Nome da filial, com fallback gracioso para valor bruto ou vazio quando o ID não resolver.'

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
        '[0308_regra_cerbero_filial_id_exibicao_nome] Regra CERBERO atualizada: "' +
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
        '[0308_regra_cerbero_filial_id_exibicao_nome] Regra CERBERO criada: "' +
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
        titulo: 'Filial armazenada como ID, exibida como Nome',
      })
      if (existing) {
        app.delete(existing)
      }
    } catch (_) {}
  },
)
