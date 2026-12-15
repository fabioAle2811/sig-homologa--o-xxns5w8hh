/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('fornecedores')

    // 1. Defensive data migration — idempotent. Re-run the UPDATE so any rows
    //    still holding the removed values ('Funcionário' / 'Sócio') are coerced
    //    back to a still-valid option before we narrow the select. Safe to run
    //    again if a previous migration already did this.
    app
      .db()
      .newQuery(
        "UPDATE fornecedores SET tipo_favorecido = 'Fornecedor' WHERE tipo_favorecido = 'Funcionário' OR tipo_favorecido = 'Sócio'",
      )
      .execute()

    // 2. Replace the field: removeByName + add is the only reliable way to
    //    actually swap a select field's option list (fields.add on an existing
    //    name does not overwrite — that was the bug in 0012).
    col.fields.removeByName('tipo_favorecido')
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
    // Restore the original 5 options.
    const col = app.findCollectionByNameOrId('fornecedores')
    col.fields.removeByName('tipo_favorecido')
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
