migrate(
  (app) => {
    const skus = app.findCollectionByNameOrId('skus')
    const fornecedoresId = app.findCollectionByNameOrId('fornecedores').id

    // --- Text fields ---
    if (!skus.fields.getByName('subgrupo')) {
      skus.fields.add(new TextField({ name: 'subgrupo' }))
    }
    if (!skus.fields.getByName('unidade_compra')) {
      skus.fields.add(new TextField({ name: 'unidade_compra' }))
    }
    if (!skus.fields.getByName('unidade_consumo')) {
      skus.fields.add(new TextField({ name: 'unidade_consumo' }))
    }
    if (!skus.fields.getByName('unidade_contagem')) {
      skus.fields.add(new TextField({ name: 'unidade_contagem' }))
    }
    if (!skus.fields.getByName('marca')) {
      skus.fields.add(new TextField({ name: 'marca' }))
    }

    // --- Select fields (required, with default) ---
    if (!skus.fields.getByName('natureza')) {
      skus.fields.add(
        new SelectField({
          name: 'natureza',
          required: true,
          values: ['Insumo', 'Revenda', 'Consumível', 'Produto'],
          maxSelect: 1,
        }),
      )
    }
    if (!skus.fields.getByName('destino')) {
      skus.fields.add(
        new SelectField({
          name: 'destino',
          required: true,
          values: ['Santo Disco', 'Spazio Santo Disco', 'Ambas', 'BSide'],
          maxSelect: 1,
        }),
      )
    }

    // --- Number fields ---
    if (!skus.fields.getByName('fator_conversao_compra')) {
      skus.fields.add(new NumberField({ name: 'fator_conversao_compra' }))
    }
    if (!skus.fields.getByName('fator_correcao')) {
      skus.fields.add(new NumberField({ name: 'fator_correcao' }))
    }
    if (!skus.fields.getByName('fator_conversao_estoque')) {
      skus.fields.add(new NumberField({ name: 'fator_conversao_estoque' }))
    }
    if (!skus.fields.getByName('fator_transformacao')) {
      skus.fields.add(new NumberField({ name: 'fator_transformacao' }))
    }
    if (!skus.fields.getByName('estoque_minimo')) {
      skus.fields.add(new NumberField({ name: 'estoque_minimo' }))
    }
    if (!skus.fields.getByName('custo')) {
      skus.fields.add(new NumberField({ name: 'custo' }))
    }

    // --- Bool field ---
    if (!skus.fields.getByName('ativo')) {
      skus.fields.add(new BoolField({ name: 'ativo' }))
    }

    // --- Relation field (multi-select) ---
    if (!skus.fields.getByName('fornecedor')) {
      skus.fields.add(
        new RelationField({
          name: 'fornecedor',
          collectionId: fornecedoresId,
          cascadeDelete: false,
          maxSelect: 9999,
        }),
      )
    }

    app.save(skus)

    // Backfill defaults for existing rows so required select fields don't break.
    app
      .db()
      .newQuery("UPDATE skus SET natureza = 'Insumo' WHERE natureza IS NULL OR natureza = ''")
      .execute()
    app
      .db()
      .newQuery("UPDATE skus SET destino = 'Ambas' WHERE destino IS NULL OR destino = ''")
      .execute()
    app.db().newQuery('UPDATE skus SET ativo = 1 WHERE ativo IS NULL').execute()
  },
  (app) => {
    const skus = app.findCollectionByNameOrId('skus')
    const toRemove = [
      'subgrupo',
      'natureza',
      'unidade_compra',
      'unidade_consumo',
      'unidade_contagem',
      'fator_conversao_compra',
      'fator_correcao',
      'fator_conversao_estoque',
      'fator_transformacao',
      'estoque_minimo',
      'custo',
      'destino',
      'marca',
      'ativo',
      'fornecedor',
    ]
    toRemove.forEach((name) => {
      try {
        const f = skus.fields.getByName(name)
        if (f) skus.fields.remove(f)
      } catch (_) {}
    })
    app.save(skus)
  },
)
