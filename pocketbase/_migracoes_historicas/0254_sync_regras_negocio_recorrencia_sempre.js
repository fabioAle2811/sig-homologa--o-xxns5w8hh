migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')

    const modulo = 'Lancamentos'
    const titulo = 'Motor de recorrência Sempre: anti-recursão e clonagem de competência'
    const origem = 'v0.0.467, revisão v0.0.1126'
    const status = 'Ativa'
    const novaRegra =
      'DADO um lançamento criado com recorrencia Sempre, QUANDO acionar o motor de recorrência, ENTÃO o backfill de ocorrências roda APENAS quando o lançamento criado é a origem de uma série nova (não traz recorrencia_id); ocorrências geradas nascem com recorrencia_id e não disparam o motor; data_competencia é clonada da origem com clamp de dia para o fim do mês, tanto no hook after-create quanto no cron diário.'

    // 1. Verificar se já existe regra com o mesmo título ou de recorrência do módulo Lancamentos
    let existing = null
    try {
      existing = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && (titulo = {:titulo} || titulo ~ "recorrência" || titulo ~ "Recorrência" || titulo ~ "recorrencia" || titulo ~ "Recorrencia" || regra ~ "recorrência Sempre" || regra ~ "recorrencia Sempre")',
        {
          modulo: modulo,
          titulo: titulo,
        },
      )
    } catch (_) {
      existing = null
    }

    if (existing) {
      existing.set('titulo', titulo)
      existing.set('regra', novaRegra)
      existing.set('status', status)
      existing.set('origem', origem)
      app.save(existing)
    } else {
      const record = new Record(col, {
        modulo: modulo,
        titulo: titulo,
        regra: novaRegra,
        status: status,
        origem: origem,
        filial: '',
      })
      app.save(record)
    }
  },
  (app) => {
    // Reverter para o texto anterior se foi criado nesta migração
    try {
      const record = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = "Lancamentos" && titulo = "Motor de recorrência Sempre: anti-recursão e clonagem de competência"',
      )
      if (record) {
        app.delete(record)
      }
    } catch (_) {}
  },
)
