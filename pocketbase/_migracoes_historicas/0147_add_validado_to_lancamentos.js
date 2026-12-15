// 0147: campo validado em lancamentos — gate de revisão humana (Projeto Mercearia).
// Lançamentos criados por rotinas automáticas (varredor Mercearia, iFood) nascem
// validado=false (❌ vermelho na tela Lançamentos); o Fábio valida com 1 clique (✅).
// Lançamentos manuais e todo o histórico ficam validado=true (default true no add).
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')
    if (!col.fields.getByName('validado')) {
      col.fields.add(new BoolField({ name: 'validado' }))
    }
    app.save(col)

    // histórico: tudo que já existe é considerado validado
    app.db().newQuery('UPDATE lancamentos SET validado = TRUE WHERE validado = FALSE').execute()
  },
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')
    col.fields.removeByName('validado')
    app.save(col)
  },
)
