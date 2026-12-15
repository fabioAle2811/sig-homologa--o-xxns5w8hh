/// <reference path="../pb_data/types.d.ts" />

// 1733000036_parametros_reposicao.js
//
// MOTOR DA LISTA DE COMPRAS — fase 1 (caminho "a", decisão do dono 14/12/2026):
// os parâmetros de reposição saem da planilha CheckListN e a fórmula é a dela.
//
// Coleção parametros_reposicao — um registro por (item, filial):
//   estoque_minimo  "Mínimo" da planilha
//   consumo_dia     "Dia" da planilha (média diária JÁ com a margem de segurança)
//   lote_economico  "Econômica" (menor compra que vale a pena)
//   dias_cobertura  cobertura em dias (planilha: 7)
//   fornecedor      fornecedor da filial para o item (planilha: Fornecedor Spazio /
//                   Fornecedor Santo Disco); vazio = o fornecedor do cadastro do item
//   Todos na UNIDADE DE CONTAGEM do item (a "Medida" da planilha e do tablet).
// Filial sempre por id. Sem delete pela API: parâmetro sai de uso com ativo = false.
// CERBERO RULES SYNC: regra "Necessidade de compra por filial".
// Roda em banco vazio. Down remove a coleção e a regra.

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('parametros_reposicao')
    } catch (_) {
      col = null
    }
    if (!col) {
      const skus = app.findCollectionByNameOrId('skus')
      const produtos = app.findCollectionByNameOrId('produtos')
      const filiais = app.findCollectionByNameOrId('filiais')
      const fornecedores = app.findCollectionByNameOrId('fornecedores')
      col = new Collection({
        type: 'base',
        name: 'parametros_reposicao',
        listRule: "@request.auth.id != ''",
        viewRule: "@request.auth.id != ''",
        createRule: "@request.auth.role = 'Admin' || @request.auth.role = 'Gestor'",
        updateRule: "@request.auth.role = 'Admin' || @request.auth.role = 'Gestor'",
        deleteRule: null,
        fields: [
          {
            name: 'item_tipo',
            type: 'select',
            required: true,
            maxSelect: 1,
            values: ['sku', 'produto'],
          },
          {
            name: 'item_sku',
            type: 'relation',
            collectionId: skus.id,
            maxSelect: 1,
            cascadeDelete: false,
          },
          {
            name: 'item_produto',
            type: 'relation',
            collectionId: produtos.id,
            maxSelect: 1,
            cascadeDelete: false,
          },
          {
            name: 'filial',
            type: 'relation',
            required: true,
            collectionId: filiais.id,
            maxSelect: 1,
            cascadeDelete: false,
          },
          { name: 'estoque_minimo', type: 'number' },
          { name: 'consumo_dia', type: 'number' },
          { name: 'lote_economico', type: 'number' },
          { name: 'dias_cobertura', type: 'number' },
          {
            name: 'fornecedor',
            type: 'relation',
            collectionId: fornecedores.id,
            maxSelect: 1,
            cascadeDelete: false,
          },
          { name: 'ativo', type: 'bool' },
          { name: 'origem', type: 'text' },
          { name: 'observacao', type: 'text' },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
      })
      app.save(col)
      col = app.findCollectionByNameOrId('parametros_reposicao')
      col.indexes = [
        'CREATE UNIQUE INDEX idx_param_repos_item_filial ON parametros_reposicao (item_tipo, item_sku, item_produto, filial)',
        'CREATE INDEX idx_param_repos_filial ON parametros_reposicao (filial, ativo)',
      ]
      app.save(col)
    }

    const rc = app.findCollectionByNameOrId('regras_negocio')
    const titulo = 'Necessidade de compra por filial (fase 1: fórmula da planilha)'
    let rec = null
    try {
      rec = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
        m: 'Compras',
        t: titulo,
      })
    } catch (_) {
      rec = new Record(rc)
      rec.set('modulo', 'Compras')
      rec.set('titulo', titulo)
      rec.set('filial', '')
    }
    rec.set(
      'regra',
      'DADO um item com parâmetro de reposição ativo numa filial (parametros_reposicao, por id da filial), QUANDO a Lista de Compras é gerada, ENTÃO, na unidade de contagem do item: ' +
        'ESTOQUE = última contagem (Semanal ou Mensal, finalizada ou conferida) da filial + movimentos do filme da filial com dia POSTERIOR ao da contagem (compras, vendas, consumo, transferências, perdas, correções e estornos); sem contagem, o saldo derivado do filme, sinalizado "sem contagem"; ' +
        'REGULAR = Mínimo + Dia × dias de cobertura − ESTOQUE; COMPRAR = 0 se REGULAR <= 0, senão o maior entre REGULAR e Econômica. ' +
        '"Dia" é a média diária já com a margem de segurança (planilha: 12%); cobertura padrão 7 dias. ' +
        'Fase 1: parâmetros importados da planilha CheckListN; fase 2 (roadmap): Dia calculado pelo consumo real do SIG (vendas pela ficha técnica, consumo, perdas). ' +
        'A contagem semanal não é movimento (não altera saldo); aqui ela é a leitura de partida.',
    )
    rec.set('status', 'Ativa')
    rec.set('origem', 'decisão do dono 14/12/2026 — Lista de Compras caminho (a)')
    app.save(rec)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('parametros_reposicao'))
    } catch (_) {}
    try {
      app.delete(
        app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
          m: 'Compras',
          t: 'Necessidade de compra por filial (fase 1: fórmula da planilha)',
        }),
      )
    } catch (_) {}
  },
)
