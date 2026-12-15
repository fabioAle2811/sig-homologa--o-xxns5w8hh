/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('plano_contas_itens')

    // Campo 1: comportamento_item — Select, opções ["insumo_estoque", "produto_venda", "produto_preparado", "sem_item"]. Opcional.
    if (!col.fields.getByName('comportamento_item')) {
      col.fields.add(
        new SelectField({
          name: 'comportamento_item',
          required: false,
          values: ['insumo_estoque', 'produto_venda', 'produto_preparado', 'sem_item'],
          maxSelect: 1,
        }),
      )
    }

    // Campo 2: comportamento_detalhe — Text, nota curta. Opcional.
    if (!col.fields.getByName('comportamento_detalhe')) {
      col.fields.add(
        new TextField({
          name: 'comportamento_detalhe',
          required: false,
        }),
      )
    }

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('plano_contas_itens')
      if (col.fields.getByName('comportamento_item')) {
        col.fields.removeByName('comportamento_item')
      }
      if (col.fields.getByName('comportamento_detalhe')) {
        col.fields.removeByName('comportamento_detalhe')
      }
      app.save(col)
    } catch (_) {}
  },
)
