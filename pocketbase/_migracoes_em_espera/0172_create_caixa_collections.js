/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0172: Create Caixa module collections and add users.role options
 *
 * 1. Update users collection:
 *    - Update Select field "role": values ['admin', 'financeiro', 'gerente_filial', 'atendente', 'Admin', 'Gestor', 'Estoque'],
 *      optional (required: false).
 *      (Preserves existing uppercase values 'Admin', 'Gestor', 'Estoque' for backward compatibility
 *       while adding new values 'admin', 'financeiro', 'gerente_filial', 'atendente').
 *
 * 2. Create collection "caixas" (Base):
 *    - filial: Select, required, values: ['Santo Disco', 'Spazio', 'BSide']
 *    - data: Date, required
 *    - status: Select, required, values: ['aberto', 'fechado', 'cancelado'], default: 'aberto'
 *    - saldo_inicial: Number, required, default: 0
 *    - operador: Relation to users (_pb_users_auth_), required, maxSelect: 1
 *    - observacao: Text, optional
 *    - created: Autodate (onCreate)
 *    - updated: Autodate (onCreate, onUpdate)
 *    Rules:
 *      Create: @request.auth.id != ''
 *      List:   @request.auth.id != ''
 *      View:   @request.auth.id != ''
 *      Update: @request.auth.id != '' && (operador = @request.auth.id || @request.auth.role = 'admin' || @request.auth.role = 'financeiro' || @request.auth.role = 'gerente_filial' || @request.auth.role = 'Admin')
 *      Delete: null
 *
 * 3. Create collection "movimentacoes_caixa" (Base):
 *    - caixa: Relation to caixas, required, maxSelect: 1
 *    - tipo: Select, required, values: ['pagamento_freelancer', 'pagamento_servico', 'compra_insumo', 'entrada_pedido', 'outra_entrada', 'suprimento_troco', 'sangria', 'transferencia_conta']
 *    - valor: Number, required, min: 0.01
 *    - descricao: Text, required
 *    - data: Date, required
 *    - plano_conta: Relation to plano_contas_itens, optional (required enforced logically for expenses), maxSelect: 1
 *    - fornecedor: Relation to fornecedores, optional, maxSelect: 1
 *    - conta_pagamento: Relation to contas_pagamento, optional, maxSelect: 1
 *    - codigo_pedido: Text, optional
 *    - status: Select, required, values: ['pendente', 'aprovado', 'rejeitado'], default: 'pendente'
 *    - criado_por: Relation to users (_pb_users_auth_), required, maxSelect: 1
 *    - created: Autodate (onCreate)
 *    - updated: Autodate (onCreate, onUpdate)
 *    Rules:
 *      Create: @request.auth.id != ''
 *      List:   @request.auth.id != ''
 *      View:   @request.auth.id != ''
 *      Update: @request.auth.id != '' && (criado_por = @request.auth.id || @request.auth.role = 'admin' || @request.auth.role = 'financeiro' || @request.auth.role = 'gerente_filial' || @request.auth.role = 'Admin')
 *      Delete: null
 *
 * 4. Create collection "contagem_notas" (Base):
 *    - caixa: Relation to caixas, required, maxSelect: 1
 *    - tipo: Select, required, values: ['abertura', 'fechamento']
 *    - denominacao: Select, required, values: ['2', '5', '10', '20', '50', '100', '200']
 *    - quantidade: Number, required, onlyInt: true, min: 0, default: 0
 *    - criado_por: Relation to users (_pb_users_auth_), required, maxSelect: 1
 *    - created: Autodate (onCreate)
 *    - updated: Autodate (onCreate, onUpdate)
 *    Rules:
 *      Create: @request.auth.id != ''
 *      List:   @request.auth.id != ''
 *      View:   @request.auth.id != ''
 *      Update: @request.auth.id != '' && (criado_por = @request.auth.id || @request.auth.role = 'admin' || @request.auth.role = 'financeiro' || @request.auth.role = 'gerente_filial' || @request.auth.role = 'Admin')
 *      Delete: null
 */

