migrate(
  (app) => {
    // 1. Create the new "mogo_tabela" collection with identical fields and indexes.
    const mogoTabela = new Collection({
      name: 'mogo_tabela',
      type: 'base',
      listRule: '',
      viewRule: '',
      createRule: '',
      updateRule: '',
      deleteRule: '',
      fields: [
        { name: 'cod_chave', type: 'number' },
        { name: 'chave', type: 'text' },
        { name: 'cod_grupo', type: 'number', required: true },
        { name: 'grupo', type: 'text' },
        { name: 'itens_de', type: 'number' },
        { name: 'itens_ate', type: 'number' },
        { name: 'limite_itens', type: 'number' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_mogo_tabela_cod_grupo ON mogo_tabela (cod_grupo)',
        'CREATE INDEX idx_mogo_tabela_cod_chave ON mogo_tabela (cod_chave)',
      ],
    })
    app.save(mogoTabela)

    // 2. Copy all existing records from "grupos" (preserving id and timestamps).
    if (app.hasTable('grupos')) {
      app
        .db()
        .newQuery(
          `INSERT INTO mogo_tabela (id, cod_chave, chave, cod_grupo, grupo, itens_de, itens_ate, limite_itens, created, updated)
           SELECT id, cod_chave, chave, cod_grupo, grupo, itens_de, itens_ate, limite_itens, created, updated FROM grupos`,
        )
        .execute()
    }

    // 3. Delete the original "grupos" collection.
    try {
      const grupos = app.findCollectionByNameOrId('grupos')
      app.delete(grupos)
    } catch (_) {}
  },
  (app) => {
    // Recreate "grupos" and move data back, then drop "mogo_tabela".
    const grupos = new Collection({
      name: 'grupos',
      type: 'base',
      listRule: '',
      viewRule: '',
      createRule: '',
      updateRule: '',
      deleteRule: '',
      fields: [
        { name: 'cod_chave', type: 'number' },
        { name: 'chave', type: 'text' },
        { name: 'cod_grupo', type: 'number', required: true },
        { name: 'grupo', type: 'text' },
        { name: 'itens_de', type: 'number' },
        { name: 'itens_ate', type: 'number' },
        { name: 'limite_itens', type: 'number' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_grupos_cod_grupo ON grupos (cod_grupo)',
        'CREATE INDEX idx_grupos_cod_chave ON grupos (cod_chave)',
      ],
    })
    app.save(grupos)

    if (app.hasTable('mogo_tabela')) {
      app
        .db()
        .newQuery(
          `INSERT INTO grupos (id, cod_chave, chave, cod_grupo, grupo, itens_de, itens_ate, limite_itens, created, updated)
           SELECT id, cod_chave, chave, cod_grupo, grupo, itens_de, itens_ate, limite_itens, created, updated FROM mogo_tabela`,
        )
        .execute()
    }

    try {
      const mogoTabela = app.findCollectionByNameOrId('mogo_tabela')
      app.delete(mogoTabela)
    } catch (_) {}
  },
)
