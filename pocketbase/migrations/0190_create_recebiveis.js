/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0190: Create collection "recebiveis" — Conciliação de Vendas (Nível 2)
 *
 * 1 linha por PARCELA de cartão/voucher/iFood vinda do F360
 * (ParcelasDeCartoesPublicAPI/ListarParcelasDeCartoes, tipoDatas=venda).
 * É o "box direito" do funil: o que a operadora/adquirente vai pagar.
 * O match contra as vendas (Mogo) usa NumeroPedido (cupom PDV) quando existir,
 * senão NSU, senão valor+modalidade+janela hh:mm.
 *
 * Campos (fonte F360):
 *  - parcela_id_f360: Text required UNIQUE — idempotência do pull
 *  - filial:          Select — resolvida pelo CNPJ da empresa no F360
 *  - registro:        Text — "Parcela de Cartão" / "Parcela de título"
 *  - tipo:            Text — Receita/Despesa
 *  - adquirente:      Text — Sicredi/Celer/iFood/voucher...
 *  - bandeira:        Text — Visa/Maestro/Elo...
 *  - modalidade:      Text — Débito/Crédito à vista/PIX/iFood...
 *  - nsu:             Text — primeiro NSU do array Vendas
 *  - cod_autorizacao: Text
 *  - numero_pedido_pdv: Text — cupom PDV do Mogo (DadosDoCartao.NumeroPedido)
 *  - total_parcelas:  Number — TotalDeParcelas
 *  - numero_parcela:  Text — Numero
 *  - data_venda:      Date — DadosDoCartao.DataDaVenda
 *  - data_apresentacao: Date
 *  - vencimento:      Date required
 *  - liquidacao:      Date
 *  - valor_bruto / valor_liquido / taxa: Number
 *  - pct_taxa_acordo / pct_taxa_realizado: Number (ApuracaoTaxas)
 *  - conta_f360:      Text — conta de crédito (Sicredi Spazio 37232-8)
 *  - empresa_cnpj:    Text — CNPJ da empresa no F360
 *  - status_f360:     Text — "Conciliados com PDV/TEF" etc.
 *  - conciliada_com_extrato: Bool — já conciliada no F360
 *  - conciliada_com_pdv:     Bool
 *  - match_venda_id:  Text — id da venda do SIG casada (preenchido pelo matcher)
 *  - match_metodo:    Select — cupom / nsu / valor_hora / manual / nenhum
 *  - match_score:     Number — confiança 0..1 (agente/regra)
 *  - bruto_json:      JSON — payload original da parcela
 *  - lote_id:         Text required — lote do pull (f360-rec-<data>)
 *  - created/updated: autodate
 *
 * RLS: só autenticado (padrão do projeto).
 */

migrate(
  (app) => {
    let exists = false
    try {
      app.findCollectionByNameOrId('recebiveis')
      exists = true
    } catch (_) {}

    if (exists) return

    const rec = new Collection({
      name: 'recebiveis',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: null,
      fields: [
        { name: 'parcela_id_f360', type: 'text', required: true },
        {
          name: 'filial',
          type: 'select',
          required: true,
          values: ['Santo Disco', 'Spazio', 'BSide'],
          maxSelect: 1,
        },
        { name: 'registro', type: 'text', required: false },
        { name: 'tipo', type: 'text', required: false },
        { name: 'adquirente', type: 'text', required: false },
        { name: 'bandeira', type: 'text', required: false },
        { name: 'modalidade', type: 'text', required: false },
        { name: 'nsu', type: 'text', required: false },
        { name: 'cod_autorizacao', type: 'text', required: false },
        { name: 'numero_pedido_pdv', type: 'text', required: false },
        { name: 'total_parcelas', type: 'number', required: false, onlyInt: true },
        { name: 'numero_parcela', type: 'text', required: false },
        { name: 'data_venda', type: 'date', required: false },
        { name: 'data_apresentacao', type: 'date', required: false },
        { name: 'vencimento', type: 'date', required: true },
        { name: 'liquidacao', type: 'date', required: false },
        { name: 'valor_bruto', type: 'number', required: false, min: 0 },
        { name: 'valor_liquido', type: 'number', required: false, min: 0 },
        { name: 'taxa', type: 'number', required: false, min: 0 },
        { name: 'pct_taxa_acordo', type: 'number', required: false },
        { name: 'pct_taxa_realizado', type: 'number', required: false },
        { name: 'conta_f360', type: 'text', required: false },
        { name: 'empresa_cnpj', type: 'text', required: false },
        { name: 'status_f360', type: 'text', required: false },
        { name: 'conciliada_com_extrato', type: 'bool', required: false },
        { name: 'conciliada_com_pdv', type: 'bool', required: false },
        { name: 'match_venda_id', type: 'text', required: false },
        {
          name: 'match_metodo',
          type: 'select',
          required: false,
          values: ['cupom', 'nsu', 'valor_hora', 'manual', 'nenhum'],
          maxSelect: 1,
        },
        { name: 'match_score', type: 'number', required: false },
        { name: 'bruto_json', type: 'json', required: false, maxSize: 2000000 },
        { name: 'lote_id', type: 'text', required: true },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_recebiveis_parcela_f360 ON recebiveis (parcela_id_f360)',
        'CREATE INDEX idx_recebiveis_filial_venc ON recebiveis (filial, vencimento)',
        'CREATE INDEX idx_recebiveis_cupom ON recebiveis (numero_pedido_pdv)',
        'CREATE INDEX idx_recebiveis_nsu ON recebiveis (nsu)',
        'CREATE INDEX idx_recebiveis_match ON recebiveis (match_metodo)',
      ],
    })
    app.save(rec)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('recebiveis')
      app.delete(col)
    } catch (_) {}
  },
)
