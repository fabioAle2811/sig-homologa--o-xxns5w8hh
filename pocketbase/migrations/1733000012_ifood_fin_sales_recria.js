// 1733000012_ifood_fin_sales_recria
//
// Terceira tentativa da coleção ifood_fin_sales (11/12/2026).
//
// O que falhou antes:
//   - 1733000010: `col.fields.add({objeto plano})` — não cria o campo, não
//     dá erro, a coleção fica só com `id`.
//   - 1733000011: `col.fields.add(new TextField({...}))` num collection já
//     salvo — também não persistiu (coleção seguiu com um único campo `id`).
//
// O caminho que o guia de migrações declara seguro para objetos planos é o
// array `fields` do construtor `new Collection({...})`. Como a coleção está
// VAZIA (o único registro é lixo de schema incompleto, sem sale_id), apagar e
// recriar não perde dado nenhum.
//
// Verificado 11/12: get_collection_details mostrava apenas o campo `id`.

migrate(
  (app) => {
    // 1) Apaga a coleção incompleta (seguro: vazia).
    let antiga = null
    try {
      antiga = app.findCollectionByNameOrId('ifood_fin_sales')
    } catch (_) {
      antiga = null
    }
    if (antiga) {
      // confere que não há dado de verdade antes de apagar
      const todos = app.findRecordsByFilter('ifood_fin_sales', '', '', 0, 0)
      for (let i = 0; i < todos.length; i++) {
        if (String(todos[i].get('sale_id') || '').trim()) {
          throw new Error(
            'Abortado: a coleção tem registro com sale_id. Não apagar — revisar antes.',
          )
        }
      }
      app.delete(antiga)
    }

    // 2) Recria com o array completo (objetos planos — o caminho que funciona).
    const col = new Collection({
      name: 'ifood_fin_sales',
      type: 'base',
      listRule: '@request.auth.id != ""',
      viewRule: '@request.auth.id != ""',
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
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

        { name: 'valor_cesta', type: 'number' },
        { name: 'valor_entrega', type: 'number' },
        { name: 'valor_taxa_servico', type: 'number' },
        { name: 'valor_bruto', type: 'number' },

        { name: 'valor_beneficios', type: 'number' },
        { name: 'beneficio_ifood', type: 'number' },
        { name: 'beneficio_loja', type: 'number' },
        { name: 'beneficio_externo', type: 'number' },
        { name: 'beneficio_chain', type: 'number' },

        { name: 'saldo_venda', type: 'number' },
        { name: 'comissao', type: 'number' },
        { name: 'taxa_transacao', type: 'number' },
        { name: 'taxa_servico', type: 'number' },
        { name: 'subsidio', type: 'number' },

        { name: 'pgto_metodo', type: 'text', max: 60 },
        { name: 'pgto_tipo', type: 'text', max: 40 },
        { name: 'pgto_valor', type: 'number' },
        { name: 'pgto_responsavel', type: 'text', max: 40 },

        { name: 'bruto', type: 'json', maxSize: 6000 },
        { name: 'cobertura', type: 'text', max: 40 },
        { name: 'lote_id', type: 'text', max: 64 },
        { name: 'ativo', type: 'bool' },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_ifsale ON ifood_fin_sales (sale_id)',
        'CREATE INDEX idx_ifsale_merchant ON ifood_fin_sales (merchant_id, data_venda)',
        'CREATE INDEX idx_ifsale_lote ON ifood_fin_sales (lote_id)',
      ],
    })
    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('ifood_fin_sales')
      app.delete(col)
    } catch (_) {}
  },
)
