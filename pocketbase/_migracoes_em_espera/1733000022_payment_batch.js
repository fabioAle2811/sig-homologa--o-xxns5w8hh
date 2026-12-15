// 1733000022_payment_batch
//
// O PROBLEMA (print do Fábio, 12/12 01:21): "são 3 ocorrências liquidadas em
// conjunto! Aqui q eu digo q deveria gerar um ID liquidação para agrupar os 3."
//
// O SIG JÁ tem o agrupamento — o `liquidacao_id`. Os 3 títulos estão lá:
//   qis2s0b5pl10hwo  181,00   ufwo2xcpvzzllmy  543,00   yogl678i9dbpvdh  181,00
//   liquidacao_id = liq_3vsekvfe1n06hn3 · total R$ 905,00 · 10/12/2026
//
// O que NÃO existe é o CABEÇALHO: um registro que diga "este pagamento de
// R$ 905,00 quitou estes 3 títulos em 10/12 no Sicredi SD". Hoje o
// `liquidacao_id` é um texto solto repetido em cada título — não tem data,
// conta, valor, status nem conferência. E o movimento do extrato aponta para
// UM só dos 3 (conciliado_com = ufwo2xcpvzzllmy), deixando os outros 2 órfãos.
//
// O QUE O MERCADO FAZ (lido 12/12):
//   • SAP — Payment Batch: "A business object containing multiple payment items.
//     A single outgoing payment order will be generated containing all the
//     payment items and an offsetting clearing item. The payment items are
//     posted as one total sum."
//   • NetSuite — Payment Run: "non-posting transactions that enable you to group
//     payable transactions and create vendor payments from a single payment
//     workflow. Select the paying account, choose eligible transactions, review
//     the total payment amount, approve the run, and create resulting payment
//     records."
//   • SAP Bydesign — Remittance Advice: "A remittance advice can refer to one or
//     more business transactions, but to only ONE payment. Each remittance
//     advice refers to only ONE payment date."
//   • SoftLedger — Batch Payment: "a system generated unique ID is created and
//     available in all places under the field 'Batch Payment'."
//
// Ou seja: CABEÇALHO (data, conta, valor, status) + FILHOS (os títulos) + UM
// ID que aparece em todos os lugares. É exatamente o `settlements` que já
// criamos, com `tipo='Pagamento'`.
//
// DECISÃO DE MODELAGEM: NÃO criar uma coleção paralela. O `settlements` de
// 1733000021 já é esse objeto — só foi desenhado pensando no netting. Aqui ele
// ganha o tipo 'Pagamento' (um pagamento que quita N títulos) e 'Liquidacao'
// para o caso de uma liquidação sem compensação. O `settlement_itens` serve aos
// dois: no netting a posição é Pagar/Receber; no pagamento é sempre Pagar.

