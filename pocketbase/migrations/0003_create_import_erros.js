migrate(
  (app) => {
    const collection = new Collection({
      name: 'import_erros',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        // Tipo de registro que falhou: "skus" ou "grupos"
        { name: 'tipo', type: 'text', required: true },
        // Motivo do erro em linguagem simples
        { name: 'motivo', type: 'text', required: true },
        // Linha original do arquivo (1-based)
        { name: 'linha', type: 'number' },
        // Nome do arquivo de origem
        { name: 'arquivo', type: 'text' },
        // Dados brutos da linha em JSON (preserva o que veio do CSV/XLSX)
        { name: 'dados', type: 'json', maxSize: 5242880 },
        // Status do erro: "pendente", "corrigido", "descartado"
        { name: 'status', type: 'text', required: true },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_import_erros_status ON import_erros (status)',
        'CREATE INDEX idx_import_erros_tipo ON import_erros (tipo)',
        'CREATE INDEX idx_import_erros_created ON import_erros (created DESC)',
      ],
    })
    app.save(collection)
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('import_erros')
      app.delete(collection)
    } catch (_) {}
  },
)
