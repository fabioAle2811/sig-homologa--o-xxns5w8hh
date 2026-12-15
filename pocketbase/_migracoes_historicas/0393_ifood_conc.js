/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0393: coleção `ifood_conc` — 1 linha por lançamento do RELATÓRIO
 * DE CONCILIAÇÃO do iFood (fato_gerador / tipo_lancamento / descricao).
 *
 * MOTIVO: o relatório de pedidos não tem 6 dos 10 eventos que o iFood cobra.
 * Mensalidade, anúncios, reembolsos, ressarcimentos e cancelamentos só existem
 * aqui — e o `pedido_associado_ifood` amarra 97–99% das linhas ao GUID do pedido.
 *
 * PROVA (09/11, print do resumo financeiro SD out/26): a cascata montada SÓ com
 * esta coleção + ifood_pedidos reproduz os 13 números do print, inclusive o
 * total de R$ 111.449,43, em delta 0,00.
 *
 * `conta_codigo` é resolvido no IMPORT (não no consolidador) para que a regra
 * contábil fique auditável linha a linha. Valores especiais:
 *   'SUBSIDIO_IFOOD'  -> fora do DRE (regra 4 do Fábio)
 *   'RETENCAO_CLIENTE'-> taxa de serviço cobrada do cliente, não é custo da loja
 *   ''                -> não gera lançamento (Entrada Financeira = lado caixa)
 *
 * Idempotência: por CONTAGEM de ocorrências do `linha_hash` (linhas idênticas
 * legítimas existem — 2 pedidos do mesmo valor no mesmo dia). NUNCA deleta.
 */

migrate(
  (app) => {
    const LOG = '[ifood_conc_0393]'

    let existe = false
    try {
      app.findCollectionByNameOrId('ifood_conc')
      existe = true
    } catch (_) {}

    if (existe) {
      console.log(LOG + ' coleção ifood_conc já existe — no-op')
      return
    }

    const col = new Collection({
      name: 'ifood_conc',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: null,
    })

    col.fields.add(new TextField({ name: 'linha_hash', required: true, max: 64 }))
    col.fields.add(new TextField({ name: 'competencia', max: 10 }))
    col.fields.add(new TextField({ name: 'fato_gerador', max: 60 }))
    col.fields.add(new TextField({ name: 'tipo_lancamento', max: 40 }))
    col.fields.add(new TextField({ name: 'descricao_lancamento', max: 200 }))
    col.fields.add(new NumberField({ name: 'valor' }))
    col.fields.add(new NumberField({ name: 'base_calculo' }))
    col.fields.add(new NumberField({ name: 'percentual_taxa' }))

    col.fields.add(new TextField({ name: 'pedido_guid', max: 64 }))
    col.fields.add(new TextField({ name: 'pedido_curto', max: 16 }))
    col.fields.add(new TextField({ name: 'loja_id_curto', max: 16 }))
    col.fields.add(new TextField({ name: 'cnpj', max: 20 }))

    const filiais = app.findCollectionByNameOrId('filiais')
    col.fields.add(new RelationField({ name: 'filial', collectionId: filiais.id, maxSelect: 1 }))

    col.fields.add(new DateField({ name: 'data_pedido' }))
    col.fields.add(new DateField({ name: 'data_repasse_esperada' }))
    col.fields.add(new NumberField({ name: 'valor_transacao' }))
    col.fields.add(new NumberField({ name: 'valor_cesta_final' }))

    col.fields.add(new TextField({ name: 'responsavel_transacao', max: 20 }))
    col.fields.add(new TextField({ name: 'impacto_no_repasse', max: 8 }))
    col.fields.add(new TextField({ name: 'metodo_pagamento', max: 40 }))
    col.fields.add(new TextField({ name: 'bandeira_pagamento', max: 40 }))
    col.fields.add(new TextField({ name: 'motivo_cancelamento', max: 200 }))
    col.fields.add(new TextField({ name: 'id_saldo', max: 40 }))

    col.fields.add(new TextField({ name: 'conta_codigo', max: 20 }))
    col.fields.add(new TextField({ name: 'pedido_tipo_entrega', max: 20 }))

    col.fields.add(new TextField({ name: 'origem_arquivo', max: 160 }))
    col.fields.add(new TextField({ name: 'import_batch_id', max: 64 }))
    col.fields.add(new AutodateField({ name: 'created', onCreate: true, onUpdate: false }))
    col.fields.add(new AutodateField({ name: 'updated', onCreate: true, onUpdate: true }))

    col.indexes = [
      'CREATE INDEX idx_ifood_conc_hash ON ifood_conc (linha_hash)',
      'CREATE INDEX idx_ifood_conc_pedido ON ifood_conc (pedido_guid)',
      'CREATE INDEX idx_ifood_conc_comp ON ifood_conc (competencia, loja_id_curto)',
      'CREATE INDEX idx_ifood_conc_conta ON ifood_conc (conta_codigo)',
    ]

    app.save(col)

    const check = app.findCollectionByNameOrId('ifood_conc')
    console.log(LOG + ' criada: campos=' + check.fields.length + ' indices=' + check.indexes.length)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('ifood_conc')
      const n = app.countRecords('ifood_conc')
      if (n > 0) {
        console.log('[ifood_conc_0393] reversao abortada: ' + n + ' registros')
        return
      }
      app.delete(col)
    } catch (err) {
      console.log('[ifood_conc_0393] reversao: ' + String(err))
    }
  },
)