migrate(
  (app) => {
    var colS = null
    try {
      colS = app.findCollectionByNameOrId('settlements')
    } catch (e) {
      colS = null
    }
    if (!colS) {
      throw new Error('[1733000022] coleção settlements ausente: rode 1733000021 primeiro.')
    }

    // 1) settlements.tipo passa a aceitar os tipos de PAGAMENTO.
    //    'Bilateral'/'Multilateral' = netting entre empresas.
    //    'Pagamento'                = um pagamento que quita N títulos.
    //    'Liquidacao'               = liquidação sem compensação.
    var fTipo = colS.fields.getByName('tipo')
    if (!fTipo) throw new Error('[1733000022] settlements.tipo ausente.')

    var valores = fTipo.values || []
    var novos = ['Pagamento', 'Liquidacao']
    var precisa = false
    for (var i = 0; i < novos.length; i++) {
      if (valores.indexOf(novos[i]) === -1) precisa = true
    }
    // O tipo deixa de ser obrigatório no pagamento (netting já grava, mas
    // um registro migrado pode nascer sem tipo por um instante).
    if (precisa) {
      var todos = []
      for (var a = 0; a < valores.length; a++) todos.push(valores[a])
      for (var b = 0; b < novos.length; b++) todos.push(novos[b])
      fTipo.values = todos
      app.save(colS)
      console.log('[1733000022] settlements.tipo agora aceita: ' + todos.join(', '))
    } else {
      console.log('[1733000022] settlements.tipo já aceita os tipos de pagamento')
    }

    // 2) Campos novos no CABEÇALHO — o que um payment batch tem e o netting
    //    não precisava.
    var addTexto = function (nome) {
      if (!colS.fields.getByName(nome)) {
        colS.fields.add(new TextField({ name: nome }))
        return true
      }
      return false
    }
    var mudou = false

    // A chave que o SIG já usa (liq_xxx). Guardar no cabeçalho faz o ID
    // aparecer "em todos os lugares", como no SoftLedger.
    if (addTexto('liquidacao_id')) mudou = true
    // Total efetivamente pago (soma dos valor_liquidacao dos filhos).
    if (!colS.fields.getByName('valor_pago')) {
      colS.fields.add(new NumberField({ name: 'valor_pago' }))
      mudou = true
    }
    // Quantos títulos o pagamento quitou.
    if (!colS.fields.getByName('qtd_titulos')) {
      colS.fields.add(new NumberField({ name: 'qtd_titulos', onlyInt: true }))
      mudou = true
    }
    // A conta que pagou — obrigatória num payment batch (SAP: "the paying
    // account"). Relação, para a tela filtrar e o DRE enxergar.
    if (!colS.fields.getByName('conta_pagamento')) {
      var colContas = app.findCollectionByNameOrId('contas_pagamento')
      if (!colContas) throw new Error('[1733000022] contas_pagamento ausente.')
      colS.fields.add(
        new RelationField({
          name: 'conta_pagamento',
          maxSelect: 1,
          collectionId: colContas.id,
          cascadeDelete: false,
        }),
      )
      mudou = true
    }
    // A filial que pagou (um batch é de UMA filial — o pagamento sai de uma
    // conta, que pertence a uma filial).
    if (!colS.fields.getByName('filial')) {
      var colFil = app.findCollectionByNameOrId('filiais')
      if (!colFil) throw new Error('[1733000022] filiais ausente.')
      colS.fields.add(
        new RelationField({
          name: 'filial',
          maxSelect: 1,
          collectionId: colFil.id,
          cascadeDelete: false,
        }),
      )
      mudou = true
    }
    // O favorecido do pagamento (o batch paga UM favorecido por vez — é a
    // regra do Payhawk: "The invoices must share the same supplier, currency,
    // supplier bank account, paying account, and payment date").
    if (!colS.fields.getByName('favorecido')) {
      var colFav = app.findCollectionByNameOrId('fornecedores')
      if (!colFav) throw new Error('[1733000022] fornecedores ausente.')
      colS.fields.add(
        new RelationField({
          name: 'favorecido',
          maxSelect: 1,
          collectionId: colFav.id,
          cascadeDelete: false,
        }),
      )
      mudou = true
    }
    // Data do pagamento — o "payment date" único do SAP.
    if (!colS.fields.getByName('data_pagamento')) {
      colS.fields.add(new DateField({ name: 'data_pagamento' }))
      mudou = true
    }

    if (mudou) {
      app.save(colS)
      console.log('[1733000022] settlements: campos de payment batch adicionados')
    } else {
      console.log('[1733000022] settlements já tem os campos de payment batch')
    }

    // 3) Idempotência: um liquidacao_id só pode virar UM settlement.
    //    (O índice único garante que rodar a migração 2× não duplica.)
    var colS2 = app.findCollectionByNameOrId('settlements')
    var idxs = colS2.indexes || []
    var temIdx = false
    for (var x = 0; x < idxs.length; x++) {
      if (idxs[x].indexOf('idx_settlements_liquidacao_id') !== -1) temIdx = true
    }
    if (!temIdx) {
      colS2.indexes = idxs.concat([
        'CREATE UNIQUE INDEX idx_settlements_liquidacao_id ON settlements (liquidacao_id) WHERE liquidacao_id != ""',
      ])
      app.save(colS2)
      console.log('[1733000022] índice único de liquidacao_id criado')
    } else {
      console.log('[1733000022] índice de liquidacao_id já existe')
    }

    // 4) settlement_itens ganha o a direção do pagamento e o vínculo de
    //    conciliação por título (o que resolve o órfão do Aldo).
    var colI = null
    try {
      colI = app.findCollectionByNameOrId('settlement_itens')
    } catch (e2) {
      colI = null
    }
    if (!colI) throw new Error('[1733000022] settlement_itens ausente.')

    var mudouI = false
    if (!colI.fields.getByName('movimento_id')) {
      colI.fields.add(new TextField({ name: 'movimento_id' }))
      mudouI = true
    }
    if (!colI.fields.getByName('conciliado')) {
      colI.fields.add(new BoolField({ name: 'conciliado' }))
      mudouI = true
    }
    if (mudouI) {
      app.save(colI)
      console.log('[1733000022] settlement_itens: movimento_id + conciliado acrescentados')
    } else {
      console.log('[1733000022] settlement_itens já tem movimento_id + conciliado')
    }

    // PÓS-CHECK (CERBERO)
    var chk = app.findCollectionByNameOrId('settlements')
    if (!chk) throw new Error('[1733000022] pós-check: settlements sumiu')
    var tipos = chk.fields.getByName('tipo').values || []
    if (tipos.indexOf('Pagamento') === -1) {
      throw new Error('[1733000022] pós-check: tipo Pagamento não foi gravado')
    }
    if (!chk.fields.getByName('valor_pago') || !chk.fields.getByName('liquidacao_id')) {
      throw new Error('[1733000022] pós-check: campos monetários ausentes')
    }
    console.log('[1733000022] payment batch pronto')
  },
  (app) => {
    try {
      var c = app.findCollectionByNameOrId('settlements')
      if (c) {
        var cam = [
          'valor_pago',
          'qtd_titulos',
          'conta_pagamento',
          'filial',
          'favorecido',
          'data_pagamento',
          'liquidacao_id',
        ]
        for (var i = 0; i < cam.length; i++) {
          if (c.fields.getByName(cam[i])) c.fields.removeByName(cam[i])
        }
        app.save(c)
      }
    } catch (e) {
      console.log('[1733000022] down settlements: ' + e)
    }
    try {
      var ci = app.findCollectionByNameOrId('settlement_itens')
      if (ci) {
        if (ci.fields.getByName('movimento_id')) ci.fields.removeByName('movimento_id')
        if (ci.fields.getByName('conciliado')) ci.fields.removeByName('conciliado')
        app.save(ci)
      }
    } catch (e2) {
      console.log('[1733000022] down settlement_itens: ' + e2)
    }
    console.log('[1733000022] rollback concluído')
  },
)
