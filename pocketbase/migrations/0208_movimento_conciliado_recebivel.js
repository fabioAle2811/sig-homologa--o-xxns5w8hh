/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0208: campo `conciliado_recebivel` em movimentos_extrato (Opção C).
 *
 * `conciliado_com` em movimentos_extrato é relation → LANCAMENTOS (legado) —
 * gravar id de recebível nele quebra ("Failed to find all relation records").
 * A conciliação direta recebível × extrato usa o campo PRÓPRIO:
 *   - movimento.conciliado_recebivel (relation → recebiveis)
 *   - recebivel.conciliado_com (relation → movimentos_extrato, mig 0207)
 *
 * Down: remove o campo.
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('movimentos_extrato')
    const recs = app.findCollectionByNameOrId('recebiveis')

    col.fields.add(
      new RelationField({
        name: 'conciliado_recebivel',
        collectionId: recs.id,
        maxSelect: 1,
      }),
    )
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('movimentos_extrato')
    try {
      col.fields.removeByName('conciliado_recebivel')
    } catch (err) {}
    app.save(col)
  },
)
