/// <reference path="../pb_data/types.d.ts" />

// 1733000039_parametros_grupo_compra_tolerancia.js
//
// Lista de Compras (decisões do dono, 14/12/2026):
//   - grupo_compra (texto): o "fornecedor" como a planilha agrupa a compra — Atacadistas,
//     Cotação, Frexco… e também "Spazio"/"Santo Disco", que é PEDIDO DE TRANSFERÊNCIA entre
//     filiais; sai na mesma lista, agrupado, para ir ao grupo de WhatsApp da semana.
//   - tolerancia_lote (número): abaixo de tolerancia × Econômica não se compra. Cada planilha
//     tem a sua: CheckListN (Santo Disco) 0,10 com 6 dias; CheckListSSD25 (Spazio) 0,12 com 7.
// Backfill da Santo Disco (carga 1733000038): grupo_compra tirado da observação
// "Fornecedor na planilha: X" e tolerância 0,10. Roda em banco vazio. Down remove os campos.

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('parametros_reposicao')
    if (!col.fields.getByName('grupo_compra')) {
      col.fields.add(new TextField({ name: 'grupo_compra' }))
    }
    if (!col.fields.getByName('tolerancia_lote')) {
      col.fields.add(new NumberField({ name: 'tolerancia_lote' }))
    }
    app.save(col)

    let n = 0
    try {
      const l = app.findRecordsByFilter('parametros_reposicao', 'origem = {:o}', '', 0, 0, {
        o: 'CheckListN aba 12.12.26 (carga 14/12/2026)',
      })
      for (let i = 0; i < l.length; i++) {
        const r = l[i]
        const obs = r.getString('observacao')
        const m = obs.match(/Fornecedor na planilha: ([^|]+)/)
        if (m && !r.getString('grupo_compra')) r.set('grupo_compra', m[1].trim())
        if (!(Number(r.get('tolerancia_lote')) > 0)) r.set('tolerancia_lote', 0.1)
        app.save(r)
        n++
      }
    } catch (_) {}
    console.log('[1733000039] backfill Santo Disco: ' + n)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('parametros_reposicao')
    const a = col.fields.getByName('grupo_compra')
    if (a) col.fields.removeById(a.id)
    const b = col.fields.getByName('tolerancia_lote')
    if (b) col.fields.removeById(b.id)
    app.save(col)
  },
)
