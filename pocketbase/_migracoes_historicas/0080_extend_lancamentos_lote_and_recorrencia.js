/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const lancamentosCol = app.findCollectionByNameOrId('lancamentos')

    // 1. lote_id: Text, optional
    if (!lancamentosCol.fields.getByName('lote_id')) {
      lancamentosCol.fields.add(
        new TextField({
          name: 'lote_id',
          required: false,
        }),
      )
    }

    // 2. recorrencia: Select, optional — options: "Nao se repete", "Mais de uma vez", "Sempre". Default: "Nao se repete"
    if (!lancamentosCol.fields.getByName('recorrencia')) {
      lancamentosCol.fields.add(
        new SelectField({
          name: 'recorrencia',
          required: false,
          values: ['Nao se repete', 'Mais de uma vez', 'Sempre'],
          maxSelect: 1,
        }),
      )
    }

    // 3. num_parcelas: Number, optional
    if (!lancamentosCol.fields.getByName('num_parcelas')) {
      lancamentosCol.fields.add(
        new NumberField({
          name: 'num_parcelas',
          required: false,
        }),
      )
    }

    // 4. parcela_atual: Number, optional
    if (!lancamentosCol.fields.getByName('parcela_atual')) {
      lancamentosCol.fields.add(
        new NumberField({
          name: 'parcela_atual',
          required: false,
        }),
      )
    }

    // Índice em lote_id para performance de busca / agrupamento por lote
    lancamentosCol.addIndex('idx_lancamentos_lote_id', false, 'lote_id', '')

    app.save(lancamentosCol)

    // Atualizar default de recorrencia em registros existentes
    app
      .db()
      .newQuery(`
        UPDATE lancamentos
        SET recorrencia = 'Nao se repete'
        WHERE recorrencia IS NULL OR recorrencia = ''
      `)
      .execute()
  },
  (app) => {
    try {
      const lancamentosCol = app.findCollectionByNameOrId('lancamentos')
      lancamentosCol.removeIndex('idx_lancamentos_lote_id')

      const fieldsToRemove = ['lote_id', 'recorrencia', 'num_parcelas', 'parcela_atual']
      for (const field of fieldsToRemove) {
        if (lancamentosCol.fields.getByName(field)) {
          lancamentosCol.fields.removeByName(field)
        }
      }

      app.save(lancamentosCol)
    } catch (_) {}
  },
)
