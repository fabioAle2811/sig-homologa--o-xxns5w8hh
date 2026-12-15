/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('filiais')

    if (!col.fields.getByName('nome_fantasia')) {
      col.fields.add(
        new TextField({
          name: 'nome_fantasia',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('inscricao_estadual')) {
      col.fields.add(
        new TextField({
          name: 'inscricao_estadual',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('inscricao_municipal')) {
      col.fields.add(
        new TextField({
          name: 'inscricao_municipal',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('data_fundacao')) {
      col.fields.add(
        new DateField({
          name: 'data_fundacao',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('endereco_complemento')) {
      col.fields.add(
        new TextField({
          name: 'endereco_complemento',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('telefone_fixo')) {
      col.fields.add(
        new TextField({
          name: 'telefone_fixo',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('celular')) {
      col.fields.add(
        new TextField({
          name: 'celular',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('whatsapp')) {
      col.fields.add(
        new TextField({
          name: 'whatsapp',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('website')) {
      col.fields.add(
        new TextField({
          name: 'website',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('logo')) {
      col.fields.add(
        new FileField({
          name: 'logo',
          required: false,
          maxSelect: 1,
          maxSize: 2097152, // 2 MB (2 * 1024 * 1024)
          mimeTypes: ['image/png', 'image/jpeg'],
        }),
      )
    }

    if (!col.fields.getByName('observacoes')) {
      col.fields.add(
        new TextField({
          name: 'observacoes',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('grupo_economico')) {
      col.fields.add(
        new TextField({
          name: 'grupo_economico',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('filial_pai')) {
      col.fields.add(
        new RelationField({
          name: 'filial_pai',
          required: false,
          collectionId: col.id,
          cascadeDelete: false,
          maxSelect: 1,
        }),
      )
    }

    if (!col.fields.getByName('status')) {
      col.fields.add(
        new SelectField({
          name: 'status',
          required: false,
          values: ['Ativa', 'Rascunho', 'Inativa'],
          maxSelect: 1,
        }),
      )
    }

    app.save(col)

    // Backfill status from ativa for existing records where status is empty
    const filiais = app.findAllRecords('filiais')
    for (let f of filiais) {
      const currentStatus = f.get('status')
      if (!currentStatus) {
        const isAtiva = f.get('ativa')
        f.set('status', isAtiva === false ? 'Inativa' : 'Ativa')
        app.save(f)
      }
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('filiais')
      const fieldsToRemove = [
        'nome_fantasia',
        'inscricao_estadual',
        'inscricao_municipal',
        'data_fundacao',
        'endereco_complemento',
        'telefone_fixo',
        'celular',
        'whatsapp',
        'website',
        'logo',
        'observacoes',
        'grupo_economico',
        'filial_pai',
        'status',
      ]
      for (let f of fieldsToRemove) {
        if (col.fields.getByName(f)) {
          col.fields.removeByName(f)
        }
      }
      app.save(col)
    } catch (_) {}
  },
)
