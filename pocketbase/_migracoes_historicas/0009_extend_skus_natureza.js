migrate(
  (app) => {
    const skus = app.findCollectionByNameOrId('skus')
    const skusId = skus.id

    // ============================================================
    // STEP 1 — Add the new fields FIRST.
    // The existing "natureza" select still holds its original 4
    // options (Insumo | Revenda | Consumível | Produto) at this
    // point, so the data migration in step 2 can still read the
    // old values and write the new ones without tripping the
    // select constraint.
    // ============================================================

    // sub_natureza — Select, optional, default "Matéria-prima"
    if (!skus.fields.getByName('sub_natureza')) {
      skus.fields.add(
        new SelectField({
          name: 'sub_natureza',
          required: false,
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
    }

    // item_pai — self-referencing Relation, single, optional,
    // cascade-delete disabled.
    if (!skus.fields.getByName('item_pai')) {
      skus.fields.add(
        new RelationField({
          name: 'item_pai',
          collectionId: skusId,
          cascadeDelete: false,
          maxSelect: 1,
        }),
      )
    }

    // fator_derivacao — Number, optional, default 1.0
    if (!skus.fields.getByName('fator_derivacao')) {
      skus.fields.add(new NumberField({ name: 'fator_derivacao', required: false }))
    }

    // Persist the new fields while natureza still allows the old
    // values.
    app.save(skus)

    // ============================================================
    // STEP 2 — Migrate existing data.
    // Done via raw SQL so we can write the NEW natureza values
    // ("Venda", "Produção") which are not yet in the select's
    // allowed list (the constraint is only tightened in step 3).
    // A single UPDATE with CASE evaluates both columns against the
    // ORIGINAL natureza value, so the mapping is order-independent
    // and each row is converted exactly once.
    // ============================================================
    const db = app.db()

    db.newQuery(`
      UPDATE skus SET
        natureza = CASE natureza
          WHEN 'Insumo'    THEN 'Insumo'
          WHEN 'Revenda'   THEN 'Venda'
          WHEN 'Consumível' THEN 'Insumo'
          WHEN 'Produto'   THEN 'Produção'
          ELSE natureza
        END,
        sub_natureza = CASE natureza
          WHEN 'Insumo'    THEN 'Matéria-prima'
          WHEN 'Revenda'   THEN 'Revenda'
          WHEN 'Consumível' THEN 'Consumo interno'
          WHEN 'Produto'   THEN 'Acabado'
          ELSE 'Matéria-prima'
        END
    `).execute()

    // Backfill defaults for any row that still lacks a value
    // (e.g. rows whose natureza was NULL/empty or already a new
    // value before this migration).
    db.newQuery(
      "UPDATE skus SET sub_natureza = 'Matéria-prima' WHERE sub_natureza IS NULL OR sub_natureza = ''",
    ).execute()
    db.newQuery('UPDATE skus SET fator_derivacao = 1.0 WHERE fator_derivacao IS NULL').execute()

    // ============================================================
    // STEP 3 — Tighten the natureza select constraint LAST.
    // Every row now holds one of the 3 allowed values, so the new
    // constraint is safe to apply.
    // ============================================================
    const naturezaField = skus.fields.getByName('natureza')
    naturezaField.values = ['Insumo', 'Produção', 'Venda']
    naturezaField.maxSelect = 1
    app.save(skus)
  },
  (app) => {
    const skus = app.findCollectionByNameOrId('skus')

    // Restore the original natureza options.
    const naturezaField = skus.fields.getByName('natureza')
    naturezaField.values = ['Insumo', 'Revenda', 'Consumível', 'Produto']
    naturezaField.maxSelect = 1

    // Remove the fields added by this migration.
    ;['sub_natureza', 'item_pai', 'fator_derivacao'].forEach((name) => {
      try {
        const f = skus.fields.getByName(name)
        if (f) skus.fields.remove(f)
      } catch (_) {}
    })

    app.save(skus)
  },
)
