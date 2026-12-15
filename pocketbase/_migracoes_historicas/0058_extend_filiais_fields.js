migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('filiais')

    if (!col.fields.getByName('endereco_logradouro')) {
      col.fields.add(
        new TextField({
          name: 'endereco_logradouro',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('endereco_numero')) {
      col.fields.add(
        new TextField({
          name: 'endereco_numero',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('endereco_bairro')) {
      col.fields.add(
        new TextField({
          name: 'endereco_bairro',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('endereco_cidade')) {
      col.fields.add(
        new TextField({
          name: 'endereco_cidade',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('endereco_uf')) {
      col.fields.add(
        new TextField({
          name: 'endereco_uf',
          required: false,
          max: 2,
        }),
      )
    }

    if (!col.fields.getByName('endereco_cep')) {
      col.fields.add(
        new TextField({
          name: 'endereco_cep',
          required: false,
          max: 9,
        }),
      )
    }

    if (!col.fields.getByName('telefone')) {
      col.fields.add(
        new TextField({
          name: 'telefone',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('email')) {
      col.fields.add(
        new EmailField({
          name: 'email',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('cor_identificacao')) {
      col.fields.add(
        new TextField({
          name: 'cor_identificacao',
          required: false,
          max: 7,
        }),
      )
    }

    if (!col.fields.getByName('created')) {
      col.fields.add(
        new AutodateField({
          name: 'created',
          onCreate: true,
          onUpdate: false,
        }),
      )
    }

    if (!col.fields.getByName('updated')) {
      col.fields.add(
        new AutodateField({
          name: 'updated',
          onCreate: true,
          onUpdate: true,
        }),
      )
    }

    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('filiais')

    if (col.fields.getByName('endereco_logradouro')) {
      col.fields.removeByName('endereco_logradouro')
    }
    if (col.fields.getByName('endereco_numero')) {
      col.fields.removeByName('endereco_numero')
    }
    if (col.fields.getByName('endereco_bairro')) {
      col.fields.removeByName('endereco_bairro')
    }
    if (col.fields.getByName('endereco_cidade')) {
      col.fields.removeByName('endereco_cidade')
    }
    if (col.fields.getByName('endereco_uf')) {
      col.fields.removeByName('endereco_uf')
    }
    if (col.fields.getByName('endereco_cep')) {
      col.fields.removeByName('endereco_cep')
    }
    if (col.fields.getByName('telefone')) {
      col.fields.removeByName('telefone')
    }
    if (col.fields.getByName('email')) {
      col.fields.removeByName('email')
    }
    if (col.fields.getByName('cor_identificacao')) {
      col.fields.removeByName('cor_identificacao')
    }

    app.save(col)
  },
)
