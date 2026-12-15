/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0204: campo `id_ped` (text) na coleção vendas_itens.
 *
 * Motivo (bug das gêmeas, 10/10): vendas_itens era alimentado pelo rel 24,
 * cujo val2 é PREÇO DE TABELA e DUPLICA meia-pizza (1 linha por sabor com o
 * preço cheio) — somas falsas (3× "230,00" em 04/10 SD) envenenaram a
 * evidência do agente. A captura passa ao rel 3 (valores reais, inclui taxa
 * de serviço e itens não-pizza) e o rel 3 traz idPed — guardar para joins
 * determinísticos (recebíveis F360, conciliação).
 *
 * Down: remove o campo.
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('vendas_itens')
    col.fields.add(
      new TextField({
        name: 'id_ped',
        max: 20,
      }),
    )
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('vendas_itens')
    col.fields.removeByName('id_ped')
    app.save(col)
  },
)
