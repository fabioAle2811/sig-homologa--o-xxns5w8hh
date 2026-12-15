/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const authRule = "@request.auth.id != ''"

    // 1. Criar coleção "conferentes"
    const conferentesCol = new Collection({
      name: 'conferentes',
      type: 'base',
      listRule: authRule,
      viewRule: authRule,
      createRule: authRule,
      updateRule: authRule,
      deleteRule: authRule,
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
    app.save(conferentesCol)

    // 2. Criar coleção "contas_pagamento"
    const contasPagamentoCol = new Collection({
      name: 'contas_pagamento',
      type: 'base',
      listRule: authRule,
      viewRule: authRule,
      createRule: authRule,
      updateRule: authRule,
      deleteRule: authRule,
      fields: [
        {
          name: 'nome',
          type: 'text',
          required: true,
        },
        {
          name: 'tipo',
          type: 'select',
          required: true,
          values: ['Conta Corrente', 'Cartao Credito', 'Cartao Debito', 'PIX', 'Dinheiro'],
          maxSelect: 1,
        },
        {
          name: 'banco',
          type: 'text',
          required: false,
        },
        {
          name: 'agencia',
          type: 'text',
          required: false,
        },
        {
          name: 'conta',
          type: 'text',
          required: false,
        },
        {
          name: 'limite',
          type: 'number',
          required: false,
        },
        {
          name: 'dia_vencimento',
          type: 'number',
          required: false,
        },
        {
          name: 'dia_fechamento',
          type: 'number',
          required: false,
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
    app.save(contasPagamentoCol)

    // 3. Obter IDs das coleções relacionadas necessárias para os campos em lancamentos
    const fornecedoresCol = app.findCollectionByNameOrId('fornecedores')
    const savedContasPagamentoCol = app.findCollectionByNameOrId('contas_pagamento')
    const unidadesMedidaCol = app.findCollectionByNameOrId('unidades_medida')
    const savedConferentesCol = app.findCollectionByNameOrId('conferentes')

    // 4. Estender a coleção "lancamentos" com os 13 novos campos
    const lancamentosCol = app.findCollectionByNameOrId('lancamentos')

    // 1) vencimento: Date, optional
    if (!lancamentosCol.fields.getByName('vencimento')) {
      lancamentosCol.fields.add(
        new DateField({
          name: 'vencimento',
          required: false,
        }),
      )
    }

    // 2) tipo_mov: Select, optional — options: "Gera XML Estoque", "Nao Gera XML". Default: "Nao Gera XML"
    if (!lancamentosCol.fields.getByName('tipo_mov')) {
      lancamentosCol.fields.add(
        new SelectField({
          name: 'tipo_mov',
          required: false,
          values: ['Gera XML Estoque', 'Nao Gera XML'],
          maxSelect: 1,
        }),
      )
    }

    // 3) favorecido: Relation → fornecedores, single (cascade off / on-delete set null), optional
    if (!lancamentosCol.fields.getByName('favorecido')) {
      lancamentosCol.fields.add(
        new RelationField({
          name: 'favorecido',
          collectionId: fornecedoresCol.id,
          cascadeDelete: false,
          required: false,
          maxSelect: 1,
        }),
      )
    }

    // 4) conta_pagamento: Relation → contas_pagamento, single, optional
    if (!lancamentosCol.fields.getByName('conta_pagamento')) {
      lancamentosCol.fields.add(
        new RelationField({
          name: 'conta_pagamento',
          collectionId: savedContasPagamentoCol.id,
          cascadeDelete: false,
          required: false,
          maxSelect: 1,
        }),
      )
    }

    // 5) unidade_medida: Relation → unidades_medida, single, optional
    if (!lancamentosCol.fields.getByName('unidade_medida')) {
      lancamentosCol.fields.add(
        new RelationField({
          name: 'unidade_medida',
          collectionId: unidadesMedidaCol.id,
          cascadeDelete: false,
          required: false,
          maxSelect: 1,
        }),
      )
    }

    // 6) qtd: Number, optional
    if (!lancamentosCol.fields.getByName('qtd')) {
      lancamentosCol.fields.add(
        new NumberField({
          name: 'qtd',
          required: false,
        }),
      )
    }

    // 7) peso_total: Number, optional
    if (!lancamentosCol.fields.getByName('peso_total')) {
      lancamentosCol.fields.add(
        new NumberField({
          name: 'peso_total',
          required: false,
        }),
      )
    }

    // 8) valor_unit: Number, optional
    if (!lancamentosCol.fields.getByName('valor_unit')) {
      lancamentosCol.fields.add(
        new NumberField({
          name: 'valor_unit',
          required: false,
        }),
      )
    }

    // 9) valor_peso_kg: Number, optional
    if (!lancamentosCol.fields.getByName('valor_peso_kg')) {
      lancamentosCol.fields.add(
        new NumberField({
          name: 'valor_peso_kg',
          required: false,
        }),
      )
    }

    // 10) destino: Select, optional — options: "Santo Disco", "Spazio", "BSide". Default: "Santo Disco"
    if (!lancamentosCol.fields.getByName('destino')) {
      lancamentosCol.fields.add(
        new SelectField({
          name: 'destino',
          required: false,
          values: ['Santo Disco', 'Spazio', 'BSide'],
          maxSelect: 1,
        }),
      )
    }

    // 11) transf_mogo: Select, optional — options: "Pendente", "Confirmado", "Erro". Default: "Pendente"
    if (!lancamentosCol.fields.getByName('transf_mogo')) {
      lancamentosCol.fields.add(
        new SelectField({
          name: 'transf_mogo',
          required: false,
          values: ['Pendente', 'Confirmado', 'Erro'],
          maxSelect: 1,
        }),
      )
    }

    // 12) nf_assinada: Bool, optional, default false
    if (!lancamentosCol.fields.getByName('nf_assinada')) {
      lancamentosCol.fields.add(
        new BoolField({
          name: 'nf_assinada',
          required: false,
        }),
      )
    }

    // 13) conferente_id: Relation → conferentes, single, optional
    if (!lancamentosCol.fields.getByName('conferente_id')) {
      lancamentosCol.fields.add(
        new RelationField({
          name: 'conferente_id',
          collectionId: savedConferentesCol.id,
          cascadeDelete: false,
          required: false,
          maxSelect: 1,
        }),
      )
    }

    // Índices de performance em lancamentos (não-únicos)
    lancamentosCol.addIndex('idx_lancamentos_vencimento', false, 'vencimento', '')
    lancamentosCol.addIndex('idx_lancamentos_favorecido', false, 'favorecido', '')

    app.save(lancamentosCol)

    // Atualizar defaults em registros existentes se houver
    app
      .db()
      .newQuery(`
        UPDATE lancamentos
        SET tipo_mov = 'Nao Gera XML'
        WHERE tipo_mov IS NULL OR tipo_mov = ''
      `)
      .execute()

    app
      .db()
      .newQuery(`
        UPDATE lancamentos
        SET destino = 'Santo Disco'
        WHERE destino IS NULL OR destino = ''
      `)
      .execute()

    app
      .db()
      .newQuery(`
        UPDATE lancamentos
        SET transf_mogo = 'Pendente'
        WHERE transf_mogo IS NULL OR transf_mogo = ''
      `)
      .execute()

    app
      .db()
      .newQuery(`
        UPDATE lancamentos
        SET nf_assinada = 0
        WHERE nf_assinada IS NULL
      `)
      .execute()
  },
  (app) => {
    // Reverter lancamentos
    try {
      const lancamentosCol = app.findCollectionByNameOrId('lancamentos')
      lancamentosCol.removeIndex('idx_lancamentos_vencimento')
      lancamentosCol.removeIndex('idx_lancamentos_favorecido')

      const fieldsToRemove = [
        'vencimento',
        'tipo_mov',
        'favorecido',
        'conta_pagamento',
        'unidade_medida',
        'qtd',
        'peso_total',
        'valor_unit',
        'valor_peso_kg',
        'destino',
        'transf_mogo',
        'nf_assinada',
        'conferente_id',
      ]

      for (const field of fieldsToRemove) {
        if (lancamentosCol.fields.getByName(field)) {
          lancamentosCol.fields.removeByName(field)
        }
      }

      app.save(lancamentosCol)
    } catch (_) {}

    // Remover coleção contas_pagamento
    try {
      const contasPagamentoCol = app.findCollectionByNameOrId('contas_pagamento')
      app.delete(contasPagamentoCol)
    } catch (_) {}

    // Remover coleção conferentes
    try {
      const conferentesCol = app.findCollectionByNameOrId('conferentes')
      app.delete(conferentesCol)
    } catch (_) {}
  },
)
