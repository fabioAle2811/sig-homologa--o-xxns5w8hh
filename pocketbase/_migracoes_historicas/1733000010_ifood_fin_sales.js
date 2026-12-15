// 1733000010_ifood_fin_sales
//
// Item 2 da prontidão Financial iFood (11/12/2026).
//
// Família SALES do Financial v3 — a venda por pedido, com o detalhamento que
// o questionário de homologação pede: valor bruto (bag + entrega + taxa de
// serviço), benefícios com o CUSTEIO por patrocinador (IFOOD / MERCHANT /
// EXTERNAL / CHAIN), pagamentos (forma, tipo, valor, responsável) e o saldo
// da venda com o billingEntries.
//
// Espelha o padrão da 0209 (ifood_fin_events): coleção criada sem depender
// do array do construtor, campos por col.fields.add, idempotente.
//
// Dedupe: sale_id (o GUID do pedido no iFood).
//
// IMPORTANTE (medido 11/12/2026): a API TEST devolve cobertura PARCIAL —
// declara `total: 2` e entrega 1 venda, e ignora os parâmetros de data.
// É defeito do ambiente, documentado no Blueprint iFood v3. A coleção
// guarda o que a API entrega e marca a cobertura no registro.

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('ifood_fin_sales')
    } catch (_) {
      col = null
    }
    if (!col) {
      col = new Collection({
        name: 'ifood_fin_sales',
        type: 'base',
        listRule: '@request.auth.id != ""',
        viewRule: '@request.auth.id != ""',
        createRule: null,
        updateRule: null,
        deleteRule: null,
      })
      app.save(col)
      col = app.findCollectionByNameOrId('ifood_fin_sales')
    }

    const campos = [
      { name: 'sale_id', type: 'text', required: true, max: 64 },
      { name: 'short_id', type: 'text', max: 16 },
      { name: 'merchant_id', type: 'text', required: true, max: 64 },
      { name: 'merchant_ref_id', type: 'text', max: 64 },
      {
        name: 'filial',
        type: 'select',
        required: true,
        maxSelect: 1,
        values: ['Santo Disco', 'Spazio', 'BSide'],
      },
      { name: 'status', type: 'text', max: 40 },
      { name: 'tipo', type: 'text', max: 40 },
      { name: 'categoria', type: 'text', max: 40 },
      { name: 'canal', type: 'text', max: 40 },
      { name: 'criado_em', type: 'date' },
      { name: 'data_venda', type: 'text', max: 10 },
      // Valores da venda
      { name: 'valor_cesta', type: 'number' },
      { name: 'valor_entrega', type: 'number' },
      { name: 'valor_taxa_servico', type: 'number' },
      { name: 'valor_bruto', type: 'number' },
      // Benefícios e custeio
      { name: 'valor_beneficios', type: 'number' },
      { name: 'beneficio_ifood', type: 'number' },
      { name: 'beneficio_loja', type: 'number' },
      { name: 'beneficio_externo', type: 'number' },
      { name: 'beneficio_chain', type: 'number' },
      // Saldo
      { name: 'saldo_venda', type: 'number' },
      { name: 'comissao', type: 'number' },
      { name: 'taxa_transacao', type: 'number' },
      { name: 'taxa_servico', type: 'number' },
      { name: 'subsidio', type: 'number' },
      // Pagamento
      { name: 'pgto_metodo', type: 'text', max: 60 },
      { name: 'pgto_tipo', type: 'text', max: 40 },
      { name: 'pgto_valor', type: 'number' },
      { name: 'pgto_responsavel', type: 'text', max: 40 },
      // Evidência e controle
      { name: 'bruto', type: 'json', maxSize: 6000 },
      { name: 'cobertura', type: 'text', max: 40 },
      { name: 'lote_id', type: 'text', max: 64 },
      { name: 'ativo', type: 'bool' },
    ]
    for (const f of campos) {
      try {
        col.fields.getByName(f.name)
      } catch (_) {
        col.fields.add(f)
      }
    }

    try {
      col.indexes = {
        idx_ifsale: 'CREATE UNIQUE INDEX idx_ifsale ON ifood_fin_sales (sale_id)',
        idx_ifsale_merchant:
          'CREATE INDEX idx_ifsale_merchant ON ifood_fin_sales (merchant_id, data_venda)',
        idx_ifsale_lote: 'CREATE INDEX idx_ifsale_lote ON ifood_fin_sales (lote_id)',
      }
    } catch (_) {}

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('ifood_fin_sales')
      app.delete(col)
    } catch (_) {}
  },
)
