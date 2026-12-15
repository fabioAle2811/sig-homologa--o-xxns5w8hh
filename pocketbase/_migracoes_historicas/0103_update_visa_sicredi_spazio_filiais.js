/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    // Atualizar a conta "Visa Sicredi Spazio 4321" (id: 6zme0yqcn8vcgvt) com todas as 4 filiais
    // conforme demonstrado pelo usuário no print ("4 filiais selecionadas")
    try {
      const conta = app.findRecordById('contas_pagamento', '6zme0yqcn8vcgvt')
      const filiaisRecords = app.findRecordsByFilter('filiais', '1=1', 'created', 0, 0)
      const filiaisIds = filiaisRecords.map((f) => f.id)
      conta.set('filiais', filiaisIds)
      app.save(conta)
    } catch (e) {
      console.log('Erro ao atualizar filiais da conta:', e)
    }
  },
  (app) => {
    try {
      const conta = app.findRecordById('contas_pagamento', '6zme0yqcn8vcgvt')
      conta.set('filiais', ['alx0niqww620p6p'])
      app.save(conta)
    } catch (_) {}
  },
)
