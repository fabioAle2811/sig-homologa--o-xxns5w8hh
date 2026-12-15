/// <reference path="../pb_data/types.d.ts" />

// 1733000028_seed_hades_regua_custo_medio_4_meses.js
//
// Decisão do dono, 14/12/2026:
//   "Sobre a média, vamos manter 4 meses a fim de manter consistência com a
//    média móvel de 4 meses para custo de insumos em FT."
//
// POR QUE ISTO PRECISA SER LEI, e não anotação:
// havia uma tentação real de baixar o mínimo para 3 meses, porque o banco não
// tem histórico antes de set/2026 e a conta 4200004 Energia ficou sem
// referência com 3 meses (Spazio: 2.899,87 · 2.916,15 · 2.771,09). O dono
// RECUSOU na causa certa: a régua do indicador na grade de Lançamentos tem de
// falar a MESMA língua da média móvel de 4 meses que a ficha técnica usa para
// custo de insumo. Duas janelas diferentes no mesmo sistema produzem dois
// custos para o mesmo insumo — e aí a FT, a DRE e o indicador não fecham.
//
// A consequência aceita: enquanto não houver 4 meses fechados, o indicador
// fica MUDO com o motivo escrito ("N de 4 meses"). Indicador mudo e honesto
// vale mais que referência com 3 pontos que muda de opinião no mês seguinte.
//
// IDEMPOTENTE por (modulo + titulo). Down remove só o que esta migração criou.

migrate(
  (app) => {
    const COL = 'regras_negocio'
    const LOG = '[1733000028]'

    let col = null
    try {
      col = app.findCollectionByNameOrId(COL)
    } catch (_) {
      col = null
    }
    if (!col) {
      throw new Error(LOG + ' Abortado: coleção ' + COL + ' não existe.')
    }

    const ORIGEM = 'v0.0.2603 — decisão do dono 14/12/2026'

    const REGRAS = [
      {
        modulo: 'Lancamentos',
        titulo:
          'A janela do custo médio é de 4 meses — no indicador, na ficha técnica e no custo do insumo',
        regra:
          'DADO o cálculo de custo médio de um insumo ou produto, QUANDO se define a janela de histórico a considerar, ENTÃO a janela é de 4 MESES FECHADOS e é a MESMA em todos os lugares: ' +
          '(a) no indicador de custo médio da grade de Lançamentos (rota /backend/v1/lancamentos/referencia, motor CUSTO, janela de 4 meses para as compras do item); ' +
          '(b) na média móvel de 4 meses que a ficha técnica usa para custo de insumo; ' +
          '(c) no motor de custo móvel do lançamento (lancamentos_custo_movel.js). ' +
          'DADO que existam menos de 4 meses fechados de histórico, ENTÃO o indicador NÃO apresenta referência: mostra o motivo explícito no formato "N de 4 meses" e não sinaliza a linha. ' +
          'É PROIBIDO baixar o mínimo para 3 meses (ou qualquer outro número) para "destravar" um caso pontual: duas janelas diferentes no mesmo sistema produzem dois custos para o mesmo insumo, e então ficha técnica, DRE e indicador deixam de fechar entre si. ' +
          'A escassez de histórico é resolvida com DADO (importar os meses anteriores), nunca com régua mais frouxa. ' +
          'Caso que originou a regra: conta 4200004 Energia, 14/12/2026 — 3 meses fechados (Spazio 2.899,87 · 2.916,15 · 2.771,09) e indicador mudo por desenho.',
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
    try {
      const rec = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
        m: 'Lancamentos',
        t: 'A janela do custo médio é de 4 meses — no indicador, na ficha técnica e no custo do insumo',
      })
      if (rec) app.delete(rec)
    } catch (_) {
      /* já não existe */
    }
  },
)
