/// <reference path="../pb_data/types.d.ts" />
// Adds boolean profile flags + role-specific fields to the "fornecedores"
// collection, backfills the flags from tipo_favorecido, makes tipo_favorecido
// optional, and tightens list/view rules to authenticated-only.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('fornecedores')

    // --- Add new fields (idempotent guards) ---
    if (!col.fields.getByName('isFornecedor')) {
      col.fields.add(new BoolField({ name: 'isFornecedor' }))
    }
    if (!col.fields.getByName('isCliente')) {
      col.fields.add(new BoolField({ name: 'isCliente' }))
    }
    if (!col.fields.getByName('isFuncionario')) {
      col.fields.add(new BoolField({ name: 'isFuncionario' }))
    }
    if (!col.fields.getByName('perfis_display')) {
      col.fields.add(new TextField({ name: 'perfis_display' }))
    }
    if (!col.fields.getByName('prazo_pagamento')) {
      col.fields.add(new NumberField({ name: 'prazo_pagamento' }))
    }
    if (!col.fields.getByName('limite_credito')) {
      col.fields.add(new NumberField({ name: 'limite_credito' }))
    }
    if (!col.fields.getByName('cargo')) {
      col.fields.add(new TextField({ name: 'cargo' }))
    }
    if (!col.fields.getByName('data_admissao')) {
      col.fields.add(new DateField({ name: 'data_admissao' }))
    }
    if (!col.fields.getByName('salario_base')) {
      col.fields.add(new NumberField({ name: 'salario_base' }))
    }
    if (!col.fields.getByName('tipo_vinculo')) {
      col.fields.add(
        new SelectField({
          name: 'tipo_vinculo',
          values: ['CLT', 'PJ', 'Freelancer'],
          maxSelect: 1,
        }),
      )
    }

    // --- Make tipo_favorecido optional (remove required constraint) ---
    // Replace the field keeping the same option list but required=false.
    col.fields.removeByName('tipo_favorecido')
    col.fields.add(
      new SelectField({
        name: 'tipo_favorecido',
        required: false,
        values: ['Fornecedor', 'Cliente', 'Ambos'],
        maxSelect: 1,
      }),
    )

    // --- Tighten list/view rules to authenticated-only ---
    col.listRule = "@request.auth.id != ''"
    col.viewRule = "@request.auth.id != ''"
    // create/update/delete already authenticated — keep them.
    col.createRule = "@request.auth.id != ''"
    col.updateRule = "@request.auth.id != ''"
    col.deleteRule = "@request.auth.id != ''"

    app.save(col)

    // --- Backfill boolean flags from tipo_favorecido ---
    app
      .db()
      .newQuery("UPDATE fornecedores SET isFornecedor = 1 WHERE tipo_favorecido = 'Fornecedor'")
      .execute()
    app
      .db()
      .newQuery("UPDATE fornecedores SET isCliente = 1 WHERE tipo_favorecido = 'Cliente'")
      .execute()
    app
      .db()
      .newQuery(
        "UPDATE fornecedores SET isFornecedor = 1, isCliente = 1 WHERE tipo_favorecido = 'Ambos'",
      )
      .execute()
    // isFuncionario stays false (default) for all existing records.

    // --- Backfill perfis_display for existing records ---
    const records = app.findRecordsByFilter('fornecedores', '1=1', 'nome', 0, 0)
    for (const rec of records) {
      const parts = []
      if (rec.getBool('isFornecedor')) parts.push('Fornecedor')
      if (rec.getBool('isCliente')) parts.push('Cliente')
      if (rec.getBool('isFuncionario')) parts.push('Funcionario')
      const display = parts.length > 0 ? parts.join(', ') : 'Sem perfil'
      rec.set('perfis_display', display)
      app.save(rec)
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('fornecedores')

    // Restore public list/view rules.
    col.listRule = ''
    col.viewRule = ''

    // Restore tipo_favorecido as required.
    col.fields.removeByName('tipo_favorecido')
    col.fields.add(
      new SelectField({
        name: 'tipo_favorecido',
        required: true,
        values: ['Fornecedor', 'Cliente', 'Ambos'],
        maxSelect: 1,
      }),
    )

    // Remove added fields.
    const added = [
      'isFornecedor',
      'isCliente',
      'isFuncionario',
      'perfis_display',
      'prazo_pagamento',
      'limite_credito',
      'cargo',
      'data_admissao',
      'salario_base',
      'tipo_vinculo',
    ]
    for (const name of added) {
      if (col.fields.getByName(name)) {
        col.fields.removeByName(name)
      }
    }

    app.save(col)
  },
)
