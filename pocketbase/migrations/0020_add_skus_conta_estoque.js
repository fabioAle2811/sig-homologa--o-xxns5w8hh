migrate(
  (app) => {
    // Add `conta_estoque` (bool) to the existing `skus` collection.
    //
    // Indicates whether this SKU should participate in stock counts
    // (contagens). Items produced in-house (pizza flavors, juices, etc.)
    // that should NOT be counted can be excluded by setting this to false.
    //
    // The field is optional (NOT required) — PocketBase treats a required
    // bool as "must be true", which would block creating/updating any SKU
    // with conta_estoque = false. Absent values are treated as false by
    // the filter `conta_estoque = true`.
    const col = app.findCollectionByNameOrId('skus')
    if (!col.fields.getByName('conta_estoque')) {
      col.fields.add(new BoolField({ name: 'conta_estoque' }))
    }
    app.save(col)

    // Backfill: set conta_estoque = true for every existing SKU so that
    // current behaviour (all active SKUs are counted) is preserved.
    app
      .db()
      .newQuery(
        'UPDATE skus SET conta_estoque = 1 WHERE conta_estoque IS NULL OR conta_estoque = 0',
      )
      .execute()
  },
  (app) => {
    const col = app.findCollectionByNameOrId('skus')
    const f = col.fields.getByName('conta_estoque')
    if (f) col.fields.remove(f)
    app.save(col)
  },
)
