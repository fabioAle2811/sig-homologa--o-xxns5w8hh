migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')

    const modulo = 'Lancamentos'
    const titulo = 'Aba DRE de vendas: cláusula exclusiva de inclusão sem exclusão'
    const origem = 'v0.0.1128'
    const status = 'Ativa'
    const novaRegra =
      'DADO o flag somente_dre_vendas ativo na aba DRE de vendas da tela /lancamentos, QUANDO buildLancamentoFilterString montar o filtro de busca, ENTÃO anexa APENAS a cláusula de inclusão DRE que exige (lote_id ~ "dre-vendas-" || lote_id ~ "ifood-"), e NÃO anexa as cláusulas de exclusão de vendas (banco-vendas, dre-vendas, ifood, liq-recebiveis), garantindo que as linhas DRE não sejam ocultadas por contradição lógica, inclusive as linhas de Assinadas.'

    // Verificar existência antes de inserir (idempotente)
    let existing = null
    try {
      existing = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && (titulo = {:titulo} || titulo ~ "DRE de vendas" || regra ~ "somente_dre_vendas")',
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
      existing.set('filial', '')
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
    try {
      const record = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = "Lancamentos" && (titulo = "Aba DRE de vendas: cláusula exclusiva de inclusão sem exclusão" || regra ~ "somente_dre_vendas")',
      )
      if (record) {
        app.delete(record)
      }
    } catch (_) {}
  },
)
