/// <reference path="../pb_data/types.d.ts" />

// mig 0302 — Reino de Hades: filial é RELATION (desenho novo, decisão do Fábio 24/10).
// Contexto: campo filial de vendas convertido de TEXT para relation→filiais; a conversão
// deixou 7.179 vendas órfãs (recuperadas via lote_id vendas-<slug>-<dia>). Esta regra
// blinda o desenho novo: NADA de filial texto em nenhum ponto da teia.

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')

    const seeds = [
      {
        modulo: 'Filiais',
        titulo: 'Filial é relation — nada de texto',
        regra:
          'DADO qualquer escrita ou consulta que envolva o campo filial (vendas, lancamentos, movimentacao_estoque, vendas_itens, recebiveis), QUANDO o código gravar ou filtrar por filial, ENTÃO o valor é SEMPRE o ID do registro na coleção filiais (Santo Disco=v14tbr3kz57k5xn, Spazio Santo Disco=alx0niqww620p6p, BSide=w1n3sddb1npjrwi, Matriz GSD=elhm9to6lwoi7ch) — nunca texto ("Santo Disco", "Spazio"); pontos de entrada que recebem nome/slug resolvem para ID antes de gravar (apelido oficial: "Spazio" → "Spazio Santo Disco"); leitores que agrupam (dashboard, consolidador) resolvem ID→nome para exibição e, durante a transição, aceitam fallback pelo slug do lote_id (vendas-<slug>-<dia>).',
        status: 'Ativa',
        origem: 'v0.0.1364 (resgate dashboard filial relation)',
        filial: '',
      },
    ]

    for (const seed of seeds) {
      let existing = null
      try {
        existing = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:modulo} && titulo = {:titulo}',
          { modulo: seed.modulo, titulo: seed.titulo },
        )
      } catch (_) {
        existing = null
      }

      if (existing) {
        existing.set('regra', seed.regra)
        existing.set('status', seed.status)
        existing.set('origem', seed.origem)
        app.save(existing)
      } else {
        const record = new Record(col, {
          modulo: seed.modulo,
          titulo: seed.titulo,
          regra: seed.regra,
          status: seed.status,
          origem: seed.origem,
          filial: seed.filial,
        })
        app.save(record)
      }
    }
  },
  (app) => {
    try {
      const record = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = "Filiais" && titulo = "Filial é relation — nada de texto"',
        {},
      )
      if (record) {
        app.delete(record)
      }
    } catch (_) {}
  },
)
