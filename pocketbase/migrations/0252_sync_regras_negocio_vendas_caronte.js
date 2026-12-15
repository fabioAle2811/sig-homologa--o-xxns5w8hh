migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')

    // STEP 1: Revogar a regra desatualizada se existir e ainda não estiver revogada
    try {
      const outdated = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && titulo = {:titulo}',
        {
          modulo: 'Lancamentos',
          titulo: 'Vendas só aparecem com modalidade Assinada',
        },
      )
      if (outdated && outdated.get('status') !== 'Revogada') {
        outdated.set('status', 'Revogada')
        app.save(outdated)
      }
    } catch (_) {}

    // STEP 2: Criar a regra atualizada (idempotente)
    let existingNew = null
    try {
      existingNew = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && titulo = {:titulo}',
        {
          modulo: 'Lancamentos',
          titulo: 'Vendas consolidadas fora do diário; assinada-vendas 1:1 visível',
        },
      )
    } catch (_) {
      existingNew = null
    }

    if (!existingNew) {
      const record = new Record(col, {
        modulo: 'Lancamentos',
        titulo: 'Vendas consolidadas fora do diário; assinada-vendas 1:1 visível',
        status: 'Ativa',
        filial: '',
        origem: 'v0.0.1112, revisão Caronte da regra v0.0.1050',
        regra:
          'DADO um lançamento de venda gerado por consolidação, com lote_id com prefixo banco-vendas-, dre-vendas-, ifood- ou liq-recebiveis-, QUANDO listar em /lancamentos, ENTÃO o registro fica fora do diário por padrão, independentemente da modalidade, e é visível pelos toggles e abas de DRE e Conciliação. DADO um lançamento de venda 1:1 com lote_id com prefixo assinada-vendas-, QUANDO listar em /lancamentos, ENTÃO o registro aparece sempre no diário. Lançamentos que não são de venda aparecem sempre, independente da modalidade.',
      })
      app.save(record)
    }
  },
  (app) => {
    // Reverter STEP 2: remover o novo registro
    try {
      const created = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && titulo = {:titulo}',
        {
          modulo: 'Lancamentos',
          titulo: 'Vendas consolidadas fora do diário; assinada-vendas 1:1 visível',
        },
      )
      if (created) {
        app.delete(created)
      }
    } catch (_) {}

    // Reverter STEP 1: restaurar status para 'Ativa'
    try {
      const outdated = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && titulo = {:titulo}',
        {
          modulo: 'Lancamentos',
          titulo: 'Vendas só aparecem com modalidade Assinada',
        },
      )
      if (outdated && outdated.get('status') === 'Revogada') {
        outdated.set('status', 'Ativa')
        app.save(outdated)
      }
    } catch (_) {}
  },
)
