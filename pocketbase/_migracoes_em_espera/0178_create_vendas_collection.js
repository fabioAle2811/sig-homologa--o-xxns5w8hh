/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0178: Create collection "vendas" — camada operacional de vendas
 *
 * Granularidade: 1 linha por pagamento (relatório 58 do Mogo) + enriquecimentos
 * do rel 4 (delivery, OrigemDesconto) e da conciliação iFood (displayId).
 * NÃO vai direto pra DRE — a camada contábil (lancamentos) consolida.
 *
 * Campos (fonte Mogo rel 58 / rel 4):
 *  - filial:        Select (Santo Disco / Spazio / BSide) — chave da teia
 *  - data:          Date, required — data do pagamento (emissão)
 *  - numero_pedido: Text — Npedido do Mogo (ex 060923); mesa/comanda têm nº próprio
 *  - id_ped:        Text — id interno Mogo (ex 62855)
 *  - canal:         Select — Mesa / Balcão / Delivery / Comanda (TipoPedido Mogo)
 *  - canal_detalhe: Text — descrição da mesa/comanda ("mesa 17") ou OrigemPedido
 *                     (Mogo Gourmet/WhatsApp/Telefone/iFood...)
 *  - origem_pedido: Number — código OrigemPedido do Mogo (0=próprio, 4=iFood, 7=WhatsApp...)
 *  - modalidade:    Text — TipoPagamento Mogo (IFood Online, Crédito à Vista, PIX...)
 *  - tipo_operacao: Select — Venda / Outras Receitas (refeição equipe, etc.)
 *  - valor:         Number required min 0 — valor do pagamento (rel 58: já líquido do
 *                     desconto iFood quando online)
 *  - desconto:      Number — valor do desconto do pedido (linha própria no Mogo)
 *  - desconto_origem: Select — IFood / Estabelecimento / — (ped.OrigemDesconto)
 *  - cliente:       Text — nome do cliente (Mogo/iFood)
 *  - bandeira:      Text — Visa/MasterCard/Elo... (cartões)
 *  - funcionario:   Text — operador do PDV (func do rel 58)
 *  - turno:         Text — turno do caixa
 *  - caixa:         Text — caixa de registro
 *  - display_id_ifood: Text — código curto iFood (4d) via correlação valor+hora (ou API oficial)
 *  - id_ifood:      Text — GUID completo do pedido iFood
 *  - lote_id:       Text, required — idempotência (vendas-<filial>-<AAAA-MM-DD>)
 *  - validado:      Bool, default false — gate humano ❌/✅ (padrão Mercearia)
 *  - observacao:    Text — notas de validação
 *  - created/updated: autodate
 *
 * RLS: só autenticado (padrão do projeto).
 */

migrate(
  (app) => {
    let exists = false
    try {
      app.findCollectionByNameOrId('vendas')
      exists = true
    } catch (_) {}

    if (exists) return

    const vendas = new Collection({
      name: 'vendas',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: null,
      fields: [
        {
          name: 'filial',
          type: 'select',
          required: true,
          values: ['Santo Disco', 'Spazio', 'BSide'],
          maxSelect: 1,
        },
        { name: 'data', type: 'date', required: true },
        { name: 'numero_pedido', type: 'text', required: false },
        { name: 'id_ped', type: 'text', required: false },
        {
          name: 'canal',
          type: 'select',
          required: true,
          values: ['Mesa', 'Balcão', 'Delivery', 'Comanda'],
          maxSelect: 1,
        },
        { name: 'canal_detalhe', type: 'text', required: false },
        { name: 'origem_pedido', type: 'number', required: false, onlyInt: true },
        { name: 'modalidade', type: 'text', required: false },
        {
          name: 'tipo_operacao',
          type: 'select',
          required: true,
          values: ['Venda', 'Outras Receitas'],
          maxSelect: 1,
        },
        { name: 'valor', type: 'number', required: true, min: 0 },
        { name: 'desconto', type: 'number', required: false, min: 0 },
        {
          name: 'desconto_origem',
          type: 'select',
          required: false,
          values: ['IFood', 'Estabelecimento'],
          maxSelect: 1,
        },
        { name: 'cliente', type: 'text', required: false },
        { name: 'bandeira', type: 'text', required: false },
        { name: 'funcionario', type: 'text', required: false },
        { name: 'turno', type: 'text', required: false },
        { name: 'caixa', type: 'text', required: false },
        { name: 'display_id_ifood', type: 'text', required: false },
        { name: 'id_ifood', type: 'text', required: false },
        { name: 'lote_id', type: 'text', required: true },
        { name: 'validado', type: 'bool', required: false },
        { name: 'observacao', type: 'text', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_vendas_lote_pedido_modalidade ON vendas (lote_id, numero_pedido, modalidade)',
        'CREATE INDEX idx_vendas_filial_data ON vendas (filial, data)',
        'CREATE INDEX idx_vendas_canal ON vendas (canal)',
        'CREATE INDEX idx_vendas_validado ON vendas (validado)',
        'CREATE INDEX idx_vendas_display_id_ifood ON vendas (display_id_ifood)',
      ],
    })
    app.save(vendas)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('vendas')
      app.delete(col)
    } catch (_) {}
  },
)
