/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')

    if (!col.fields.getByName('valor_liquidacao')) {
      col.fields.add(
        new NumberField({
          name: 'valor_liquidacao',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('multa')) {
      col.fields.add(
        new NumberField({
          name: 'multa',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('juros')) {
      col.fields.add(
        new NumberField({
          name: 'juros',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('outras_taxas')) {
      col.fields.add(
        new NumberField({
          name: 'outras_taxas',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('desconto')) {
      col.fields.add(
        new NumberField({
          name: 'desconto',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('liquidacao_id')) {
      col.fields.add(
        new TextField({
          name: 'liquidacao_id',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('tipo_origem')) {
      col.fields.add(
        new SelectField({
          name: 'tipo_origem',
          required: false,
          values: ['lancamento', 'ajuste_liquidacao'],
          maxSelect: 1,
        }),
      )
    }

    col.addIndex('idx_lancamentos_liquidacao_id', false, 'liquidacao_id', '')

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('lancamentos')
      col.removeIndex('idx_lancamentos_liquidacao_id')
      if (col.fields.getByName('valor_liquidacao')) {
        col.fields.removeByName('valor_liquidacao')
      }
      if (col.fields.getByName('multa')) {
        col.fields.removeByName('multa')
      }
      if (col.fields.getByName('juros')) {
        col.fields.removeByName('juros')
      }
      if (col.fields.getByName('outras_taxas')) {
        col.fields.removeByName('outras_taxas')
      }
      if (col.fields.getByName('desconto')) {
        col.fields.removeByName('desconto')
      }
      if (col.fields.getByName('liquidacao_id')) {
        col.fields.removeByName('liquidacao_id')
      }
      if (col.fields.getByName('tipo_origem')) {
        col.fields.removeByName('tipo_origem')
      }
      app.save(col)
    } catch (_) {}
  },
)
