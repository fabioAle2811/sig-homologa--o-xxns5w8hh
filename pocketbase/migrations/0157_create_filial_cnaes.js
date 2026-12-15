/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    let col
    try {
      col = app.findCollectionByNameOrId('filial_cnaes')
    } catch (_) {
      const filiaisCol = app.findCollectionByNameOrId('filiais')

      col = new Collection({
        name: 'filial_cnaes',
        type: 'base',
        listRule: '@request.auth.id != ""',
        viewRule: '@request.auth.id != ""',
        createRule: '@request.auth.id != ""',
        updateRule: '@request.auth.id != ""',
        deleteRule: '@request.auth.id != ""',
        fields: [
          {
            name: 'filial',
            type: 'relation',
            required: true,
            collectionId: filiaisCol.id,
            cascadeDelete: true,
            maxSelect: 1,
          },
          {
            name: 'codigo',
            type: 'text',
            required: true,
          },
          {
            name: 'descricao',
            type: 'text',
            required: true,
          },
          {
            name: 'classificacao',
            type: 'select',
            required: true,
            values: ['Primario', 'Secundario', 'Terciario', 'Quarto', 'Quinto', 'Sexto', 'Outros'],
            maxSelect: 1,
          },
          {
            name: 'created',
            type: 'autodate',
            onCreate: true,
            onUpdate: false,
          },
          {
            name: 'updated',
            type: 'autodate',
            onCreate: true,
            onUpdate: true,
          },
        ],
        indexes: [
          'CREATE INDEX idx_filial_cnaes_filial ON filial_cnaes (filial)',
          'CREATE INDEX idx_filial_cnaes_filial_codigo ON filial_cnaes (filial, codigo)',
        ],
      })

      app.save(col)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('filial_cnaes')
      app.delete(col)
    } catch (_) {}
  },
)
