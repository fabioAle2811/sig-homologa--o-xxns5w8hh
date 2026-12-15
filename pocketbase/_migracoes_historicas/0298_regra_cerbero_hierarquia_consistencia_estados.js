migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')

    const seed = {
      modulo: 'Lancamentos',
      titulo: 'Hierarquia de consistência dos estados',
      regra:
        'DADO um lançamento liquidado e ou conciliado, QUANDO alguém tenta reabrir ou desvalidar, ENTÃO reabrir é permitido apenas quando o lançamento não está conciliado, exigindo desconciliação prévia, desvalidar é permitido apenas quando o lançamento não está liquidado e não está conciliado, exigindo reabertura prévia, a ordem de desmonte é desconciliar, depois reabrir, depois desvalidar, e as cercas valem na interface e no backend, inclusive por API direta e em lote.',
      status: 'Ativa',
      origem: 'v0.0.1316',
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
        { titulo: 'Hierarquia de consistência dos estados' },
      )
      if (record) {
        app.delete(record)
      }
    } catch (_) {}
  },
)
