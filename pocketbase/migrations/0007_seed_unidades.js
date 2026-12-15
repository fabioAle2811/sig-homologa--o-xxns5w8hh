migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('unidades')

    const seeds = [
      { nome: 'Santo Disco', tipo: 'Misto', ativa: true },
      { nome: 'Spazio Santo Disco', tipo: 'Misto', ativa: true },
      { nome: 'BSide', tipo: 'Misto', ativa: false },
    ]

    seeds.forEach((s) => {
      // Idempotent — skip if a record with this nome already exists.
      try {
        app.findFirstRecordByData('unidades', 'nome', s.nome)
        return
      } catch (_) {}

      const record = new Record(col)
      record.set('nome', s.nome)
      record.set('tipo', s.tipo)
      record.set('ativa', s.ativa)
      app.save(record)
    })
  },
  (app) => {
    const nomes = ['Santo Disco', 'Spazio Santo Disco', 'BSide']
    nomes.forEach((nome) => {
      try {
        const record = app.findFirstRecordByData('unidades', 'nome', nome)
        app.delete(record)
      } catch (_) {}
    })
  },
)
