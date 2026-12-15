migrate(
  (app) => {
    const planoCol = app.findCollectionByNameOrId('plano_contas_itens')

    // 1. Localizar o produto Vitta
    let produtoVitta = null
    try {
      produtoVitta = app.findFirstRecordByData('produtos', 'codigo', 3000150)
    } catch (_) {
      try {
        produtoVitta = app.findFirstRecordByData('produtos', 'nome', 'Vitta')
      } catch (e) {
        console.warn('[0105_backfill_n4_vitta] Produto Vitta nao encontrado:', e)
        return
      }
    }

    if (!produtoVitta) {
      console.warn('[0105_backfill_n4_vitta] Produto Vitta nao encontrado.')
      return
    }

    const vittaId = produtoVitta.id
    const vittaNome = produtoVitta.getString('nome') || 'Vitta'
    const vittaCodigo = Number(produtoVitta.get('codigo')) || 3000150
    const vittaAtivo = produtoVitta.get('ativo') !== false
    const planoContaPaiId = (produtoVitta.getString('plano_conta_pai') || '').trim()

    // 2. Idempotência: verificar se já existe espelho N4 para o Vitta (por origem_id ou por código)
    try {
      const existingByOrigem = app.findFirstRecordByData('plano_contas_itens', 'origem_id', vittaId)
      if (existingByOrigem) {
        console.log(
          '[0105_backfill_n4_vitta] Espelho N4 para Vitta ja existe por origem_id (id=' +
            existingByOrigem.id +
            '). Pulando criacao.',
        )
        return
      }
    } catch (_) {}

    // 3. Localizar o pai N3 (PIZZAS)
    let n3Pai = null
    if (planoContaPaiId) {
      try {
        n3Pai = app.findRecordById('plano_contas_itens', planoContaPaiId)
      } catch (_) {
        n3Pai = null
      }
    }

    if (!n3Pai) {
      try {
        n3Pai = app.findFirstRecordByData('plano_contas_itens', 'codigo', 3000100)
      } catch (_) {
        try {
          n3Pai = app.findFirstRecordByData('plano_contas_itens', 'nome', 'PIZZAS')
        } catch (errPai) {
          console.error('[0105_backfill_n4_vitta] Conta pai PIZZAS nao encontrada:', errPai)
          return
        }
      }
    }

    if (!n3Pai) {
      console.error('[0105_backfill_n4_vitta] Impossivel criar N4 sem pai PIZZAS.')
      return
    }

    const n3Id = n3Pai.id
    const n3Codigo = Number(n3Pai.get('codigo'))
    const n3Nome = n3Pai.getString('nome')
    const n3ChaveContabil = n3Pai.get('chave_contabil')
    const n3ChaveNome = n3Pai.getString('chave_nome')
    const n3Natureza = n3Pai.getString('natureza')
    const n3Grupo = n3Pai.getString('grupo')
    const n3UnidadePadrao = n3Pai.getString('unidade_padrao')

    // 4. Determinar código livre na faixa do pai
    let targetCodigo = 3000150
    try {
      const existingByCodigo = app.findFirstRecordByData(
        'plano_contas_itens',
        'codigo',
        targetCodigo,
      )
      if (existingByCodigo) {
        // Se já existe e pertencer a Vitta, nada a fazer
        if (existingByCodigo.getString('origem_id') === vittaId) {
          console.log(
            '[0105_backfill_n4_vitta] Registro N4 com codigo 3000150 ja pertence ao produto Vitta.',
          )
          return
        }

        // Se ocupado por outro registro, encontrar o próximo livre na faixa do pai
        const children = app.findRecordsByFilter(
          'plano_contas_itens',
          "conta_pai = '" + n3Id.replace(/'/g, "\\'") + "'",
          '-codigo',
          1,
          0,
        )
        if (children && children.length > 0) {
          const maxCodigo = Number(children[0].get('codigo'))
          if (!isNaN(maxCodigo) && maxCodigo >= targetCodigo) {
            targetCodigo = maxCodigo + 1
          }
        }
      }
    } catch (_) {
      // targetCodigo 3000150 está livre
    }

    // 5. Criar registro N4 no banco
    const record = new Record(planoCol)
    record.set('nivel', 4)
    record.set('conta_pai', n3Id)
    record.set('conta_pai_codigo', n3Codigo)
    record.set('conta_pai_nome', n3Nome)
    record.set('nome', vittaNome)
    record.set('codigo', targetCodigo)
    record.set('chave_contabil', n3ChaveContabil)
    record.set('chave_nome', n3ChaveNome)
    record.set('natureza', n3Natureza)
    record.set('grupo', n3Grupo)
    record.set('tipo', 'Analitica')
    record.set('origem_tipo', 'produto')
    record.set('origem_id', vittaId)
    record.set('ativo', vittaAtivo)
    record.set('ordem', vittaCodigo)
    if (n3UnidadePadrao) {
      record.set('unidade_padrao', n3UnidadePadrao)
    }

    app.save(record)
    console.log(
      '[0105_backfill_n4_vitta] Registro N4 para Vitta criado com sucesso. Codigo: ' + targetCodigo,
    )
  },
  (app) => {
    try {
      const record = app.findFirstRecordByData('plano_contas_itens', 'codigo', 3000150)
      if (record && record.getString('origem_tipo') === 'produto') {
        app.delete(record)
      }
    } catch (_) {}
  },
)
