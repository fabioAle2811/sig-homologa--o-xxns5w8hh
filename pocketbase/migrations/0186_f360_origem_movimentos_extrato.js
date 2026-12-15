/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0186: Suporte à integração de extrato bancário via API do F360.
 *
 * 1. Estende o campo select `origem` da coleção `movimentos_extrato` com a
 *    opção 'F360' (mantendo OFX, CSV e XLSX).
 * 2. Adiciona o campo texto `f360_status` — espelha o status da conciliação
 *    feita pelo F360 (ex.: 'Conciliado', 'Nao Conciliado') como informação
 *    de apoio; a conciliação do SIGGSD continua independente.
 *
 * Idempotente: só aplica o que ainda não existir.
 */

migrate(
  (app) => {
    let col
    try {
      col = app.findCollectionByNameOrId('movimentos_extrato')
    } catch (_) {
      return
    }

    // 1. Estender select origem com 'F360'
    const origemField = col.fields.getByName('origem')
    if (origemField && Array.isArray(origemField.values)) {
      if (origemField.values.indexOf('F360') === -1) {
        origemField.values.push('F360')
      }
    } else {
      col.fields.add(
        new SelectField({
          name: 'origem',
          required: false,
          values: ['OFX', 'CSV', 'XLSX', 'F360'],
          maxSelect: 1,
        }),
      )
    }

    // 2. Campo f360_status
    if (!col.fields.getByName('f360_status')) {
      col.fields.add(
        new TextField({
          name: 'f360_status',
          required: false,
        }),
      )
    }

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('movimentos_extrato')
      const origemField = col.fields.getByName('origem')
      if (origemField && Array.isArray(origemField.values)) {
        origemField.values = origemField.values.filter((v) => v !== 'F360')
      }
      if (col.fields.getByName('f360_status')) {
        col.fields.removeByName('f360_status')
      }
      app.save(col)
    } catch (_) {}
  },
)
