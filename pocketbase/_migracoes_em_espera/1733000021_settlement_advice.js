// 1733000021_settlement_advice
//
// MODELO DO MERCADO — e o que o SIG já é: NETTING BILATERAL.
//
// O PROBLEMA (12/12/2026, print do Fábio): a conciliação não tinha onde
// dizer que duas obrigações opostas entre as MESMAS empresas foram
// COMPENSADAS e que o que circulou no banco foi só a DIFERENÇA.
// Sem esse registro, o sistema tentava encaixar um movimento de R$ 143,81
// em títulos de R$ 6.856,19 e R$ 7.000,00 — e errava.
//
// A REGRA DO MERCADO (unânime nas fontes lidas; ver MEMORY):
//   • "The settlement advice still needs to identify the R$120.000 and
//     R$85.000 of invoices being discharged."  (Institution)
//   • "Retain the GROSS obligations behind each proposed net amount."
//     (iShieldSoft)
//   • "Netting compresses WHAT MOVES, not WHAT'S RECORDED." (OpenTRMS)
//   • "Link source items, journals, bank movements and remaining
//     balances. A locked audit trail." (Wise)
//
// Traduzido para o nosso caso:
//   Spazio  : paga Mútuo 6.856,19 e recebe Giro 7.000,00 -> líquido +143,81
//   Santo Disco: paga Giro 7.000,00 e recebe Mútuo 6.856,19 -> líquido -143,81
//   Os brutos FICAM registrados; o banco mostra só +143,81 / -143,81.
//
// ESTRUTURA (2 coleções novas + 2 campos de ligação):
//   1. settlements        -> o netting advice (cabeçalho; os 3 valores)
//   2. settlement_itens   -> as obrigações BRUTAS que entram na conta
//   3. lancamentos.settlement_id       -> o título sabe de que compensação é
//   4. movimentos_extrato.settlement_id -> o extrato sabe qual compensação fecha
//
// Não deleta nada, não altera dado de título, é idempotente.

