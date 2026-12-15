migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')

    const seed = {
      modulo: 'Governanca',
      titulo: 'Cadastros First — dados de negocio nunca hardcoded',
      regra:
        'DADO qualquer valor que represente dado de negócio gerenciável, QUANDO o código precisar desse valor, ENTÃO o valor é lido de uma coleção de Cadastros e nunca escrito como lista literal no código, sendo que listas repetidas em mais de um arquivo são defeito por definição e devem ser consolidadas na coleção de gestão correspondente antes do commit, mapeamentos entre sistemas vivem como campo de registro na própria coleção e nunca como mapa local em hooks, e enums fixos de fluxo do sistema são modelados como campos Select no schema da coleção.',
      status: 'Ativa',
      origem: 'v0.0.1389',
      filial: '',
    }

    let existing = null
    try {
      existing = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && (titulo = {:titulo} || titulo ~ {:tituloBusca})',
        {
          modulo: seed.modulo,
          titulo: seed.titulo,
          tituloBusca: seed.titulo,
        },
      )
    } catch (_) {
      existing = null
    }

    if (existing) {
      existing.set('modulo', seed.modulo)
      existing.set('titulo', seed.titulo)
      existing.set('regra', seed.regra)
      existing.set('status', seed.status)
      existing.set('origem', seed.origem)
      existing.set('filial', seed.filial)
      app.save(existing)
    } else {
      const record = new Record(col, {
        modulo: seed.modulo,
        titulo: seed.titulo,
        regra: seed.regra,
        status: seed.status,
        origem: seed.origem,
        filial: seed.filial,
      })
      app.save(record)
    }
  },
  (app) => {
    try {
      const record = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && titulo = {:titulo}',
        {
          modulo: 'Governanca',
          titulo: 'Cadastros First — dados de negocio nunca hardcoded',
        },
      )
      if (record) {
        app.delete(record)
      }
    } catch (_) {}
  },
)
