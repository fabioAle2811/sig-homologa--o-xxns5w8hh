// Narrows the "tipo_favorecido" select on the "fornecedores" collection from
// 5 options (Fornecedor, Cliente, Ambos, Funcionário, Sócio) to 3
// (Fornecedor, Cliente, Ambos). The field stays required, single-value.
//
// Data migration: existing rows whose tipo_favorecido is "Funcionário" or
// "Sócio" are reclassified to "Fornecedor" (a retained option) so they still
// satisfy the new select constraint. These records can be re-tagged by the
// user via the Planos de Contas tags afterwards.
migrate(
  (app) => {
    // 1. Reclassify existing rows that hold an option we are about to remove,
    //    before the schema change leaves them invalid.
    app
      .db()
      .newQuery(
        "UPDATE fornecedores SET tipo_favorecido = 'Fornecedor' " +
          "WHERE tipo_favorecido = 'Funcionário' OR tipo_favorecido = 'Sócio'",
      )
      .execute()

    // 2. Replace the select field constraint. Per the PocketBase JSVM, `add`
    //    on FieldsList REPLACES an existing field with the same name, so this
    //    updates the allowed-values constraint in place (the underlying SQLite
    //    column and existing data are preserved).
    const col = app.findCollectionByNameOrId('fornecedores')
    col.fields.add(
      new SelectField({
        name: 'tipo_favorecido',
        required: true,
        values: ['Fornecedor', 'Cliente', 'Ambos'],
        maxSelect: 1,
      }),
    )
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('fornecedores')
    col.fields.add(
      new SelectField({
        name: 'tipo_favorecido',
        required: true,
        values: ['Fornecedor', 'Cliente', 'Ambos', 'Funcionário', 'Sócio'],
        maxSelect: 1,
      }),
    )
    app.save(col)
  },
)
