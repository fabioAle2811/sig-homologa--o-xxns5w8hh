/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    // CHANGE 5 prerequisite:
    // First check for existing records with tipo_mov = "Gera XML Estoque" and update them to "Gera XML" BEFORE removing the option from the select.
    try {
      app
        .db()
        .newQuery(`
          UPDATE lancamentos
          SET tipo_mov = 'Gera XML'
          WHERE tipo_mov = 'Gera XML Estoque'
        `)
        .execute()
    } catch (_) {}

    // CHANGE 5:
    // Remove third option "Gera XML Estoque" from the tipo_mov select in lancamentos, leaving only "Gera XML" and "Nao Gera XML".
    const lancamentosCol = app.findCollectionByNameOrId('lancamentos')
    const tipoMovField = lancamentosCol.fields.getByName('tipo_mov')
    if (tipoMovField) {
      tipoMovField.values = ['Gera XML', 'Nao Gera XML']
      app.save(lancamentosCol)
    }

    // CHANGE 1:
    // Add 4 new fields to contas_pagamento collection (do NOT remove or modify any existing field; only ADD):
    // - filiais: Relation to the filiais collection, many, not required, no cascade delete
    // - saldo_inicial: Number, not required, default null
    // - data_saldo_inicial: Date, not required
    // - codigo_externo: Text, not required
    const contasPagamentoCol = app.findCollectionByNameOrId('contas_pagamento')
    const filiaisCol = app.findCollectionByNameOrId('filiais')

    if (!contasPagamentoCol.fields.getByName('filiais')) {
      contasPagamentoCol.fields.add(
        new RelationField({
          name: 'filiais',
          collectionId: filiaisCol.id,
          cascadeDelete: false,
          required: false,
          maxSelect: null,
        }),
      )
    }

    if (!contasPagamentoCol.fields.getByName('saldo_inicial')) {
      contasPagamentoCol.fields.add(
        new NumberField({
          name: 'saldo_inicial',
          required: false,
        }),
      )
    }

    if (!contasPagamentoCol.fields.getByName('data_saldo_inicial')) {
      contasPagamentoCol.fields.add(
        new DateField({
          name: 'data_saldo_inicial',
          required: false,
        }),
      )
    }

    if (!contasPagamentoCol.fields.getByName('codigo_externo')) {
      contasPagamentoCol.fields.add(
        new TextField({
          name: 'codigo_externo',
          required: false,
        }),
      )
    }

    app.save(contasPagamentoCol)

    // CHANGE 2:
    // Create new Base collection formas_pgto with fields:
    // - nome: Text, required
    // - cor: Text, required (hex color code)
    // - ordem: Number, required, default 0
    // - bandeira: Select with options "Visa", "Mastercard", "Elo", "Amex", "Hipercard", "Outros", not required
    // - dias_fechamento: Number, not required
    // - contas_compativeis: Relation to contas_pagamento collection, many, not required, no cascade delete
    // - ativo: Bool, required, default true
    // - created: Autodate; updated: Autodate
    // Rules: listRule and viewRule = authenticated users ("@request.auth.id != \"\""); createRule, updateRule, deleteRule = locked (null / admin only).
    let formasPgtoCol
    try {
      formasPgtoCol = app.findCollectionByNameOrId('formas_pgto')
    } catch (_) {
      formasPgtoCol = null
    }

    if (!formasPgtoCol) {
      formasPgtoCol = new Collection({
        name: 'formas_pgto',
        type: 'base',
        listRule: '@request.auth.id != ""',
        viewRule: '@request.auth.id != ""',
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          {
            name: 'nome',
            type: 'text',
            required: true,
          },
          {
            name: 'cor',
            type: 'text',
            required: true,
          },
          {
            name: 'ordem',
            type: 'number',
            required: true,
          },
          {
            name: 'bandeira',
            type: 'select',
            required: false,
            values: ['Visa', 'Mastercard', 'Elo', 'Amex', 'Hipercard', 'Outros'],
            maxSelect: 1,
          },
          {
            name: 'dias_fechamento',
            type: 'number',
            required: false,
          },
          {
            name: 'contas_compativeis',
            type: 'relation',
            collectionId: contasPagamentoCol.id,
            cascadeDelete: false,
            required: false,
            maxSelect: null,
          },
          {
            name: 'ativo',
            type: 'bool',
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
      app.save(formasPgtoCol)
    }
  },
  (app) => {
    // Rollback CHANGE 2
    try {
      const col = app.findCollectionByNameOrId('formas_pgto')
      app.delete(col)
    } catch (_) {}

    // Rollback CHANGE 1
    try {
      const contasCol = app.findCollectionByNameOrId('contas_pagamento')
      const fieldsToRemove = ['filiais', 'saldo_inicial', 'data_saldo_inicial', 'codigo_externo']
      for (const f of fieldsToRemove) {
        if (contasCol.fields.getByName(f)) {
          contasCol.fields.removeByName(f)
        }
      }
      app.save(contasCol)
    } catch (_) {}

    // Rollback CHANGE 5
    try {
      const lancamentosCol = app.findCollectionByNameOrId('lancamentos')
      const tipoMovField = lancamentosCol.fields.getByName('tipo_mov')
      if (tipoMovField) {
        tipoMovField.values = ['Gera XML Estoque', 'Nao Gera XML', 'Gera XML']
        app.save(lancamentosCol)
      }
    } catch (_) {}
  },
)
