// 1733000016_ifood_fin_reconciliation
//
// Itens 5 e 6 da prontidão Financial iFood (11/12/2026).
//
// Família RECONCILIATION — o arquivo mensal (CSV) e a geração sob demanda.
//
// CONTRATO MEDIDO (11/12/2026):
//   GET  /financial/v3.0/merchants/{id}/reconciliation?competence=YYYY-MM
//        -> 200 { downloadPath: <URL assinada S3>, createdAt }
//   POST /financial/v3.0/merchants/{id}/reconciliation/on-demand  {competence}
//        -> 202 { competence, merchantId, requestId }
//   GET  /financial/v3.0/merchants/{id}/reconciliation/on-demand/{requestId}
//        -> ? (created | processed com filePath | error)
//
// O ARQUIVO (medido: 2025-08 do merchant TEST):
//   - .csv.gz (gzip), separador ';', 32 colunas, 271 registros.
//   - Bate ao centavo com a referência do Blueprint: 271 lançamentos, 43
//     pedidos, SIM R$ 977,63, NAO R$ 245,29, soma R$ 1.222,92, 32 sem pedido.
//
// ⚠️ ARMADILHAS que o Blueprint marca e o parser respeita:
//   - `valor_transacao` se REPETE em várias linhas — somar por linha duplica.
//     Só `valor` é somável.
//   - Não usar `split(';')`: o campo pedido_detalhes tem JSON com ';' dentro.
//   - O `downloadPath` é URL ASSINADA: NÃO mandar Bearer nela (vaza token) e
//     validar o host. Link expira — guardar o ARQUIVO e o hash, não o link.
//   - `impacto_no_repasse` vazio/desconhecido NÃO vira NAO: fica indeterminado.

migrate(
  (app) => {
    // ---- coleção do ARQUIVO mensal (1 linha por lançamento do CSV) ----
    let col = null
    try {
      col = app.findCollectionByNameOrId('ifood_fin_reconciliation')
    } catch (_) {
      col = null
    }
    if (!col) {
      const filiais = app.findCollectionByNameOrId('filiais')
      const nova = new Collection({
        name: 'ifood_fin_reconciliation',
        type: 'base',
        listRule: '@request.auth.id != ""',
        viewRule: '@request.auth.id != ""',
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: 'linha_key', type: 'text', required: true, max: 160 },
          { name: 'competencia', type: 'text', required: true, max: 7 },
          { name: 'merchant_id', type: 'text', required: true, max: 64 },
          {
            name: 'filial',
            type: 'relation',
            required: false,
            maxSelect: 1,
            collectionId: filiais.id,
            cascadeDelete: false,
          },
          // natureza do lançamento
          { name: 'data_fato_gerador', type: 'text', max: 30 },
          { name: 'fato_gerador', type: 'text', max: 80 },
          { name: 'tipo_lancamento', type: 'text', max: 80 },
          { name: 'descricao_lancamento', type: 'text', max: 300 },
          // dinheiro
          { name: 'valor', type: 'number' },
          { name: 'base_calculo', type: 'number' },
          { name: 'percentual_taxa', type: 'number' },
          { name: 'valor_transacao', type: 'number' },
          { name: 'valor_cesta_inicial', type: 'number' },
          { name: 'valor_cesta_final', type: 'number' },
          // pedido
          { name: 'pedido_ifood', type: 'text', max: 64 },
          { name: 'pedido_curto', type: 'text', max: 20 },
          { name: 'pedido_externo', type: 'text', max: 64 },
          { name: 'data_criacao_pedido', type: 'text', max: 30 },
          { name: 'pedido_detalhes', type: 'json', maxSize: 4000 },
          // datas
          { name: 'data_repasse_esperada', type: 'text', max: 10 },
          { name: 'data_faturamento', type: 'text', max: 30 },
          { name: 'apuracao_inicio', type: 'text', max: 10 },
          { name: 'apuracao_fim', type: 'text', max: 10 },
          // identidade da loja
          { name: 'loja_id', type: 'text', max: 64 },
          { name: 'loja_id_curto', type: 'text', max: 40 },
          { name: 'cnpj', type: 'text', max: 20 },
          // título e saldo
          { name: 'titulo', type: 'text', max: 40 },
          { name: 'id_saldo', type: 'text', max: 40 },
          { name: 'responsavel_transacao', type: 'text', max: 40 },
          { name: 'canal_vendas', type: 'text', max: 40 },
          // o campo que decide: SIM / NAO / '' (indeterminado)
          { name: 'impacto_no_repasse', type: 'text', max: 10 },
          { name: 'parcela_pagamento', type: 'text', max: 40 },
          // contexto do arquivo
          { name: 'arquivo_hash', type: 'text', max: 64 },
          { name: 'arquivo_linhas', type: 'number' },
          { name: 'lote_id', type: 'text', max: 64 },
          { name: 'ativo', type: 'bool' },
        ],
        indexes: [
          'CREATE UNIQUE INDEX idx_ifrec_key ON ifood_fin_reconciliation (linha_key)',
          'CREATE INDEX idx_ifrec_comp ON ifood_fin_reconciliation (competencia)',
          'CREATE INDEX idx_ifrec_pedido ON ifood_fin_reconciliation (pedido_ifood)',
          'CREATE INDEX idx_ifrec_impacto ON ifood_fin_reconciliation (impacto_no_repasse)',
        ],
      })
      app.save(nova)
    }

    // ---- coleção das GERAÇÕES on-demand (o ledger do pedido) ----
    let col2 = null
    try {
      col2 = app.findCollectionByNameOrId('ifood_fin_recon_requests')
    } catch (_) {
      col2 = null
    }
    if (!col2) {
      const nova2 = new Collection({
        name: 'ifood_fin_recon_requests',
        type: 'base',
        listRule: '@request.auth.id != ""',
        viewRule: '@request.auth.id != ""',
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: 'merchant_id', type: 'text', required: true, max: 64 },
          { name: 'competencia', type: 'text', required: true, max: 7 },
          { name: 'request_id', type: 'text', max: 64 },
          { name: 'status', type: 'text', max: 40 },
          { name: 'file_path', type: 'text', max: 500 },
          { name: 'http_status', type: 'number' },
          { name: 'erro', type: 'text', max: 500 },
          { name: 'resposta', type: 'json', maxSize: 4000 },
          { name: 'lote_id', type: 'text', max: 64 },
          { name: 'ativo', type: 'bool' },
        ],
        indexes: [
          'CREATE UNIQUE INDEX idx_ifreq_key ON ifood_fin_recon_requests (merchant_id, competencia, request_id)',
        ],
      })
      app.save(nova2)
    }
  },
  (app) => {
    try {
      const c1 = app.findCollectionByNameOrId('ifood_fin_reconciliation')
      app.delete(c1)
    } catch (_) {}
    try {
      const c2 = app.findCollectionByNameOrId('ifood_fin_recon_requests')
      app.delete(c2)
    } catch (_) {}
  },
)
