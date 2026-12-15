/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0277 (Reino de Hades — seed): regra de blindagem contra débito
 * manual em conta de receita.
 *
 * DADO um lançamento manual (sem lote_id) com tipo/natureza = Débito em conta
 *      do grupo RECEITAS
 * QUANDO não houver descrição E não houver documento
 * ENTÃO bloqueia a gravação (guard Cérbero lancamentos_guard_receita.js):
 *      débito em receita sem identificação distorce o DRE — a linha
 *      "Receita de Vendas" passa a somar créditos − débitos e fica maior que
 *      a Receita Bruta (caso real 19/10/2026: R$ 118,50 em 1000010 Vendas
 *      Fiado, sem descrição, inflando o DRE de out/26 em 118,50).
 *
 * Lançamento com lote_id (automação: consolidador, ingest iFood) passa livre —
 * tem dono e régua próprios. Com descrição OU documento preenchidos, passa
 * (identificado, julgável na conferência).
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')
    let existente = null
    try {
      existente = app.findFirstRecordByFilter(col, 'titulo = {:t}', {
        t: 'Lançamentos: débito em conta de receita exige identificação (guard Cérbero)',
      })
    } catch (_) {} // findFirstRecordByFilter lança "no rows" quando não existe — padrão 0191
    if (existente) return
    const rec = new Record(col)
    rec.set('titulo', 'Lançamentos: débito em conta de receita exige identificação (guard Cérbero)')
    rec.set(
      'regra',
      'DADO um lançamento manual (sem lote_id) com tipo/natureza = Débito em conta do grupo RECEITAS, QUANDO não houver descrição E não houver documento, ENTÃO a gravação é bloqueada com erro explicativo — débito em receita sem identificação distorce o DRE (a linha Receita de Vendas soma créditos − débitos e fica maior que a Receita Bruta). Lançamento de automação (com lote_id) passa livre; com descrição OU documento preenchidos, passa.',
    )
    rec.set('modulo', 'Lançamentos')
    rec.set(
      'origem',
      'Caso real 19/10/2026 — R$ 118,50 em 1000010 Vendas Fiado sem descrição (Fábio, 20/10/2026)',
    )
    rec.set('status', 'Ativa')
    rec.set('filial', '')
    app.save(rec)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('regras_negocio')
      const rec = app.findFirstRecordByFilter(col, 'titulo = {:t}', {
        t: 'Lançamentos: débito em conta de receita exige identificação (guard Cérbero)',
      })
      if (rec) app.delete(rec)
    } catch (_) {}
  },
)
