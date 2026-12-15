/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const produtosCol = app.findCollectionByNameOrId('produtos')
    const filiaisCol = app.findCollectionByNameOrId('filiais')

    const existingField = produtosCol.fields.getByName('filiais')
    if (existingField) {
      existingField.maxSelect = 999
    } else {
      produtosCol.fields.add(
        new RelationField({
          name: 'filiais',
          collectionId: filiaisCol.id,
          cascadeDelete: false,
          required: false,
          maxSelect: 999,
        }),
      )
    }

    app.save(produtosCol)

    // Backfill: popular 'filiais' de cada registro existente com o valor atual de 'filial_id' (quando existir)
    const allProdutos = app.findRecordsByFilter('produtos', '1=1', 'created', 0, 0)
    for (const record of allProdutos) {
      const currentFiliais = record.get('filiais')
      let list = []
      if (Array.isArray(currentFiliais)) {
        list = currentFiliais.filter((id) => typeof id === 'string' && id.trim() !== '')
      } else if (typeof currentFiliais === 'string' && currentFiliais.trim() !== '') {
        const trimmed = currentFiliais.trim()
        if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
          try {
            const parsed = JSON.parse(trimmed)
            if (Array.isArray(parsed)) {
              list = parsed.filter((id) => typeof id === 'string' && id.trim() !== '')
            } else {
              list = [trimmed]
            }
          } catch (_) {
            list = [trimmed]
          }
        } else {
          list = [trimmed]
        }
      }

      const filialId = record.getString('filial_id')
      if (filialId && !list.includes(filialId)) {
        list.push(filialId)
      }

      record.set('filiais', list)
      app.save(record)
    }
  },
  (app) => {
    try {
      const produtosCol = app.findCollectionByNameOrId('produtos')
      const existingField = produtosCol.fields.getByName('filiais')
      if (existingField) {
        produtosCol.fields.removeByName('filiais')
        app.save(produtosCol)
      }
    } catch (_) {}
  },
)
