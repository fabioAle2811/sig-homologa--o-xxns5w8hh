/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const lancamentosCol = app.findCollectionByNameOrId('lancamentos')

    // Preserva todos os valores legados e adiciona as novas formas reais
    // Antigos: Boleto, Crédito, Débito, Dinheiro, PIX, Transferência, Conta Fiado, Credito, Debito, Transferencia, Fiado
    // Novos: "Cartão de Crédito", "Cartão de Débito", "Debito Automatico"
    const existingField = lancamentosCol.fields.getByName('tipo_pgto')
    const currentValues =
      existingField && Array.isArray(existingField.values)
        ? existingField.values.slice()
        : [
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
          ]

    const toAdd = ['Cartão de Crédito', 'Cartão de Débito', 'Debito Automatico']
    for (let i = 0; i < toAdd.length; i++) {
      if (currentValues.indexOf(toAdd[i]) === -1) {
        currentValues.push(toAdd[i])
      }
    }

    if (existingField) {
      existingField.values = currentValues
    } else {
      lancamentosCol.fields.add(
        new SelectField({
          name: 'tipo_pgto',
          required: false,
          values: currentValues,
          maxSelect: 1,
        }),
      )
    }

    app.save(lancamentosCol)
  },
  (app) => {
    try {
      const lancamentosCol = app.findCollectionByNameOrId('lancamentos')
      const existingField = lancamentosCol.fields.getByName('tipo_pgto')
      if (existingField && Array.isArray(existingField.values)) {
        const toRemove = ['Cartão de Crédito', 'Cartão de Débito', 'Debito Automatico']
        existingField.values = existingField.values.filter((val) => toRemove.indexOf(val) === -1)
        app.save(lancamentosCol)
      }
    } catch (_) {}
  },
)
