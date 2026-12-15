/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('plano_contas_itens')

    // Substituir o campo select 'tipo' para permitir ['Sintetica', 'Analitica']
    col.fields.removeByName('tipo')
    col.fields.add(
      new SelectField({
        name: 'tipo',
        required: true,
        values: ['Sintetica', 'Analitica'],
        maxSelect: 1,
      }),
    )

    app.save(col)
  },
  (app) => {
    // Reverter para aceitar apenas 'Sintetica'
    // Antes de restringir, garantir que nenhum registro fique com 'Analitica'
    app
      .db()
      .newQuery("UPDATE plano_contas_itens SET tipo = 'Sintetica' WHERE tipo = 'Analitica'")
      .execute()

    const col = app.findCollectionByNameOrId('plano_contas_itens')
    col.fields.removeByName('tipo')
    col.fields.add(
      new SelectField({
        name: 'tipo',
        required: true,
        values: ['Sintetica'],
        maxSelect: 1,
      }),
    )

    app.save(col)
  },
)
