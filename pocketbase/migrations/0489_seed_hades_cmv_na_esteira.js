/// <reference path="../pb_data/types.d.ts" />

// 0489_seed_hades_cmv_na_esteira.js
//
// Registra no Reino de Hades a decisão do Fábio de 11/12/2026 sobre ONDE o CMV
// por venda roda. A regra da automação por evento (mig 0488) já dizia que
// "por evento" resolve o dado NOVO e que todo recorte anterior precisa de uma
// passada de fechamento — mas não dizia quem faz o fechamento, nem onde. O
// Fábio fechou: o CMV anda na ESTEIRA DO CRON DE VENDAS, não em cron próprio.
// O argumento é dele e é bom: o custo médio já está no sistema (skus.custo,
// média móvel de 4 meses alimentada pela compra) e a quantidade vendida chega
// pela captura diária; depois de consolidar o dia, o custo do vendido é
// consequência. Um cron separado só criaria um segundo relógio para a mesma
// matéria-prima.
//
// Esta migração também registra o defeito de idempotência que quase entrou:
// a rota /cmv/gerar grava por COMPETÊNCIA (dia 1º do mês) e apaga por faixa.
// Chamá-la dia a dia (de=09, ate=09) apaga ZERO e regrava o mês inteiro —
// duplicação silenciosa de custo. O recorte tem de ser o mês.
//
// IDEMPOTENTE: busca por (modulo + titulo); só insere o que não existe.
// Atenção JSVM: sem auxiliares no topo; countRecords não aceita params.

migrate(
  (app) => {
    const COL = 'regras_negocio'
    const LOG = '[0489]'

    let col = null
    try {
      col = app.findCollectionByNameOrId(COL)
    } catch (_) {
      col = null
    }
    if (!col) {
      throw new Error(LOG + ' Abortado: coleção ' + COL + ' não existe.')
    }

    const ORIGEM = 'v0.0.2487 — decisão do dono 11/12/2026 (mig 0489)'

    const REGRAS = [
      {
        modulo: 'Lancamentos',
        titulo: 'CMV roda na esteira do cron de vendas, não em cron próprio',
        regra:
          'DADO que as vendas do dia foram capturadas e consolidadas, QUANDO o cron vendas_consolidar_cron roda (10h e 13h UTC), ENTÃO ele recalcula TAMBÉM o CMV do período, na mesma execução, e o CMV NÃO tem cron próprio; um segundo relógio para a mesma matéria-prima só criaria divergência de horário entre receita e custo no mesmo dia. O CMV roda ANTES do laço de consolidação: o laço consome o orçamento inteiro de 24 segundos nos dias pesados (medido: 24.001 ms) e, se o CMV viesse depois, rodaria sempre com o tempo esgotado e falharia calado. O argumento que sustenta a esteira: o custo médio já está no sistema (skus.custo, média móvel de 4 meses alimentada pela compra) e a quantidade vendida chega pela captura diária — depois de consolidar o dia, o custo do vendido é consequência, não há dado externo a esperar.',
      },
      {
        modulo: 'Lancamentos',
        titulo: 'CMV: recorte de geração é a competência inteira, nunca o dia isolado',
        regra:
          'DADO que se dispara a geração de CMV por venda (rota /backend/v1/cmv/gerar) para um dia, QUANDO se monta o recorte, ENTÃO o intervalo tem de começar no PRIMEIRO DIA DO MÊS daquele dia e terminar no dia desejado. A rota grava sempre na competência (dia 1º do mês) e apaga o que existe na faixa pedida; chamando de=09 e ate=09 ela apagaria ZERO registros — porque nada tem data 09 — e regravaria o mês inteiro, DUPLICANDO o custo. Com o recorte do mês a operação é idempotente: apaga os lançamentos cmv-venda da competência e recria com o mesmo total (provado em dez/26: 75 apagados, 75 criados, R$ 11.109,06 nas duas execuções). A rota também é protegida por token (VENDAS_CONSOLIDAR_TOKEN, na query ?token= ou no header x-iftoken): ela apaga e recria lançamento, e sem porteiro respondia 200 a qualquer POST do host interno.',
      },
    ]

    const antes = app.findRecordsByFilter(COL, 'id != ""', '', 0, 0).length
    let criadas = 0
    let jaExistiam = 0

    for (let i = 0; i < REGRAS.length; i++) {
      const r = REGRAS[i]
      let existentes = null
      try {
        existentes = app.findRecordsByFilter(COL, 'modulo = {:m} && titulo = {:t}', '', 1, 0, {
          m: r.modulo,
          t: r.titulo,
        })
      } catch (_) {
        existentes = null
      }
      if (existentes && existentes.length > 0) {
        jaExistiam++
        continue
      }
      const rec = new Record(col)
      rec.set('modulo', r.modulo)
      rec.set('titulo', r.titulo)
      rec.set('regra', r.regra)
      rec.set('status', 'Ativa')
      rec.set('origem', ORIGEM)
      rec.set('filial', '')
      app.save(rec)
      criadas++
    }

    const depois = app.findRecordsByFilter(COL, 'id != ""', '', 0, 0).length
    console.log(
      LOG +
        ' criadas=' +
        criadas +
        ' | ja_existiam=' +
        jaExistiam +
        ' | total ' +
        antes +
        ' -> ' +
        depois,
    )
    if (depois !== antes + criadas) {
      throw new Error(LOG + ' Contagem não fecha: ' + antes + ' + ' + criadas + ' != ' + depois)
    }
  },
  (app) => {
    const alvos = [
      {
        modulo: 'Lancamentos',
        titulo: 'CMV roda na esteira do cron de vendas, não em cron próprio',
      },
      {
        modulo: 'Lancamentos',
        titulo: 'CMV: recorte de geração é a competência inteira, nunca o dia isolado',
      },
    ]
    for (let i = 0; i < alvos.length; i++) {
      try {
        const rec = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:m} && titulo = {:t}',
          {
            m: alvos[i].modulo,
            t: alvos[i].titulo,
          },
        )
        if (rec) app.delete(rec)
      } catch (_) {
        /* já não existe */
      }
    }
  },
)
