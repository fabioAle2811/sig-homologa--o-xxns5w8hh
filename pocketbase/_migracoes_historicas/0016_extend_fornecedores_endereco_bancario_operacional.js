migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('fornecedores')

    // ---- ADDRESS FIELDS (7) ----
    if (!col.fields.getByName('logradouro')) {
      col.fields.add(new TextField({ name: 'logradouro' }))
    }
    if (!col.fields.getByName('numero')) {
      col.fields.add(new TextField({ name: 'numero' }))
    }
    if (!col.fields.getByName('complemento')) {
      col.fields.add(new TextField({ name: 'complemento' }))
    }
    if (!col.fields.getByName('bairro')) {
      col.fields.add(new TextField({ name: 'bairro' }))
    }
    if (!col.fields.getByName('cidade')) {
      col.fields.add(new TextField({ name: 'cidade' }))
    }
    if (!col.fields.getByName('estado')) {
      col.fields.add(new TextField({ name: 'estado' }))
    }
    if (!col.fields.getByName('cep')) {
      col.fields.add(new TextField({ name: 'cep' }))
    }

    // ---- BANKING FIELDS (8) ----
    if (!col.fields.getByName('chave_pix')) {
      col.fields.add(new TextField({ name: 'chave_pix' }))
    }
    if (!col.fields.getByName('tipo_chave_pix')) {
      col.fields.add(
        new SelectField({
          name: 'tipo_chave_pix',
          values: ['CPF', 'CNPJ', 'Email', 'Telefone', 'Aleatória'],
          maxSelect: 1,
        }),
      )
    }
    if (!col.fields.getByName('cod_banco')) {
      col.fields.add(new TextField({ name: 'cod_banco' }))
    }
    if (!col.fields.getByName('banco')) {
      col.fields.add(new TextField({ name: 'banco' }))
    }
    if (!col.fields.getByName('agencia')) {
      col.fields.add(new TextField({ name: 'agencia' }))
    }
    if (!col.fields.getByName('digito_agencia')) {
      col.fields.add(new TextField({ name: 'digito_agencia' }))
    }
    if (!col.fields.getByName('conta')) {
      col.fields.add(new TextField({ name: 'conta' }))
    }
    if (!col.fields.getByName('digito')) {
      col.fields.add(new TextField({ name: 'digito' }))
    }

    // ---- OPERATIONAL FIELDS (4) ----
    if (!col.fields.getByName('registrado_na_empresa')) {
      col.fields.add(new TextField({ name: 'registrado_na_empresa' }))
    }
    if (!col.fields.getByName('codigo_do_funcionario')) {
      col.fields.add(new TextField({ name: 'codigo_do_funcionario' }))
    }
    if (!col.fields.getByName('regra_de_rateio')) {
      col.fields.add(new TextField({ name: 'regra_de_rateio' }))
    }
    if (!col.fields.getByName('observacao')) {
      col.fields.add(new TextField({ name: 'observacao' }))
    }

    app.save(col)

    // ---- TASK 2: Migrate existing data — set all 19 new fields to null/empty ----
    // No existing data is modified; only the newly added (currently unset) fields are nulled.
    app
      .db()
      .newQuery(`
    UPDATE fornecedores
    SET
      logradouro = NULL,
      numero = NULL,
      complemento = NULL,
      bairro = NULL,
      cidade = NULL,
      estado = NULL,
      cep = NULL,
      chave_pix = NULL,
      tipo_chave_pix = NULL,
      cod_banco = NULL,
      banco = NULL,
      agencia = NULL,
      digito_agencia = NULL,
      conta = NULL,
      digito = NULL,
      registrado_na_empresa = NULL,
      codigo_do_funcionario = NULL,
      regra_de_rateio = NULL,
      observacao = NULL
  `)
      .execute()
  },
  (app) => {
    const col = app.findCollectionByNameOrId('fornecedores')

    const fieldsToRemove = [
      'logradouro',
      'numero',
      'complemento',
      'bairro',
      'cidade',
      'estado',
      'cep',
      'chave_pix',
      'tipo_chave_pix',
      'cod_banco',
      'banco',
      'agencia',
      'digito_agencia',
      'conta',
      'digito',
      'registrado_na_empresa',
      'codigo_do_funcionario',
      'regra_de_rateio',
      'observacao',
    ]

    for (const name of fieldsToRemove) {
      const f = col.fields.getByName(name)
      if (f) col.fields.remove(f)
    }

    app.save(col)
  },
)
