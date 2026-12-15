migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')

    const seed = {
      modulo: 'Lancamentos',
      titulo: 'Aviso de choque: NF com rascunho automático ativo',
      regra:
        'DADO um lote manual de lançamento para uma NF, QUANDO já existe rascunho automático ativo da mesma nota e favorecido, ENTÃO o sistema exige confirmação explícita antes de salvar, avisando o risco de duplicata na DRE, e todo lote de importação em lote grava registro no histórico de recebimentos automáticos.',
      status: 'Ativa',
      origem: 'v0.0.1314',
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
        'modulo = "Lancamentos" && titulo = {:titulo}',
        { titulo: 'Aviso de choque: NF com rascunho automático ativo' },
      )
      if (record) {
        app.delete(record)
      }
    } catch (_) {}
  },
)