migrate(
  (app) => {
    // IDs das coleções que já existem (não inventar id de coleção nova).
    var colFiliais = app.findCollectionByNameOrId('filiais')
    var colContas = app.findCollectionByNameOrId('contas_pagamento')
    var colLanc = app.findCollectionByNameOrId('lancamentos')
    var colMov = app.findCollectionByNameOrId('movimentos_extrato')
    if (!colFiliais || !colContas || !colLanc || !colMov) {
      throw new Error('[1733000021] coleções-base ausentes: não cria o settlement.')
    }

    // ---------------------------------------------------------------
    // 1) settlements — o CABEÇALHO do netting advice
    // ---------------------------------------------------------------
    var colSettle = null
    try {
      colSettle = app.findCollectionByNameOrId('settlements')
    } catch (eS) {
      colSettle = null
    }

    if (!colSettle) {
      colSettle = new Collection({
        name: 'settlements',
        type: 'base',
        listRule: '@request.auth.id != ""',
        viewRule: '@request.auth.id != ""',
        createRule: '@request.auth.id != ""',
        updateRule: '@request.auth.id != ""',
        deleteRule: '@request.auth.id != ""',
        fields: [
          // A data de VALOR da compensação — o dia em que as posições foram
          // compensadas (não é a data de cada título).
          { name: 'data_compensacao', type: 'date', required: true },
          // Bilateral = 2 empresas; Multilateral = 3+ (posição por entidade).
          {
            name: 'tipo',
            type: 'select',
            required: true,
            maxSelect: 1,
            values: ['Bilateral', 'Multilateral'],
          },
          {
            name: 'modo',
            type: 'select',
            maxSelect: 1,
            values: ['Manual', 'Automatico'],
          },
          // Rascunho -> Aprovado -> Executado -> Reconciliado (ou Cancelado).
          // A separação preparação/aprovação é exigência da fonte (Wise):
          // "Preparation is not the same as posting or release."
          {
            name: 'status',
            type: 'select',
            required: true,
            maxSelect: 1,
            values: ['Rascunho', 'Aprovado', 'Executado', 'Reconciliado', 'Cancelado'],
          },
          // Referência do settlement advice (o documento que foi aprovado).
          { name: 'referencia', type: 'text' },
          // OS TRÊS VALORES — a razão de existir da coleção.
          // Bruto do que SAI e bruto do que ENTRA ficam visíveis; a diferença
          // é o que o banco movimenta. Nenhum dos três é derivado na leitura:
          // ficam gravados, como exige "compresses what moves, not what's
          // recorded".
          { name: 'valor_bruto_pagamentos', type: 'number' },
          { name: 'valor_bruto_recebimentos', type: 'number' },
          { name: 'valor_liquido', type: 'number' },
          { name: 'moeda', type: 'text' },
          // Segregação: quem aprovou e quando (Wise, stage 4).
          {
            name: 'aprovado_por',
            type: 'relation',
            maxSelect: 1,
            collectionId: '_pb_users_auth_',
            cascadeDelete: false,
          },
          { name: 'aprovado_em', type: 'date' },
          // Os movimentos de extrato que fecharam as pernas líquidas.
          // No bilateral de 2 contas são 2 movimentos (um por conta).
          {
            name: 'movimentos',
            type: 'relation',
            maxSelect: 50,
            collectionId: colMov.id,
            cascadeDelete: false,
          },
          { name: 'observacao', type: 'text' },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_settlements_data ON settlements (data_compensacao)',
          'CREATE INDEX idx_settlements_status ON settlements (status)',
        ],
      })
      app.save(colSettle)
      console.log('[1733000021] coleção settlements criada')
    } else {
      console.log('[1733000021] coleção settlements já existe — mantida')
    }

    // ---------------------------------------------------------------
    // 2) settlement_itens — as obrigações BRUTAS que entram na conta
    // ---------------------------------------------------------------
    var colItens = null
    try {
      colItens = app.findCollectionByNameOrId('settlement_itens')
    } catch (eI) {
      colItens = null
    }

    if (!colItens) {
      colItens = new Collection({
        name: 'settlement_itens',
        type: 'base',
        listRule: '@request.auth.id != ""',
        viewRule: '@request.auth.id != ""',
        createRule: '@request.auth.id != ""',
        updateRule: '@request.auth.id != ""',
        deleteRule: '@request.auth.id != ""',
        fields: [
          {
            name: 'settlement',
            type: 'relation',
            required: true,
            maxSelect: 1,
            collectionId: colSettle.id,
            cascadeDelete: true,
          },
          // O título (lançamento) cuja obrigação está sendo compensada.
          {
            name: 'lancamento',
            type: 'relation',
            required: true,
            maxSelect: 1,
            collectionId: colLanc.id,
            cascadeDelete: false,
          },
          {
            name: 'filial',
            type: 'relation',
            maxSelect: 1,
            collectionId: colFiliais.id,
            cascadeDelete: false,
          },
          {
            name: 'conta_pagamento',
            type: 'relation',
            maxSelect: 1,
            collectionId: colContas.id,
            cascadeDelete: false,
          },
          // A DIREÇÃO da obrigação, do ponto de vista do título:
          //   Pagar   = a empresa deve e isso entra como débito na conta
          //   Receber = a empresa é credora e isso entra como crédito
          {
            name: 'posicao',
            type: 'select',
            required: true,
            maxSelect: 1,
            values: ['Pagar', 'Receber'],
          },
          // O valor BRUTO original do título — nunca o líquido. É esse
          // número que precisa sobreviver à compensação.
          { name: 'valor_bruto', type: 'number', required: true },
          { name: 'observacao', type: 'text' },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          // Um título entra no máximo UMA vez na mesma compensação.
          'CREATE UNIQUE INDEX idx_settlement_itens_unico ON settlement_itens (settlement, lancamento)',
          'CREATE INDEX idx_settlement_itens_settlement ON settlement_itens (settlement)',
        ],
      })
      app.save(colItens)
      console.log('[1733000021] coleção settlement_itens criada')
    } else {
      console.log('[1733000021] coleção settlement_itens já existe — mantida')
    }

    // ---------------------------------------------------------------
    // 3) lancamentos.settlement_id — o título sabe de que compensação é
    // ---------------------------------------------------------------
    if (!colLanc.fields.getByName('settlement_id')) {
      colLanc.fields.add(new TextField({ name: 'settlement_id' }))
      app.save(colLanc)
      console.log('[1733000021] lancamentos.settlement_id criado')
    } else {
      console.log('[1733000021] lancamentos.settlement_id já existe')
    }

    // ---------------------------------------------------------------
    // 4) movimentos_extrato.settlement_id — o extrato sabe qual fecha
    // ---------------------------------------------------------------
    if (!colMov.fields.getByName('settlement_id')) {
      colMov.fields.add(new TextField({ name: 'settlement_id' }))
      app.save(colMov)
      console.log('[1733000021] movimentos_extrato.settlement_id criado')
    } else {
      console.log('[1733000021] movimentos_extrato.settlement_id já existe')
    }

    // PÓS-CHECK: as duas coleções têm de existir e os 2 campos também.
    var chkS = app.findCollectionByNameOrId('settlements')
    var chkI = app.findCollectionByNameOrId('settlement_itens')
    var chkL = app.findCollectionByNameOrId('lancamentos')
    var chkM = app.findCollectionByNameOrId('movimentos_extrato')
    if (!chkS || !chkI) throw new Error('[1733000021] pós-check: coleções não existem')
    if (!chkL.fields.getByName('settlement_id')) {
      throw new Error('[1733000021] pós-check: lancamentos.settlement_id ausente')
    }
    if (!chkM.fields.getByName('settlement_id')) {
      throw new Error('[1733000021] pós-check: movimentos_extrato.settlement_id ausente')
    }
    console.log('[1733000021] settlement advice pronto (2 coleções + 2 ligações)')
  },
  (app) => {
    // Rollback: remove as 2 ligações e as 2 coleções. Não toca em dado.
    try {
      var cl = app.findCollectionByNameOrId('lancamentos')
      if (cl && cl.fields.getByName('settlement_id')) {
        cl.fields.removeByName('settlement_id')
        app.save(cl)
      }
    } catch (e1) {
      console.log('[1733000021] down: lancamentos ' + e1)
    }
    try {
      var cm = app.findCollectionByNameOrId('movimentos_extrato')
      if (cm && cm.fields.getByName('settlement_id')) {
        cm.fields.removeByName('settlement_id')
        app.save(cm)
      }
    } catch (e2) {
      console.log('[1733000021] down: movimentos_extrato ' + e2)
    }
    try {
      var ci = app.findCollectionByNameOrId('settlement_itens')
      if (ci) app.delete(ci)
    } catch (e3) {
      console.log('[1733000021] down: settlement_itens ' + e3)
    }
    try {
      var cs = app.findCollectionByNameOrId('settlements')
      if (cs) app.delete(cs)
    } catch (e4) {
      console.log('[1733000021] down: settlements ' + e4)
    }
    console.log('[1733000021] rollback concluído')
  },
)
