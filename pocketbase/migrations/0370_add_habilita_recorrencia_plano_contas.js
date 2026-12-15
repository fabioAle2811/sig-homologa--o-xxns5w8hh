/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('plano_contas_itens')

    // Campo 1: habilita_recorrencia — Bool, não required, default false
    if (!col.fields.getByName('habilita_recorrencia')) {
      col.fields.add(
        new BoolField({
          name: 'habilita_recorrencia',
          required: false,
        }),
      )
    }

    // Campo 2: habilita_recorrencia_detalhe — Text, não required
    if (!col.fields.getByName('habilita_recorrencia_detalhe')) {
      col.fields.add(
        new TextField({
          name: 'habilita_recorrencia_detalhe',
          required: false,
        }),
      )
    }

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('plano_contas_itens')
      if (col.fields.getByName('habilita_recorrencia')) {
        col.fields.removeByName('habilita_recorrencia')
      }
      if (col.fields.getByName('habilita_recorrencia_detalhe')) {
        col.fields.removeByName('habilita_recorrencia_detalhe')
      }
      app.save(col)
    } catch (_) {}
  },
)
