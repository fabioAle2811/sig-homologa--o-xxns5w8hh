/// <reference path="../pb_data/types.d.ts" />

// 1733000044_unidades_kg_fracionaveis.js
//
// Decisão do dono 15/12/2026: na casa, "Unid" e "KG" indicam a GRANDEZA para a equipe —
// Unid não se divide, KG se fraciona (vale para sólido, líquido…). Não é conversão física.
//   - Cravo-da-Índia (3014503): segue "Unid".
//   - Papel Manteiga (4030466), Mult Dry (4031113), Mult Wash (4031114) e Azeite Salão (4030454):
//     contagem e consumo passam a "KG". Valores (saldo e parâmetros) não mudam.
// Roda em banco vazio. Down: no-op.

migrate(
  (app) => {
    const cods = [4030466, 4031113, 4031114, 4030454]
    let n = 0
    for (let i = 0; i < cods.length; i++) {
      try {
        const r = app.findFirstRecordByFilter('skus', 'codigo = {:c}', { c: cods[i] })
        r.set('unidade_contagem', 'KG')
        r.set('unidade_consumo', 'KG')
        app.save(r)
        n++
      } catch (_) {}
    }
    console.log('[1733000044] SKUs para KG: ' + n)
  },
  (app) => {},
)
