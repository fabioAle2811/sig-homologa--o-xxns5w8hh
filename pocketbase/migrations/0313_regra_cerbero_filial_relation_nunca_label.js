/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0313: Sincronização CERBERO — Filial sempre por relation, nunca por label.
 *
 * Módulo: "Cadastros"
 * Título: "Filial sempre por relation, nunca por label"
 * Status: "Ativa"
 * Origem: "v0.0.1351"
 * Texto da regra (DADO/QUANDO/ENTÃO):
 * "DADO qualquer coleção que referencie filial, QUANDO um registro é criado, atualizado ou filtrado, ENTÃO o campo é sempre uma relation para a coleção filiais armazenando id, nunca um select com nomes, hooks que filtram por filial comparam pelo id resolvido uma única vez por execução, migrações que convertem campo e dados devem falhar de forma visível quando o schema não converter, e nenhum hook pode engolir erro de conversão marcando a migração como aplicada."
 *
 * Idempotente: atualiza se já existir regra com o mesmo título, ou insere se não existir.
 */
migrate(
  (app) => {
    const TITULO = 'Filial sempre por relation, nunca por label'
    const MODULO = 'Cadastros'
    const STATUS = 'Ativa'
    const ORIGEM = 'v0.0.1351'
    const REGRA =
      'DADO qualquer coleção que referencie filial, QUANDO um registro é criado, atualizado ou filtrado, ENTÃO o campo é sempre uma relation para a coleção filiais armazenando id, nunca um select com nomes, hooks que filtram por filial comparam pelo id resolvido uma única vez por execução, migrações que convertem campo e dados devem falhar de forma visível quando o schema não converter, e nenhum hook pode engolir erro de conversão marcando a migração como aplicada.'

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
        '[0313_regra_cerbero_filial_relation_nunca_label] Regra CERBERO atualizada: "' +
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
        '[0313_regra_cerbero_filial_relation_nunca_label] Regra CERBERO criada: "' +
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
        titulo: 'Filial sempre por relation, nunca por label',
      })
      if (existing) {
        app.delete(existing)
      }
    } catch (_) {}
  },
)
