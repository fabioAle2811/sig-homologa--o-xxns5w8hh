/// <reference path="../pb_data/types.d.ts" />

// 1733000042_estorno_baixa_dobrada_por_pagamento.js
//
// Decisão do dono 15/12/2026 ("manda bala"):
// 1) Um pedido pago em 2+ formas (PIX + Desconto…) virava 2+ vendas com o mesmo
//    numero_pedido, e o motor (consumir-ficha, documento = venda.id) expandia os itens
//    do pedido a cada venda → baixa em dobro (624 pedidos de 10/11 a 13/12 no diagnóstico).
//    Aqui: para cada pedido (filial + dia + numero_pedido) com baixa em mais de uma venda,
//    a venda baixada primeiro fica; as outras recebem ESTORNO (movimento não se apaga):
//    tipo estorno, origem venda, documento "estorno_<id do movimento>", mesma data,
//    quantidade positiva. Só se estorna item que também está na baixa mantida, e no
//    máximo a quantidade dela (casos em que os itens chegaram depois).
//    Grava sem disparar hooks (milhares de movimentos); o espelho estoque_atual é
//    refeito pela reconciliação noturna (04:23). Filme e Lista de Compras já leem certo.
// 2) Regra Hades: baixa de venda é por PEDIDO DE ITENS (documento ped_<filial>_<dia>_<numero>).
// Idempotente (pula estorno já existente) e roda em banco vazio. Down: no-op.

