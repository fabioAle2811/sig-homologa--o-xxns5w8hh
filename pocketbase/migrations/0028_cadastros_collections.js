migrate(
  (app) => {
    // 1. Update unidades_medida collection: add 'nome' (Text, req) and 'tipo' (Select: Peso, Volume, Unidade, Comprimento)
    const unidadesMedida = app.findCollectionByNameOrId('unidades_medida')
    if (!unidadesMedida.fields.getByName('nome')) {
      unidadesMedida.fields.add(new TextField({ name: 'nome', required: true }))
    }
    if (!unidadesMedida.fields.getByName('tipo')) {
      unidadesMedida.fields.add(
        new SelectField({
          name: 'tipo',
          values: ['Peso', 'Volume', 'Unidade', 'Comprimento'],
          maxSelect: 1,
        }),
      )
    }
    app.save(unidadesMedida)

    // 2. Create 'grupos' collection
    let grupos
    try {
      grupos = app.findCollectionByNameOrId('grupos')
    } catch (_) {
      grupos = new Collection({
        name: 'grupos',
        type: 'base',
        listRule: "@request.auth.id != ''",
        viewRule: "@request.auth.id != ''",
        createRule: "@request.auth.id != ''",
        updateRule: "@request.auth.id != ''",
        deleteRule: "@request.auth.id != ''",
        fields: [
          { name: 'nome', type: 'text', required: true },
          { name: 'descricao', type: 'text' },
          { name: 'ativo', type: 'bool' },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
      })
      app.save(grupos)
    }

    // 3. Create 'naturezas' collection
    let naturezas
    try {
      naturezas = app.findCollectionByNameOrId('naturezas')
    } catch (_) {
      naturezas = new Collection({
        name: 'naturezas',
        type: 'base',
        listRule: "@request.auth.id != ''",
        viewRule: "@request.auth.id != ''",
        createRule: "@request.auth.id != ''",
        updateRule: "@request.auth.id != ''",
        deleteRule: "@request.auth.id != ''",
        fields: [
          { name: 'nome', type: 'text', required: true },
          { name: 'descricao', type: 'text' },
          { name: 'ativo', type: 'bool' },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
      })
      app.save(naturezas)
    }

    // 4. Create 'sub_naturezas' collection
    let subNaturezas
    try {
      subNaturezas = app.findCollectionByNameOrId('sub_naturezas')
    } catch (_) {
      const naturezasId = app.findCollectionByNameOrId('naturezas').id
      subNaturezas = new Collection({
        name: 'sub_naturezas',
        type: 'base',
        listRule: "@request.auth.id != ''",
        viewRule: "@request.auth.id != ''",
        createRule: "@request.auth.id != ''",
        updateRule: "@request.auth.id != ''",
        deleteRule: "@request.auth.id != ''",
        fields: [
          { name: 'nome', type: 'text', required: true },
          {
            name: 'natureza_id',
            type: 'relation',
            required: true,
            collectionId: naturezasId,
            maxSelect: 1,
          },
          { name: 'ativo', type: 'bool' },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
      })
      app.save(subNaturezas)
    }

    // 5. Update 'subgrupos' collection: add grupo_id (relation to 'grupos', req)
    const subgrupos = app.findCollectionByNameOrId('subgrupos')
    const gruposId = app.findCollectionByNameOrId('grupos').id
    if (!subgrupos.fields.getByName('grupo_id')) {
      subgrupos.fields.add(
        new RelationField({
          name: 'grupo_id',
          required: true,
          collectionId: gruposId,
          maxSelect: 1,
        }),
      )
    }
    // Make old 'categoria' field optional if present so required checks pass for new schema
    const oldCat = subgrupos.fields.getByName('categoria')
    if (oldCat) {
      oldCat.required = false
    }
    app.save(subgrupos)
  },
  (app) => {
    // Revert logic
    try {
      const subgrupos = app.findCollectionByNameOrId('subgrupos')
      if (subgrupos.fields.getByName('grupo_id')) {
        subgrupos.fields.removeByName('grupo_id')
        app.save(subgrupos)
      }
    } catch (_) {}

    try {
      const subNaturezas = app.findCollectionByNameOrId('sub_naturezas')
      app.delete(subNaturezas)
    } catch (_) {}

    try {
      const naturezas = app.findCollectionByNameOrId('naturezas')
      app.delete(naturezas)
    } catch (_) {}

    try {
      const grupos = app.findCollectionByNameOrId('grupos')
      app.delete(grupos)
    } catch (_) {}
  },
)
