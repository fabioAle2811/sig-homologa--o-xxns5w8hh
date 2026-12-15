/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0309: Sincronização CERBERO — Cerca de vínculo duplicado: um lançamento, um item de estoque.
 *
 * Módulo: "Lancamentos"
 * Título: "Cerca de vínculo duplicado: um lançamento, um item de estoque"
 * Status: "Ativa"
 * Origem: "v0.0.1345"
 * Texto da regra (DADO/QUANDO/ENTÃO):
 * "DADO um lançamento criado ou atualizado no sistema, QUANDO uma operação de escrita tenta gravar simultaneamente os campos sku (insumo) e produto (revenda), ENTÃO a gravação é rejeitada com HTTP 400 e mensagem explicativa em PT-BR por qualquer caminho de escrita (ação manual de vinculação, edição de grid, importação); a troca de vínculo na mesma operação retirando um e colocando o outro é permitida desde que o estado final não contenha ambos preenchidos; e o auto-link via conta espelho permanece preenchendo o vínculo exclusivamente quando ambos os campos estiverem vazios."
 *
 * Idempotente: atualiza se já existir regra com o mesmo título, ou insere se não existir.
 */
migrate(
  (app) => {
    const TITULO = 'Cerca de vínculo duplicado: um lançamento, um item de estoque'
    const MODULO = 'Lancamentos'
    const STATUS = 'Ativa'
    const ORIGEM = 'v0.0.1345'
    const REGRA =
      'DADO um lançamento criado ou atualizado no sistema, QUANDO uma operação de escrita tenta gravar simultaneamente os campos sku (insumo) e produto (revenda), ENTÃO a gravação é rejeitada com HTTP 400 e mensagem explicativa em PT-BR por qualquer caminho de escrita (ação manual de vinculação, edição de grid, importação); a troca de vínculo na mesma operação retirando um e colocando o outro é permitida desde que o estado final não contenha ambos preenchidos; e o auto-link via conta espelho permanece preenchendo o vínculo exclusivamente quando ambos os campos estiverem vazios.'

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
        '[0309_regra_cerbero_cerca_vinculo_duplicado] Regra CERBERO atualizada: "' +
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
        '[0309_regra_cerbero_cerca_vinculo_duplicado] Regra CERBERO criada: "' +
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
        titulo: 'Cerca de vínculo duplicado: um lançamento, um item de estoque',
      })
      if (existing) {
        app.delete(existing)
      }
    } catch (_) {}
  },
)
