// 1733000013_ifood_fin_sales_filial_relacao
//
// Correção da 1733000012 (11/12/2026).
//
// O campo `filial` nasceu como SELECT com os rótulos ['Santo Disco', ...],
// mas a convenção da casa — e a coleção irmã `ifood_fin_events` — usa
// RELAÇÃO para `filiais` guardando o ID. Resultado: o hook tentou gravar
// `v14tbr3kz57k5xn` num select e o PocketBase recusou com
// "filial: Invalid value v14tbr3kz57k5xn".
//
// Remove o campo select e cria a relação, apontando para `filiais`.
// A coleção está vazia (nenhum registro com sale_id chegou a ser gravado),
// então não há dado a migrar.

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('ifood_fin_sales')
    if (!col) throw new Error('Coleção ifood_fin_sales não existe.')

    // confere que não há dado antes de mexer no schema
    const todos = app.findRecordsByFilter('ifood_fin_sales', '', '', 0, 0)
    for (let i = 0; i < todos.length; i++) {
      if (String(todos[i].get('sale_id') || '').trim()) {
        throw new Error('Abortado: há registro com sale_id. Não mexer no schema agora.')
      }
    }

    const filiais = app.findCollectionByNameOrId('filiais')

    try {
      col.fields.removeByName('filial')
    } catch (_) {}

    col.fields.add(
      new RelationField({
        name: 'filial',
        required: true,
        maxSelect: 1,
        collectionId: filiais.id,
        cascadeDelete: false,
      }),
    )

    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('ifood_fin_sales')
    try {
      col.fields.removeByName('filial')
    } catch (_) {}
    col.fields.add(
      new SelectField({
        name: 'filial',
        required: true,
        maxSelect: 1,
        values: ['Santo Disco', 'Spazio', 'BSide'],
      }),
    )
    app.save(col)
  },
)
