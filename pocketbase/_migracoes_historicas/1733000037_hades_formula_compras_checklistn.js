/// <reference path="../pb_data/types.d.ts" />

// 1733000037_hades_formula_compras_checklistn.js
//
// CERBERO RULES SYNC — 14/12/2026: a fórmula da Lista de Compras foi conferida nas
// fórmulas da CheckListN (aba 12.12.26) e corrigida: cobertura de 6 dias (não 7),
// "Dia" é a MÉDIA diária (sem margem embutida), Regular arredondado em 1 casa e
// tolerância de 10% da Econômica (abaixo dela não se compra). Conferência: a fórmula
// do SIG reproduz 270 de 285 linhas da aba principal e 93 de 93 da aba de bebidas; as
// 15 restantes têm o Regular digitado à mão na planilha. Só texto de regra.

migrate(
  (app) => {
    const titulo = 'Necessidade de compra por filial (fase 1: fórmula da planilha)'
    const rc = app.findCollectionByNameOrId('regras_negocio')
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
        'REGULAR = Mínimo + Dia × dias de cobertura − ESTOQUE, arredondado em 1 casa, nunca negativo; ' +
        'COMPRAR = 0 se REGULAR = 0 ou se REGULAR for no máximo 10% da Econômica; senão o maior entre REGULAR e Econômica. ' +
        '"Dia" é a média diária de consumo; cobertura padrão 6 dias (fórmulas da CheckListN, conferidas em 14/12/2026). ' +
        'Fase 1: parâmetros importados da planilha CheckListN; fase 2 (roadmap): Dia calculado pelo consumo real do SIG (vendas pela ficha técnica, consumo, perdas). ' +
        'A contagem semanal não é movimento (não altera saldo); aqui ela é a leitura de partida. Itens de Produção (preparos) não entram na lista de compras.',
    )
    rec.set('status', 'Ativa')
    rec.set('origem', 'decisão do dono 14/12/2026 — fórmula conferida na CheckListN')
    app.save(rec)
  },
  (_app) => {},
)
