/// <reference path="../pb_data/types.d.ts" />

// Adiciona 'Conta Poupanca' como valor válido do select `tipo` da coleção
// contas_pagamento. O formulário de /cadastros > Contas já oferece a opção
// (e o registro p8kojcnrb7sa2ty foi salvo com ela via POST antes do select
// ser restringido), mas qualquer PATCH enviando o valor era rejeitado com 400.
//
// Regras permanentes: idempotente (segunda execução é no-op) e não altera
// dados de registros existentes — só o schema do select.

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('contas_pagamento')
    const field = col.fields.getByName('tipo')
    if (!field) {
      throw new Error("campo 'tipo' não encontrado em contas_pagamento")
    }
    const values = field.values || []
    if (values.indexOf('Conta Poupanca') === -1) {
      field.values = values.concat(['Conta Poupanca'])
      app.save(col)
    }
  },
  (app) => {
    // down: remove o valor apenas se nenhum registro o utilizar
    try {
      const col = app.findCollectionByNameOrId('contas_pagamento')
      const records = app.findRecordsByFilter(
        'contas_pagamento',
        "tipo = 'Conta Poupanca'",
        '',
        1,
        0,
      )
      if (records.length > 0) {
        return
      }
      const field = col.fields.getByName('tipo')
      if (field) {
        field.values = (field.values || []).filter((v) => v !== 'Conta Poupanca')
        app.save(col)
      }
    } catch (_) {}
  },
)
