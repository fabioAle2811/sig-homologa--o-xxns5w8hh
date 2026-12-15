/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    // 1. Cria a collection Base 'documentos_padrao' com as mesmas regras da 'formas_pgto'
    let col
    try {
      col = app.findCollectionByNameOrId('documentos_padrao')
    } catch (_) {
      col = new Collection({
        name: 'documentos_padrao',
        type: 'base',
        listRule: '@request.auth.id != ""',
        viewRule: '@request.auth.id != ""',
        createRule: '@request.auth.id != ""',
        updateRule: '@request.auth.id != ""',
        deleteRule: '@request.auth.id != ""',
        fields: [
          {
            name: 'nome',
            type: 'text',
            required: true,
          },
          {
            name: 'ativo',
            type: 'bool',
            required: false,
          },
          {
            name: 'ordem',
            type: 'number',
            required: false,
          },
          {
            name: 'created',
            type: 'autodate',
            onCreate: true,
            onUpdate: false,
          },
          {
            name: 'updated',
            type: 'autodate',
            onCreate: true,
            onUpdate: true,
          },
        ],
      })
      app.save(col)
    }

    // 2. Seed dos 5 registros iniciais (Nota Fiscal, Recibo, RPA, Fatura, Holerite)
    const initialRecords = [
      { nome: 'Nota Fiscal', ordem: 1, ativo: true },
      { nome: 'Recibo', ordem: 2, ativo: true },
      { nome: 'RPA', ordem: 3, ativo: true },
      { nome: 'Fatura', ordem: 4, ativo: true },
      { nome: 'Holerite', ordem: 5, ativo: true },
    ]

    const targetCol = app.findCollectionByNameOrId('documentos_padrao')
    for (const item of initialRecords) {
      try {
        app.findFirstRecordByData('documentos_padrao', 'nome', item.nome)
      } catch (_) {
        const record = new Record(targetCol)
        record.set('nome', item.nome)
        record.set('ordem', item.ordem)
        record.set('ativo', item.ativo)
        app.save(record)
      }
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('documentos_padrao')
      app.delete(col)
    } catch (_) {}
  },
)
