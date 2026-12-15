migrate(
  (app) => {
    // 1. Create the new "filiais" collection with all original fields plus the two new ones.
    const filiais = new Collection({
      name: 'filiais',
      type: 'base',
      listRule: '',
      viewRule: '',
      createRule: '',
      updateRule: '',
      deleteRule: '',
      fields: [
        { name: 'nome', type: 'text', required: true },
        {
          name: 'tipo',
          type: 'select',
          required: true,
          values: ['Pizzaria', 'Restaurante', 'Bar', 'Misto'],
          maxSelect: 1,
        },
        { name: 'ativa', type: 'bool' },
        { name: 'razao_social', type: 'text' },
        { name: 'cnpj', type: 'text' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
    })
    app.save(filiais)

    // 2. Copy all existing records from "unidades" (preserving id and timestamps).
    //    razao_social and cnpj are left null for existing records.
    if (app.hasTable('unidades')) {
      app
        .db()
        .newQuery(
          `INSERT INTO filiais (id, nome, tipo, ativa, created, updated)
           SELECT id, nome, tipo, ativa, created, updated FROM unidades`,
        )
        .execute()
    }

    // 3. Delete the original "unidades" collection.
    try {
      const unidades = app.findCollectionByNameOrId('unidades')
      app.delete(unidades)
    } catch (_) {}
  },
  (app) => {
    // Recreate "unidades" (without the new fields) and move data back, then drop "filiais".
    const unidades = new Collection({
      name: 'unidades',
      type: 'base',
      listRule: '',
      viewRule: '',
      createRule: '',
      updateRule: '',
      deleteRule: '',
      fields: [
        { name: 'nome', type: 'text', required: true },
        {
          name: 'tipo',
          type: 'select',
          required: true,
          values: ['Pizzaria', 'Restaurante', 'Bar', 'Misto'],
          maxSelect: 1,
        },
        { name: 'ativa', type: 'bool' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
    })
    app.save(unidades)

    if (app.hasTable('filiais')) {
      app
        .db()
        .newQuery(
          `INSERT INTO unidades (id, nome, tipo, ativa, created, updated)
           SELECT id, nome, tipo, ativa, created, updated FROM filiais`,
        )
        .execute()
    }

    try {
      const filiais = app.findCollectionByNameOrId('filiais')
      app.delete(filiais)
    } catch (_) {}
  },
)
