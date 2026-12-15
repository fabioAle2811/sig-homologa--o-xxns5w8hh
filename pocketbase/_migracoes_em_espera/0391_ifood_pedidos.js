/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0391: coleção `ifood_pedidos` — 1 linha por pedido do relatório iFood.
 *
 * MOTIVO (Fábio, 09/11/2026): a régua do iFood precisa ser aplicada PEDIDO A PEDIDO.
 * O Mogo não tem três dados que a régua exige:
 *   - taxa_servico do iFood (é uma TABELA: 0,99 / 1,99 / 2,49 — não percentual)
 *   - produto_logistico (ENTREGA PROPRIA x SOB DEMANDA ON) -> decide se a entrega
 *     é RECEITA (própria) ou DEDUÇÃO 2101118 (Sob Demanda)
 *   - o split correto incentivo_loja x incentivo_iFood (o split local do Mogo erra
 *     em 294 de 1.135 pedidos)
 * Sem esses três, a receita bruta não é reconstruível a partir do Mogo.
 *
 * FÓRMULA PROVADA (1.135/1.135 pedidos de out/26, casados por GUID):
 *   bruto (itens + entrega) = total_pago_cliente + incentivo_loja + incentivo_ifood - taxa_servico
 *
 * FONTE: relatório de pedidos do iFood (XLSX/CSV). É o MESMO destino que a
 * API oficial vai alimentar quando a homologação sair — constrói uma vez.
 *
 * Idempotente: UNIQUE INDEX em `guid`. Reimportar o mesmo relatório é no-op.
 * NUNCA deleta.
 *
 * Sintaxe: campos PLANOS (Field/RelationField), padrão provado na mig 0207.
 */

migrate(
  (app) => {
    const LOG = '[ifood_pedidos_0391]'

    let existe = false
    try {
      app.findCollectionByNameOrId('ifood_pedidos')
      existe = true
    } catch (_) {}

    if (existe) {
      console.log(LOG + ' coleção ifood_pedidos já existe — no-op')
      return
    }

    const col = new Collection({
      name: 'ifood_pedidos',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: null,
    })

    // --- identidade ---
    col.fields.add(new TextField({ name: 'guid', required: true, max: 64 }))
    col.fields.add(new DateField({ name: 'data_pedido', required: true }))

    const filiais = app.findCollectionByNameOrId('filiais')
    col.fields.add(
      new RelationField({ name: 'filial', required: true, collectionId: filiais.id, maxSelect: 1 }),
    )

    col.fields.add(new TextField({ name: 'loja_id', max: 32 }))
    col.fields.add(new TextField({ name: 'display_id', max: 32 }))

    // --- classificação (decide a régua) ---
    col.fields.add(new TextField({ name: 'status_final', max: 40 }))
    col.fields.add(new TextField({ name: 'canal_venda', max: 40 }))
    col.fields.add(new TextField({ name: 'produto_logistico', max: 40 }))
    col.fields.add(new TextField({ name: 'tipo_entrega', max: 40 }))
    col.fields.add(new TextField({ name: 'forma_pagamento', max: 80 }))
    col.fields.add(new BoolField({ name: 'pago_online' }))

    // --- valores (as 20 colunas do relatório) ---
    col.fields.add(new NumberField({ name: 'valor_itens' }))
    col.fields.add(new NumberField({ name: 'valor_entrega' }))
    col.fields.add(new NumberField({ name: 'total_pago_cliente' }))
    col.fields.add(new NumberField({ name: 'incentivo_ifood' }))
    col.fields.add(new NumberField({ name: 'incentivo_loja' }))
    col.fields.add(new NumberField({ name: 'incentivo_rede' }))
    col.fields.add(new NumberField({ name: 'taxa_servico' }))
    col.fields.add(new NumberField({ name: 'taxas_comissoes' }))
    col.fields.add(new NumberField({ name: 'valor_liquido' }))

    // --- ponte para o Mogo (rastreabilidade) ---
    const vendas = app.findCollectionByNameOrId('vendas')
    col.fields.add(new RelationField({ name: 'venda_id', collectionId: vendas.id, maxSelect: 1 }))
    col.fields.add(new TextField({ name: 'numero_pedido_mogo', max: 32 }))

    // --- trilha de importação ---
    col.fields.add(new TextField({ name: 'origem_arquivo', max: 160 }))
    col.fields.add(new TextField({ name: 'import_batch_id', max: 64 }))
    col.fields.add(new TextField({ name: 'observacao', max: 500 }))

    col.fields.add(new AutodateField({ name: 'created', onCreate: true, onUpdate: false }))
    col.fields.add(new AutodateField({ name: 'updated', onCreate: true, onUpdate: true }))

    col.indexes = [
      'CREATE UNIQUE INDEX idx_ifood_pedidos_guid ON ifood_pedidos (guid)',
      'CREATE INDEX idx_ifood_pedidos_data_filial ON ifood_pedidos (data_pedido, filial)',
    ]

    app.save(col)
    console.log(LOG + ' coleção ifood_pedidos criada (UNIQUE guid, idx data+filial)')

    // --- prova de idempotência: reler ---
    const check = app.findCollectionByNameOrId('ifood_pedidos')
    console.log(
      LOG + ' verificacao: campos=' + check.fields.length + ' indices=' + check.indexes.length,
    )
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('ifood_pedidos')
      const n = app.countRecords('ifood_pedidos')
      if (n > 0) {
        console.log('[ifood_pedidos_0391] reversao abortada: coleção tem ' + n + ' registros')
        return
      }
      app.delete(col)
      console.log('[ifood_pedidos_0391] coleção removida (estava vazia)')
    } catch (err) {
      console.log('[ifood_pedidos_0391] reversao: ' + String(err))
    }
  },
)
