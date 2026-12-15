// Server-side route: POST /backend/v1/plano-contas/create-n3-receitas-deducoes
// Cria contas N3 sob as contas N2 existentes de Receitas e Deducoes na colecao plano_contas_itens
// Endpoint idempotente

routerAdd('POST', '/backend/v1/plano-contas/create-n3-receitas-deducoes', (e) => {
  try {
    const planoCol = $app.findCollectionByNameOrId('plano_contas_itens')

    // Step A — FIND PARENT RECORDS (colecao plano_contas_itens)
    // 1. O registro N2 com codigo = 1000001 ("Receita de Vendas"). Guardar id e nome.
    let parentVendas = null
    try {
      parentVendas = $app.findFirstRecordByData('plano_contas_itens', 'codigo', 1000001)
    } catch (_) {
      parentVendas = null
    }

    // 2. Todos os N2 onde conta_pai_codigo = 1900000 ("RECEITAS NAO OPERACIONAIS"). Guardar ids, codigos e nomes.
    let n2NaoOperacionais = []
    try {
      n2NaoOperacionais = $app.findRecordsByFilter(
        'plano_contas_itens',
        'nivel = 2 && conta_pai_codigo = 1900000',
        'codigo',
        0,
        0,
      )
    } catch (errNaoOp) {
      console.warn('[create-n3-receitas-deducoes] Erro ao buscar N2 de 1900000:', errNaoOp)
      n2NaoOperacionais = []
    }

    // 3. Todos os N2 onde conta_pai_codigo = 2000000 ("DEDUCOES DA RECEITA"). Guardar ids, codigos e nomes.
    let n2Deducoes = []
    try {
      n2Deducoes = $app.findRecordsByFilter(
        'plano_contas_itens',
        'nivel = 2 && conta_pai_codigo = 2000000',
        'codigo',
        0,
        0,
      )
    } catch (errDed) {
      console.warn('[create-n3-receitas-deducoes] Erro ao buscar N2 de 2000000:', errDed)
      n2Deducoes = []
    }

    let totalCreated = 0
    let totalSkipped = 0

    // Step B — CREATE N3 sob Receita de Vendas (codigo 1000001): criar 10 registros N3
    if (parentVendas) {
      const parentVendasId = parentVendas.id
      const parentVendasNome = parentVendas.getString('nome') || 'Receita de Vendas'

      const itensReceitaVendas = [
        { codigo: 1000002, nome: 'Dinheiro' },
        { codigo: 1000003, nome: 'PIX/Transferencia' },
        { codigo: 1000004, nome: 'Cartao de Debito' },
        { codigo: 1000005, nome: 'Cartao de Credito' },
        { codigo: 1000006, nome: 'Market Places (online)' },
        { codigo: 1000007, nome: 'Vale Refeicao' },
        { codigo: 1000008, nome: 'Vendas Externas (eventos)' },
        { codigo: 1000009, nome: 'Dark Kitchen' },
        { codigo: 1000010, nome: 'Vendas Fiado' },
        { codigo: 1000011, nome: 'Outras Entradas' },
      ]

      for (let i = 0; i < itensReceitaVendas.length; i++) {
        const item = itensReceitaVendas[i]

        // Step E — IDEMPOTENCIA: verificar se ja existe registro com o mesmo codigo
        let existing = null
        try {
          existing = $app.findFirstRecordByData('plano_contas_itens', 'codigo', item.codigo)
        } catch (_) {
          existing = null
        }

        if (existing) {
          totalSkipped++
          continue
        }

        const record = new Record(planoCol)
        record.set('nivel', 3)
        record.set('tipo', 'Sintetica')
        record.set('natureza', 'Receita')
        record.set('grupo', 'RECEITAS')
        record.set('ativo', true)
        record.set('habilita_compromissos', true)
        record.set('conta_pai_codigo', 1000001)
        record.set('conta_pai_nome', parentVendasNome)
        record.set('conta_pai', parentVendasId)
        record.set('codigo', item.codigo)
        record.set('nome', item.nome)
        record.set('chave_contabil', item.codigo)
        record.set('chave_nome', item.nome)
        record.set('ordem', 0)

        $app.save(record)
        totalCreated++
      }
    } else {
      console.warn(
        '[create-n3-receitas-deducoes] Conta pai N2 1000001 (Receita de Vendas) nao encontrada.',
      )
    }

    // Step C — CREATE N3 sob RECEITAS NAO OPERACIONAIS:
    // para cada N2 encontrado com conta_pai_codigo=1900000, criar N3 com codigo = codigo do N2 + 100, nome = mesmo nome do N2
    for (let j = 0; j < n2NaoOperacionais.length; j++) {
      const n2 = n2NaoOperacionais[j]
      const n2Id = n2.id
      const n2Codigo = Number(n2.get('codigo'))
      const n2Nome = n2.getString('nome')

      const n3Codigo = n2Codigo + 100
      const n3Nome = n2Nome

      // Step E — IDEMPOTENCIA
      let existing = null
      try {
        existing = $app.findFirstRecordByData('plano_contas_itens', 'codigo', n3Codigo)
      } catch (_) {
        existing = null
      }

      if (existing) {
        totalSkipped++
        continue
      }

      const record = new Record(planoCol)
      record.set('nivel', 3)
      record.set('tipo', 'Sintetica')
      record.set('natureza', 'Receita')
      record.set('grupo', 'RECEITAS')
      record.set('ativo', true)
      record.set('habilita_compromissos', true)
      record.set('conta_pai_codigo', n2Codigo)
      record.set('conta_pai_nome', n2Nome)
      record.set('conta_pai', n2Id)
      record.set('codigo', n3Codigo)
      record.set('nome', n3Nome)
      record.set('chave_contabil', n3Codigo)
      record.set('chave_nome', n3Nome)
      record.set('ordem', 0)

      $app.save(record)
      totalCreated++
    }

    // Step D — CREATE N3 sob DEDUCOES DA RECEITA:
    // para cada N2 encontrado com conta_pai_codigo=2000000, criar N3 com codigo = codigo do N2 + 1000, nome = mesmo nome do N2
    for (let k = 0; k < n2Deducoes.length; k++) {
      const n2 = n2Deducoes[k]
      const n2Id = n2.id
      const n2Codigo = Number(n2.get('codigo'))
      const n2Nome = n2.getString('nome')

      const n3Codigo = n2Codigo + 1000
      const n3Nome = n2Nome

      // Step E — IDEMPOTENCIA
      let existing = null
      try {
        existing = $app.findFirstRecordByData('plano_contas_itens', 'codigo', n3Codigo)
      } catch (_) {
        existing = null
      }

      if (existing) {
        totalSkipped++
        continue
      }

      const record = new Record(planoCol)
      record.set('nivel', 3)
      record.set('tipo', 'Sintetica')
      record.set('natureza', 'Deducao')
      record.set('grupo', 'DEDUCOES')
      record.set('ativo', true)
      record.set('habilita_compromissos', true)
      record.set('conta_pai_codigo', n2Codigo)
      record.set('conta_pai_nome', n2Nome)
      record.set('conta_pai', n2Id)
      record.set('codigo', n3Codigo)
      record.set('nome', n3Nome)
      record.set('chave_contabil', n3Codigo)
      record.set('chave_nome', n3Nome)
      record.set('ordem', 0)

      $app.save(record)
      totalCreated++
    }

    // Step F — RESPOSTA: JSON com totalCreated, totalSkipped e message PT-BR
    return e.json(200, {
      totalCreated: totalCreated,
      totalSkipped: totalSkipped,
      message:
        totalCreated + ' contas N3 criadas e habilitadas. ' + totalSkipped + ' contas ja existiam.',
    })
  } catch (err) {
    console.error('[create-n3-receitas-deducoes] Erro ao criar contas N3:', err)
    return e.json(500, {
      message: 'Nao foi possivel criar as contas N3.',
    })
  }
})
