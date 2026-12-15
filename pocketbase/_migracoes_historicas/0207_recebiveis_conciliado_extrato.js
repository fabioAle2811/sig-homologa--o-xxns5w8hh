/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0207: conciliação bancária DIRETA recebível × extrato (Opção C).
 *
 * Modelo do Fábio (11/10): "Vendas = DRE e Bancos para conciliação.
 * Lançamentos apenas Débitos e Créditos (exceto Vendas). As contas Banco
 * abastecem: Conciliados e Lançamentos (exceto transferências e Vendas)."
 *
 * O lançamento intermediário "Liquidação <adquirente>" (lotes liq-recebiveis-*)
 * sai da teia — a entrada bancária da operadora concilia DIRETO com o
 * movimento do extrato, sem passar pelo diário.
 *
 * Campos novos em `recebiveis`:
 *  - conciliado_com : relation → movimentos_extrato (o movimento bancário que
 *                     pagou este recebível)
 *  - conciliado_em  : date (quando o vínculo foi feito)
 *  - conciliado_via : text (auto | manual)
 *
 * Down: remove os 3 campos.
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('recebiveis')

    const movs = app.findCollectionByNameOrId('movimentos_extrato')

    col.fields.add(
      new RelationField({
        name: 'conciliado_com',
        collectionId: movs.id,
        maxSelect: 1,
      }),
    )
    col.fields.add(new DateField({ name: 'conciliado_em' }))
    col.fields.add(new TextField({ name: 'conciliado_via', max: 20 }))

    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('recebiveis')
    try {
      col.fields.removeByName('conciliado_com')
    } catch (err1) {}
    try {
      col.fields.removeByName('conciliado_em')
    } catch (err2) {}
    try {
      col.fields.removeByName('conciliado_via')
    } catch (err3) {}
    app.save(col)
  },
)
