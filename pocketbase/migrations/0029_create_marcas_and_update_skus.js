migrate(
  (app) => {
    // 1. Create 'marcas' collection if it doesn't exist
    let marcas
    try {
      marcas = app.findCollectionByNameOrId('marcas')
    } catch (_) {
      marcas = new Collection({
        name: 'marcas',
        type: 'base',
        listRule: "@request.auth.id != ''",
        viewRule: "@request.auth.id != ''",
        createRule: "@request.auth.id != ''",
        updateRule: "@request.auth.id != ''",
        deleteRule: "@request.auth.id != ''",
        fields: [
          { name: 'nome', type: 'text', required: true },
          { name: 'ativo', type: 'bool' },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: ['CREATE UNIQUE INDEX idx_marcas_nome ON marcas (nome)'],
      })
      app.save(marcas)
    }

    const marcasId = app.findCollectionByNameOrId('marcas').id
    const naturezasId = app.findCollectionByNameOrId('naturezas').id
    const subNaturezasId = app.findCollectionByNameOrId('sub_naturezas').id

    // Ensure list/view/create/update rules on grupos, subgrupos, naturezas, sub_naturezas, marcas
    const ruleCols = ['grupos', 'subgrupos', 'naturezas', 'sub_naturezas', 'marcas']
    for (const cName of ruleCols) {
      try {
        const col = app.findCollectionByNameOrId(cName)
        col.listRule = "@request.auth.id != ''"
        col.viewRule = "@request.auth.id != ''"
        col.createRule = "@request.auth.id != ''"
        col.updateRule = "@request.auth.id != ''"
        col.deleteRule = "@request.auth.id != ''"
        app.save(col)
      } catch (_) {}
    }

    // 2. Modify 'skus' collection fields:
    // Change 'marca' from Text to Relation (single, to 'marcas')
    // Change 'natureza' from Select to Relation (single, to 'naturezas')
    // Change 'sub_natureza' from Select to Relation (single, to 'sub_naturezas')
    const skus = app.findCollectionByNameOrId('skus')

    // Since PocketBase rejects changing a field's collectionId or basic type directly,
    // we remove the existing text/select fields and add new RelationFields.
    const oldMarca = skus.fields.getByName('marca')
    if (oldMarca) skus.fields.removeByName('marca')

    const oldNatureza = skus.fields.getByName('natureza')
    if (oldNatureza) skus.fields.removeByName('natureza')

    const oldSubNatureza = skus.fields.getByName('sub_natureza')
    if (oldSubNatureza) skus.fields.removeByName('sub_natureza')

    skus.fields.add(
      new RelationField({
        name: 'marca',
        collectionId: marcasId,
        maxSelect: 1,
      }),
    )

    skus.fields.add(
      new RelationField({
        name: 'natureza',
        collectionId: naturezasId,
        maxSelect: 1,
      }),
    )

    skus.fields.add(
      new RelationField({
        name: 'sub_natureza',
        collectionId: subNaturezasId,
        maxSelect: 1,
      }),
    )

    app.save(skus)
  },
  (app) => {
    // Revert logic
    try {
      const skus = app.findCollectionByNameOrId('skus')
      if (skus.fields.getByName('marca')) skus.fields.removeByName('marca')
      if (skus.fields.getByName('natureza')) skus.fields.removeByName('natureza')
      if (skus.fields.getByName('sub_natureza')) skus.fields.removeByName('sub_natureza')

      skus.fields.add(new TextField({ name: 'marca' }))
      skus.fields.add(
        new SelectField({
          name: 'natureza',
          values: ['Insumo', 'Produção', 'Venda'],
          maxSelect: 1,
        }),
      )
      skus.fields.add(
        new SelectField({
          name: 'sub_natureza',
          values: [
            'Matéria-prima',
            'Consumo interno',
            'Intermediário',
            'Acabado',
            'Revenda',
            'Produzido',
          ],
          maxSelect: 1,
        }),
      )
      app.save(skus)
    } catch (_) {}

    try {
      const marcas = app.findCollectionByNameOrId('marcas')
      app.delete(marcas)
    } catch (_) {}
  },
)
