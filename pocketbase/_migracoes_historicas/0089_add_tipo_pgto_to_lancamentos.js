/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const lancamentosCol = app.findCollectionByNameOrId('lancamentos')

    // 1. tipo_pgto: Select, optional — options dos tipos de pagamento cadastrados
    // (Boleto, Credito, Debito, Dinheiro, PIX, Transferencia, Conta Fiado)
    if (!lancamentosCol.fields.getByName('tipo_pgto')) {
      lancamentosCol.fields.add(
        new SelectField({
          name: 'tipo_pgto',
          required: false,
          values: [
            'Boleto',
            'Crédito',
            'Débito',
            'Dinheiro',
            'PIX',
            'Transferência',
            'Conta Fiado',
            'Credito',
            'Debito',
            'Transferencia',
            'Fiado',
          ],
          maxSelect: 1,
        }),
      )
    }

    app.save(lancamentosCol)
  },
  (app) => {
    try {
      const lancamentosCol = app.findCollectionByNameOrId('lancamentos')
      if (lancamentosCol.fields.getByName('tipo_pgto')) {
        lancamentosCol.fields.removeByName('tipo_pgto')
      }
      app.save(lancamentosCol)
    } catch (_) {}
  },
)