migrate(
  (app) => {
    let appNH = app
    try {
      if (typeof app.unsafeWithoutHooks === 'function') appNH = app.unsafeWithoutHooks()
    } catch (_) {
      appNH = app
    }

    let vendas = []
    try {
      vendas = app.findRecordsByFilter(
        'vendas',
        "data >= '2026-10-01 00:00:00.000Z' && numero_pedido != ''",
        '',
        0,
        0,
      )
    } catch (_) {
      vendas = []
    }
    const grupos = {}
    for (let i = 0; i < vendas.length; i++) {
      const v = vendas[i]
      const k =
        v.getString('filial') +
        '|' +
        String(v.getString('data')).slice(0, 10) +
        '|' +
        v.getString('numero_pedido').trim()
      if (!grupos[k]) grupos[k] = []
      grupos[k].push(v)
    }

    const jaEst = {}
    try {
      const ests = app.findRecordsByFilter(
        'movimentacoes_estoque',
        "tipo = 'estorno' && origem = 'venda'",
        '',
        0,
        0,
      )
      for (let i = 0; i < ests.length; i++) jaEst[ests[i].getString('documento')] = true
    } catch (_) {}

    let colMov = null
    try {
      colMov = app.findCollectionByNameOrId('movimentacoes_estoque')
    } catch (_) {
      colMov = null
    }

    function chaveItem(m) {
      const t = m.getString('item_tipo')
      return t + '_' + (t === 'sku' ? m.getString('item_sku') : m.getString('item_produto'))
    }

    let nPed = 0
    let nVendas = 0
    let nEst = 0
    const ks = Object.keys(grupos)
    for (let gi = 0; gi < ks.length && colMov; gi++) {
      const l = grupos[ks[gi]]
      if (l.length < 2) continue
      const com = []
      for (let j = 0; j < l.length; j++) {
        let movs = []
        try {
          movs = app.findRecordsByFilter(
            'movimentacoes_estoque',
            "origem = 'venda' && tipo = 'baixa' && documento = {:d}",
            'created',
            0,
            0,
            { d: l[j].id },
          )
        } catch (_) {
          movs = []
        }
        if (movs.length) com.push({ v: l[j], movs: movs, primeiro: movs[0].getString('created') })
      }
      if (com.length < 2) continue
      com.sort(function (a, b) {
        return a.primeiro < b.primeiro ? -1 : a.primeiro > b.primeiro ? 1 : 0
      })
      nPed++
      const qtdMantida = {}
      for (let m = 0; m < com[0].movs.length; m++) {
        const ck = chaveItem(com[0].movs[m])
        qtdMantida[ck] = (qtdMantida[ck] || 0) + (Number(com[0].movs[m].get('quantidade')) || 0)
      }
      for (let c = 1; c < com.length; c++) {
        nVendas++
        const resta = {}
        for (const kk in qtdMantida) resta[kk] = qtdMantida[kk]
        for (let m = 0; m < com[c].movs.length; m++) {
          const mo = com[c].movs[m]
          const docEst = 'estorno_' + mo.id
          const ck = chaveItem(mo)
          const qOrig = Number(mo.get('quantidade')) || 0
          if (jaEst[docEst] || !(resta[ck] > 0) || qOrig <= 0) continue
          const q = Math.min(qOrig, resta[ck])
          resta[ck] -= q
          const est = new Record(colMov)
          if (appNH !== app) {
            // sem hooks, id e datas de registro não são preenchidos automaticamente
            est.set(
              'id',
              $security.randomStringWithAlphabet(15, 'abcdefghijklmnopqrstuvwxyz0123456789'),
            )
            const agora = new DateTime()
            est.set('created', agora)
            est.set('updated', agora)
          }
          est.set('item_tipo', mo.getString('item_tipo'))
          if (mo.getString('item_tipo') === 'produto') {
            est.set('item_produto', mo.getString('item_produto'))
          } else {
            est.set('item_sku', mo.getString('item_sku'))
          }
          est.set('tipo', 'estorno')
          est.set('origem', 'venda')
          est.set('quantidade', Math.round(q * 1000000) / 1000000)
          est.set('filial', mo.getString('filial'))
          est.set('data', mo.get('data'))
          est.set('unidade', mo.getString('unidade'))
          est.set('documento', docEst)
          est.set(
            'observacao',
            'Estorno de baixa em dobro: venda ' +
              com[c].v.id +
              ' é 2º pagamento do pedido ' +
              com[c].v.getString('numero_pedido') +
              ' (baixa mantida na venda ' +
              com[0].v.id +
              '). Correção 15/12/2026.',
          )
          appNH.save(est)
          jaEst[docEst] = true
          nEst++
        }
      }
    }
    console.log(
      '[1733000042] baixa em dobro: pedidos=' +
        nPed +
        ' vendas excedentes=' +
        nVendas +
        ' estornos=' +
        nEst,
    )

    try {
      const rc = app.findCollectionByNameOrId('regras_negocio')
      const titulo = 'Baixa de estoque por venda: pelo pedido de itens, não pelo pagamento'
      let rec = null
      try {
        rec = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
          m: 'Estoque',
          t: titulo,
        })
      } catch (_) {
        rec = new Record(rc)
        rec.set('modulo', 'Estoque')
        rec.set('titulo', titulo)
        rec.set('filial', '')
      }
      rec.set(
        'regra',
        'DADO um pedido vendido (vendas_itens: filial por id + dia + numero_pedido), QUANDO o gatilho de baixa roda (a cada 20 min, janela de 7 dias), ' +
          'ENTÃO o motor expande a ficha técnica dos itens do pedido UMA vez e grava as baixas com documento = "ped_<filial>_<dia>_<numero>". ' +
          'Venda é pagamento, não pedido: um pedido pago em 2 formas vira 2 vendas; o delivery da Spazio vem numerado "P…" e o salão "R<caixa>-<seq>" (recibo), ' +
          'números que não casam com os itens. Pedido já baixado no modelo antigo (documento = id de uma venda do mesmo número) é reconhecido e não baixa de novo. ' +
          'Pedido cujas vendas estão todas canceladas (ativo = false) não baixa. Pedido sem ficha técnica é tentado de novo a cada 6 h dentro da janela. ' +
          'Baixas em dobro do modelo antigo (pagamento dividido) foram estornadas em 15/12/2026.',
      )
      rec.set('status', 'Ativa')
      rec.set('origem', 'decisão do dono 15/12/2026 — diagnóstico do Dia real (Lista de Compras)')
      app.save(rec)
    } catch (errRegra) {
      console.log('[1733000042] regra Hades não gravada: ' + String(errRegra))
    }
  },
  (app) => {},
)
