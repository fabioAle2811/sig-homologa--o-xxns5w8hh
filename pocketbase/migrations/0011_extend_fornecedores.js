// Extends the "fornecedores" collection with legal/financial metadata fields:
// - Pessoa Física/Jurídica classification (tipo_pessoa)
// - Favorecido classification (tipo_favorecido): supplier, client, employee, partner...
// - External integration ID (codigo_externo) for Mogo/F360
// - Tax registrations (inscricao_estadual, inscricao_municipal)
// - Contact email + chart-of-accounts tagging (plano_contas_padrao, planos_contas)
// - Default document type and payment method
//
// Existing fields (id, nome, cnpj, tempo_entrega_medio, categoria_principal,
// contato, ativo, created, updated) are left untouched.
//
// Backfill: every existing record gets tipo_pessoa = "PJ" and
// tipo_favorecido = "Fornecedor" (both are required selects with no DB-level
// default, so existing rows must be populated before they can be saved again).
// All other new fields are left null/empty.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('fornecedores')

    // --- Text fields ---
    if (!col.fields.getByName('razao_social')) {
      col.fields.add(new TextField({ name: 'razao_social' }))
    }
    if (!col.fields.getByName('codigo_externo')) {
      col.fields.add(new TextField({ name: 'codigo_externo' }))
    }
    if (!col.fields.getByName('inscricao_estadual')) {
      col.fields.add(new TextField({ name: 'inscricao_estadual' }))
    }
    if (!col.fields.getByName('inscricao_municipal')) {
      col.fields.add(new TextField({ name: 'inscricao_municipal' }))
    }
    if (!col.fields.getByName('email')) {
      col.fields.add(new EmailField({ name: 'email' }))
    }
    if (!col.fields.getByName('plano_contas_padrao')) {
      col.fields.add(new TextField({ name: 'plano_contas_padrao' }))
    }

    // --- Select fields (required, single-value) ---
    if (!col.fields.getByName('tipo_pessoa')) {
      col.fields.add(
        new SelectField({
          name: 'tipo_pessoa',
          required: true,
          values: ['PF', 'PJ'],
          maxSelect: 1,
        }),
      )
    }
    if (!col.fields.getByName('tipo_favorecido')) {
      col.fields.add(
        new SelectField({
          name: 'tipo_favorecido',
          required: true,
          values: ['Fornecedor', 'Cliente', 'Ambos', 'Funcionário', 'Sócio'],
          maxSelect: 1,
        }),
      )
    }

    // --- Select fields (optional, single-value) ---
    if (!col.fields.getByName('documento_padrao')) {
      col.fields.add(
        new SelectField({
          name: 'documento_padrao',
          values: ['Nota Fiscal', 'Recibo', 'RPA', 'Fatura', 'Holerite'],
          maxSelect: 1,
        }),
      )
    }
    if (!col.fields.getByName('meio_pagamento_padrao')) {
      col.fields.add(
        new SelectField({
          name: 'meio_pagamento_padrao',
          values: ['PIX', 'Boleto', 'Cartão de Crédito/Débito', 'Transferência', 'Dinheiro'],
          maxSelect: 1,
        }),
      )
    }

    // --- JSON field (multi-tag array of chart of accounts categories) ---
    if (!col.fields.getByName('planos_contas')) {
      col.fields.add(new JSONField({ name: 'planos_contas' }))
    }

    app.save(col)

    // Backfill required select fields on existing rows so they hold valid
    // values and can be saved again. All other new fields stay null/empty.
    app
      .db()
      .newQuery(
        "UPDATE fornecedores SET tipo_pessoa = 'PJ' WHERE tipo_pessoa IS NULL OR tipo_pessoa = ''",
      )
      .execute()
    app
      .db()
      .newQuery(
        "UPDATE fornecedores SET tipo_favorecido = 'Fornecedor' WHERE tipo_favorecido IS NULL OR tipo_favorecido = ''",
      )
      .execute()
  },
  (app) => {
    const col = app.findCollectionByNameOrId('fornecedores')
    const toRemove = [
      'razao_social',
      'tipo_pessoa',
      'tipo_favorecido',
      'codigo_externo',
      'inscricao_estadual',
      'inscricao_municipal',
      'email',
      'plano_contas_padrao',
      'documento_padrao',
      'meio_pagamento_padrao',
      'planos_contas',
    ]
    toRemove.forEach((name) => {
      try {
        const f = col.fields.getByName(name)
        if (f) col.fields.remove(f)
      } catch (_) {}
    })
    app.save(col)
  },
)
