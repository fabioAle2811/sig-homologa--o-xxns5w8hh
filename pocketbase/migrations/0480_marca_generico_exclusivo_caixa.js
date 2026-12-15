migrate(
  (app) => {
    // ---- tipos_favorecido: exclusivo_caixa ----
    const perfis = app.findCollectionByNameOrId('tipos_favorecido')
    if (!perfis.fields.getByName('exclusivo_caixa')) {
      perfis.fields.add(new BoolField({ name: 'exclusivo_caixa' }))
    }
    app.save(perfis)

    // ---- fornecedores: exclusivo_caixa ----
    const fav = app.findCollectionByNameOrId('fornecedores')
    if (!fav.fields.getByName('exclusivo_caixa')) {
      fav.fields.add(new BoolField({ name: 'exclusivo_caixa' }))
    }
    app.save(fav)
  },
  (app) => {
    const perfis = app.findCollectionByNameOrId('tipos_favorecido')
    perfis.fields.removeByName('exclusivo_caixa')
    app.save(perfis)

    const fav = app.findCollectionByNameOrId('fornecedores')
    fav.fields.removeByName('exclusivo_caixa')
    app.save(fav)
  },
)
