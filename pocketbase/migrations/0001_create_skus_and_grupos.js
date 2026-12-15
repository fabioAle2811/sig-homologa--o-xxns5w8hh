migrate(
  (app) => {
    const skusCollection = new Collection({
      name: 'skus',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        { name: 'cod_chave', type: 'number' },
        { name: 'chave', type: 'text' },
        { name: 'cod_grupo', type: 'number' },
        { name: 'grupo', type: 'text' },
        { name: 'codigo', type: 'number', required: true },
        { name: 'item', type: 'text', required: true },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_skus_codigo ON skus (codigo)',
        'CREATE INDEX idx_skus_cod_chave ON skus (cod_chave)',
        'CREATE INDEX idx_skus_cod_grupo ON skus (cod_grupo)',
        'CREATE INDEX idx_skus_grupo ON skus (grupo)',
        'CREATE INDEX idx_skus_item ON skus (item)',
      ],
    })
    app.save(skusCollection)

    const gruposCollection = new Collection({
      name: 'grupos',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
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
    app.save(gruposCollection)
  },
  (app) => {
    try {
      const skus = app.findCollectionByNameOrId('skus')
      app.delete(skus)
    } catch (_) {}
    try {
      const grupos = app.findCollectionByNameOrId('grupos')
      app.delete(grupos)
    } catch (_) {}
  },
)
// homologação: carga inicial em lotes (15/12/2026)
