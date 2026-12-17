/// <reference path="../pb_data/types.d.ts" />

// 1700000205_custo_no_movimento_estoque.js — SOMENTE HOMOLOGAÇÃO (espelho de 1733000058 da produção)
//
// CUSTO NO MOVIMENTO DE ESTOQUE — decisão do dono, 17/12/2026.
//
// O filme (movimentacoes_estoque) guardava só QUANTIDADE. Sem custo no movimento não
// há valor de transferência entre filiais, divergência de contagem em R$, nem valor do
// estoque numa data passada (o valor de ontem era recalculado com o custo de hoje).
//
// 1. Três campos em movimentacoes_estoque:
//    - custo_unitario (number): custo de 1 unidade do item NA DATA do movimento,
//      na mesma unidade da quantidade;
//    - valor_total (number): quantidade × custo_unitario, com o sinal da quantidade.
//      No tipo ajuste (inventário) a quantidade é o saldo fixado, então valor_total
//      é o VALOR DO SALDO contado, não a diferença;
//    - custo_origem (select): de onde veio o custo — nota | media_4m | ultima_compra |
//      compra_posterior | estorno | sem_custo.
//    Nenhum é obrigatório: movimento sem custo continua sendo gravado.
// 2. CERBERO RULES SYNC: regra "Custo do movimento de estoque" no módulo Estoque.
//
// Quem carimba: hook estoque_custo_movimento.js (movimento novo) e a rota
// POST /backend/v1/estoque/backfill-custo-movimentos (movimentos antigos).
// Idempotente; roda em banco vazio. Down remove os campos e inativa a regra.

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('movimentacoes_estoque')
    if (!col.fields.getByName('custo_unitario')) {
      col.fields.add(new NumberField({ name: 'custo_unitario' }))
    }
    if (!col.fields.getByName('valor_total')) {
      col.fields.add(new NumberField({ name: 'valor_total' }))
    }
    if (!col.fields.getByName('custo_origem')) {
      col.fields.add(
        new SelectField({
          name: 'custo_origem',
          maxSelect: 1,
          values: [
            'nota',
            'media_4m',
            'ultima_compra',
            'compra_posterior',
            'estorno',
            'sem_custo',
          ],
        }),
      )
    }
    app.save(col)

    const regras = app.findCollectionByNameOrId('regras_negocio')
    const T = 'Custo do movimento de estoque'
    let rec = null
    try {
      rec = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
        m: 'Estoque',
        t: T,
      })
    } catch (_) {
      rec = new Record(regras)
      rec.set('modulo', 'Estoque')
      rec.set('titulo', T)
      rec.set('filial', '')
    }
    rec.set(
      'regra',
      'DADO qualquer movimento de estoque, QUANDO ele é criado, ENTÃO grava o custo unitário vigente NAQUELA DATA ' +
        '(custo_unitario), o valor (valor_total = quantidade × custo_unitario, com o sinal da quantidade) e a origem do custo (custo_origem). ' +
        'A régua é a MESMA da ficha técnica e do CMV por venda: média móvel ponderada de 4 meses das compras validadas do item ' +
        '(skus.custo; para produto, produtos.custo_medio). ' +
        'Origem por tipo de movimento: ' +
        '(1) ENTRADA DE NF (origem nfe, documento = id do lançamento) — custo da própria nota: valor_peso_kg quando houver, senão valor ÷ qtd do lançamento (custo_origem nota); ' +
        '(2) ESTORNO (documento estorno_<id>) — copia o custo do movimento estornado (custo_origem estorno); ' +
        '(3) VENDA, CONSUMO, PERDA, CORREÇÃO, TRANSFERÊNCIA e INVENTÁRIO — custo vigente do item: média de 4 meses (custo_origem media_4m) ou, sem compra na janela, a última compra (ultima_compra); ' +
        'sem nenhuma compra, custo 0 e custo_origem sem_custo. ' +
        'No INVENTÁRIO (tipo ajuste) a quantidade é o saldo fixado: valor_total é o valor do saldo contado. ' +
        'O custo é carimbado no movimento e NÃO muda depois: mudar a média não reescreve o passado. ' +
        'Movimentos anteriores a 17/12/2026 recebem o custo pela rota POST /backend/v1/estoque/backfill-custo-movimentos, com a média de 4 meses ATÉ A DATA de cada movimento ' +
        '(sem compra até a data, a primeira compra posterior, custo_origem compra_posterior). ' +
        'O custo é do grupo, não por filial. A venda é baixada pelo cron no dia seguinte: o custo carimbado é o do processamento da baixa.',
    )
    rec.set('status', 'Ativa')
    rec.set('origem', 'decisão do dono 17/12/2026 — custo no movimento (régua média 4 meses; backfill do passado)')
    app.save(rec)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('movimentacoes_estoque')
    const nomes = ['custo_unitario', 'valor_total', 'custo_origem']
    for (let i = 0; i < nomes.length; i++) {
      const f = col.fields.getByName(nomes[i])
      if (f) col.fields.removeById(f.id)
    }
    app.save(col)
    try {
      const rec = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
        m: 'Estoque',
        t: 'Custo do movimento de estoque',
      })
      rec.set('status', 'Inativa')
      app.save(rec)
    } catch (_) {}
  },
)