migrate(
  (app) => {
    // -------------------------------------------------------------------------
    // 1. UPDATE USERS ROLE FIELD
    // -------------------------------------------------------------------------
    const usersCol = app.findCollectionByNameOrId('_pb_users_auth_')
    const roleField = usersCol.fields.getByName('role')
    if (roleField) {
      usersCol.fields.removeByName('role')
    }
    usersCol.fields.add(
      new SelectField({
        name: 'role',
        required: false,
        values: [
          'admin',
          'financeiro',
          'gerente_filial',
          'atendente',
          'Admin',
          'Gestor',
          'Estoque',
        ],
        maxSelect: 1,
      }),
    )
    app.save(usersCol)

    const usersId = usersCol.id
    const planoContasId = app.findCollectionByNameOrId('plano_contas_itens').id
    const fornecedoresId = app.findCollectionByNameOrId('fornecedores').id
    const contasPagamentoId = app.findCollectionByNameOrId('contas_pagamento').id

    // -------------------------------------------------------------------------
    // 2. CREATE COLLECTION "caixas"
    // -------------------------------------------------------------------------
    const caixas = new Collection({
      name: 'caixas',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule:
        "@request.auth.id != '' && (operador = @request.auth.id || @request.auth.role = 'admin' || @request.auth.role = 'financeiro' || @request.auth.role = 'gerente_filial' || @request.auth.role = 'Admin')",
      deleteRule: null,
      fields: [
        {
          name: 'filial',
          type: 'select',
          required: true,
          values: ['Santo Disco', 'Spazio', 'BSide'],
          maxSelect: 1,
        },
        {
          name: 'data',
          type: 'date',
          required: true,
        },
        {
          name: 'status',
          type: 'select',
          required: true,
          values: ['aberto', 'fechado', 'cancelado'],
          maxSelect: 1,
        },
        {
          name: 'saldo_inicial',
          type: 'number',
          required: true,
        },
        {
          name: 'operador',
          type: 'relation',
          required: true,
          collectionId: usersId,
          maxSelect: 1,
          cascadeDelete: false,
        },
        {
          name: 'observacao',
          type: 'text',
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
      indexes: [
        'CREATE INDEX idx_caixas_filial ON caixas (filial)',
        'CREATE INDEX idx_caixas_data ON caixas (data)',
        'CREATE INDEX idx_caixas_status ON caixas (status)',
        'CREATE INDEX idx_caixas_filial_status ON caixas (filial, status)',
      ],
    })
    app.save(caixas)

    const caixasId = caixas.id

    // -------------------------------------------------------------------------
    // 3. CREATE COLLECTION "movimentacoes_caixa"
    // -------------------------------------------------------------------------
    const movimentacoes = new Collection({
      name: 'movimentacoes_caixa',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule:
        "@request.auth.id != '' && (criado_por = @request.auth.id || @request.auth.role = 'admin' || @request.auth.role = 'financeiro' || @request.auth.role = 'gerente_filial' || @request.auth.role = 'Admin')",
      deleteRule: null,
      fields: [
        {
          name: 'caixa',
          type: 'relation',
          required: true,
          collectionId: caixasId,
          maxSelect: 1,
          cascadeDelete: false,
        },
        {
          name: 'tipo',
          type: 'select',
          required: true,
          values: [
            'pagamento_freelancer',
            'pagamento_servico',
            'compra_insumo',
            'entrada_pedido',
            'outra_entrada',
            'suprimento_troco',
            'sangria',
            'transferencia_conta',
          ],
          maxSelect: 1,
        },
        {
          name: 'valor',
          type: 'number',
          required: true,
          min: 0.01,
        },
        {
          name: 'descricao',
          type: 'text',
          required: true,
        },
        {
          name: 'data',
          type: 'date',
          required: true,
        },
        {
          name: 'plano_conta',
          type: 'relation',
          required: false,
          collectionId: planoContasId,
          maxSelect: 1,
          cascadeDelete: false,
        },
        {
          name: 'fornecedor',
          type: 'relation',
          required: false,
          collectionId: fornecedoresId,
          maxSelect: 1,
          cascadeDelete: false,
        },
        {
          name: 'conta_pagamento',
          type: 'relation',
          required: false,
          collectionId: contasPagamentoId,
          maxSelect: 1,
          cascadeDelete: false,
        },
        {
          name: 'codigo_pedido',
          type: 'text',
          required: false,
        },
        {
          name: 'status',
          type: 'select',
          required: true,
          values: ['pendente', 'aprovado', 'rejeitado'],
          maxSelect: 1,
        },
        {
          name: 'criado_por',
          type: 'relation',
          required: true,
          collectionId: usersId,
          maxSelect: 1,
          cascadeDelete: false,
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
      indexes: [
        'CREATE INDEX idx_mov_caixa_caixa ON movimentacoes_caixa (caixa)',
        'CREATE INDEX idx_mov_caixa_tipo ON movimentacoes_caixa (tipo)',
        'CREATE INDEX idx_mov_caixa_data ON movimentacoes_caixa (data)',
        'CREATE INDEX idx_mov_caixa_status ON movimentacoes_caixa (status)',
      ],
    })
    app.save(movimentacoes)

    // -------------------------------------------------------------------------
    // 4. CREATE COLLECTION "contagem_notas"
    // -------------------------------------------------------------------------
    const contagemNotas = new Collection({
      name: 'contagem_notas',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule:
        "@request.auth.id != '' && (criado_por = @request.auth.id || @request.auth.role = 'admin' || @request.auth.role = 'financeiro' || @request.auth.role = 'gerente_filial' || @request.auth.role = 'Admin')",
      deleteRule: null,
      fields: [
        {
          name: 'caixa',
          type: 'relation',
          required: true,
          collectionId: caixasId,
          maxSelect: 1,
          cascadeDelete: false,
        },
        {
          name: 'tipo',
          type: 'select',
          required: true,
          values: ['abertura', 'fechamento'],
          maxSelect: 1,
        },
        {
          name: 'denominacao',
          type: 'select',
          required: true,
          values: ['2', '5', '10', '20', '50', '100', '200'],
          maxSelect: 1,
        },
        {
          name: 'quantidade',
          type: 'number',
          required: true,
          onlyInt: true,
          min: 0,
        },
        {
          name: 'criado_por',
          type: 'relation',
          required: true,
          collectionId: usersId,
          maxSelect: 1,
          cascadeDelete: false,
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
      indexes: [
        'CREATE INDEX idx_contagem_notas_caixa ON contagem_notas (caixa)',
        'CREATE INDEX idx_contagem_notas_tipo ON contagem_notas (tipo)',
      ],
    })
    app.save(contagemNotas)
  },
  (app) => {
    try {
      const contagemNotas = app.findCollectionByNameOrId('contagem_notas')
      app.delete(contagemNotas)
    } catch (_) {}

    try {
      const movimentacoes = app.findCollectionByNameOrId('movimentacoes_caixa')
      app.delete(movimentacoes)
    } catch (_) {}

    try {
      const caixas = app.findCollectionByNameOrId('caixas')
      app.delete(caixas)
    } catch (_) {}

    try {
      const usersCol = app.findCollectionByNameOrId('_pb_users_auth_')
      const roleField = usersCol.fields.getByName('role')
      if (roleField) {
        usersCol.fields.removeByName('role')
        usersCol.fields.add(
          new SelectField({
            name: 'role',
            required: true,
            values: ['Admin', 'Gestor', 'Estoque'],
            maxSelect: 1,
          }),
        )
        app.save(usersCol)
      }
    } catch (_) {}
  },
)
