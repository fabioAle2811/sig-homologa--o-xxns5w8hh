/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const planoContasCol = app.findCollectionByNameOrId('plano_contas_itens')
    const unidadesMedidaCol = app.findCollectionByNameOrId('unidades_medida')

    // Adiciona o campo unidade_padrao (relação opcional única com unidades_medida) se ainda não existir
    if (!planoContasCol.fields.getByName('unidade_padrao')) {
      planoContasCol.fields.add(
        new RelationField({
          name: 'unidade_padrao',
          collectionId: unidadesMedidaCol.id,
          cascadeDelete: false,
          required: false,
          maxSelect: 1,
        }),
      )
      app.save(planoContasCol)
    }
  },
  (app) => {
    try {
      const planoContasCol = app.findCollectionByNameOrId('plano_contas_itens')
      if (planoContasCol.fields.getByName('unidade_padrao')) {
        planoContasCol.fields.removeByName('unidade_padrao')
        app.save(planoContasCol)
      }
    } catch (_) {}
  },
)
