// Seeds the `categorias` collection with all unique `grupo` values found in
// `mogo_tabela`. "Grupo" (mogo_tabela / imported spreadsheet) and "Categoria"
// (catalogos page) are the same concept commercially — both classify accounting
// accounts. This migration makes the categorias catalog mirror the grupos that
// already exist in mogo_tabela.
//
// Idempotent: a categoria with a given nome is only inserted when none exists yet.

migrate(
  (app) => {
    // Guard: nothing to do if either collection is missing.
    if (!app.hasTable('mogo_tabela') || !app.hasTable('categorias')) {
      return
    }

    const categoriasCol = app.findCollectionByNameOrId('categorias')

    // Pull every mogo_tabela record (small table, ~42 rows) and collect unique,
    // non-empty grupo values — preserving first-seen order.
    const mogoRecords = app.findRecordsByFilter('mogo_tabela', '1=1', '', 0, 0)
    const seen = {}
    const uniqueGrupos = []
    for (let i = 0; i < mogoRecords.length; i++) {
      const grupo = (mogoRecords[i].getString('grupo') || '').trim()
      if (grupo === '' || seen[grupo]) continue
      seen[grupo] = true
      uniqueGrupos.push(grupo)
    }

    for (let i = 0; i < uniqueGrupos.length; i++) {
      const nome = uniqueGrupos[i]

      // Idempotent: skip when a categoria with this nome already exists.
      try {
        app.findFirstRecordByData('categorias', 'nome', nome)
        continue
      } catch (_) {}

      const record = new Record(categoriasCol)
      record.set('nome', nome)
      record.set('ativo', true)
      app.save(record)
    }
  },
  (app) => {
    // Revert: remove only the categorias whose nome matches a mogo_tabela grupo,
    // leaving any manually-created categorias untouched.
    if (!app.hasTable('mogo_tabela') || !app.hasTable('categorias')) {
      return
    }

    const mogoRecords = app.findRecordsByFilter('mogo_tabela', '1=1', '', 0, 0)
    const grupoSet = {}
    for (let i = 0; i < mogoRecords.length; i++) {
      const grupo = (mogoRecords[i].getString('grupo') || '').trim()
      if (grupo !== '') grupoSet[grupo] = true
    }

    const categorias = app.findRecordsByFilter('categorias', '1=1', '', 0, 0)
    for (let i = 0; i < categorias.length; i++) {
      const nome = (categorias[i].getString('nome') || '').trim()
      if (grupoSet[nome]) {
        app.delete(categorias[i])
      }
    }
  },
)
