/// <reference path="../pb_data/types.d.ts" />

// Classificação N4: galho (select) + 5 bools. Todos opcionais — nenhum registro existente é invalidado.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('plano_contas_itens')

    if (!col.fields.getByName('galho')) {
      col.fields.add(
        new SelectField({
          name: 'galho',
          required: false,
          values: ['insumo', 'produto', 'conta_contabil'],
          maxSelect: 1,
        }),
      )
    }

    const boolFields = [
      'destinado_venda',
      'participa_ft',
      'controla_estoque',
      'apura_custo_medio',
      'gera_recorrencia',
    ]
    for (const name of boolFields) {
      if (!col.fields.getByName(name)) {
        col.fields.add(new BoolField({ name: name, required: false }))
      }
    }

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('plano_contas_itens')
      const names = [
        'galho',
        'destinado_venda',
        'participa_ft',
        'controla_estoque',
        'apura_custo_medio',
        'gera_recorrencia',
      ]
      for (const name of names) {
        if (col.fields.getByName(name)) {
          col.fields.removeByName(name)
        }
      }
      app.save(col)
    } catch (_) {}
  },
)
