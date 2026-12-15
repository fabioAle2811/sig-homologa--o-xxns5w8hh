/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0339:
 * Adicionar campo 'vencimento_editado' (Bool, opcional, default false) na coleção 'lancamentos'.
 * Idempotente: se o campo já existir, registra log e faz skip sem erros.
 * Não altera nem remove outros campos; não roda backfill.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')
    const existing = col.fields.getByName('vencimento_editado')

    if (existing) {
      console.log(
        '[migration 0339] SKIP: campo "vencimento_editado" já existe na coleção lancamentos.',
      )
      return
    }

    col.fields.add(
      new BoolField({
        name: 'vencimento_editado',
        required: false,
      }),
    )

    app.save(col)
    console.log(
      '[migration 0339] Campo "vencimento_editado" adicionado com sucesso na coleção lancamentos.',
    )
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('lancamentos')
      const field = col.fields.getByName('vencimento_editado')
      if (field) {
        col.fields.removeByName('vencimento_editado')
        app.save(col)
        console.log('[migration 0339 rollback] Campo "vencimento_editado" removido.')
      }
    } catch (err) {
      console.log('[migration 0339 rollback] Erro ao reverter: ' + err)
    }
  },
)
