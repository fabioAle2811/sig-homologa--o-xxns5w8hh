migrate(
  (app) => {
    const planoCol = app.findCollectionByNameOrId('plano_contas_itens')

    // 1. Localizar conta pai 3010100 (OUTROS CUSTOS)
    let paiRecord = null
    try {
      paiRecord = app.findRecordById('plano_contas_itens', 'gde1kncrutq63n0')
    } catch (_) {
      try {
        paiRecord = app.findFirstRecordByData('plano_contas_itens', 'codigo', 3010100)
      } catch (errPai) {
        console.error('[0127_ajuste_plano_contas] Conta pai 3010100 nao encontrada:', errPai)
        throw new Error('Conta pai 3010100 (OUTROS CUSTOS) nao encontrada.')
      }
    }

    const paiId = paiRecord.id
    const paiCodigo = Number(paiRecord.get('codigo')) || 3010100
    const paiNome = paiRecord.getString('nome') || 'OUTROS CUSTOS'
    const chaveContabil = Number(paiRecord.get('chave_contabil')) || 3000
    const chaveNome = paiRecord.getString('chave_nome') || 'CUSTOS VARIAVEIS'
    const natureza = paiRecord.getString('natureza') || 'Custo Variavel'
    const grupo = paiRecord.getString('grupo') || 'CMV'

    // 2. Corrigir a conta 3010101 (FRETES DE INSUMOS) -> N4, filha de 3010100, Analitica
    app
      .db()
      .newQuery(`
      UPDATE plano_contas_itens
      SET nivel = 4,
          conta_pai = {:paiId},
          conta_pai_codigo = {:paiCodigo},
          conta_pai_nome = {:paiNome},
          tipo = 'Analitica',
          origem_tipo = 'manual',
          natureza = {:natureza},
          grupo = {:grupo},
          chave_contabil = {:chaveContabil},
          chave_nome = {:chaveNome},
          ordem = 1,
          ativo = 1,
          updated = datetime('now')
      WHERE id = '59sv0ekg7fvuexb' OR codigo = 3010101
    `)
      .bind({
        paiId: paiId,
        paiCodigo: paiCodigo,
        paiNome: paiNome,
        natureza: natureza,
        grupo: grupo,
        chaveContabil: chaveContabil,
        chaveNome: chaveNome,
      })
      .execute()

    console.log('[0127_ajuste_plano_contas] Conta 3010101 corrigida para N4 filha de 3010100.')

    // 3. Criar ou atualizar a conta 3010102 (ICMS DIFAL) -> N4, filha de 3010100, Analitica
    let rec3010102 = null
    try {
      rec3010102 = app.findFirstRecordByData('plano_contas_itens', 'codigo', 3010102)
    } catch (_) {
      rec3010102 = null
    }

    if (rec3010102) {
      app
        .db()
        .newQuery(`
        UPDATE plano_contas_itens
        SET nome = 'ICMS DIFAL',
            nivel = 4,
            conta_pai = {:paiId},
            conta_pai_codigo = {:paiCodigo},
            conta_pai_nome = {:paiNome},
            tipo = 'Analitica',
            origem_tipo = 'manual',
            natureza = {:natureza},
            grupo = {:grupo},
            chave_contabil = {:chaveContabil},
            chave_nome = {:chaveNome},
            ordem = 2,
            ativo = 1,
            updated = datetime('now')
        WHERE codigo = 3010102
      `)
        .bind({
          paiId: paiId,
          paiCodigo: paiCodigo,
          paiNome: paiNome,
          natureza: natureza,
          grupo: grupo,
          chaveContabil: chaveContabil,
          chaveNome: chaveNome,
        })
        .execute()

      console.log('[0127_ajuste_plano_contas] Conta 3010102 existente atualizada com sucesso.')
    } else {
      const novoRecord = new Record(planoCol)
      novoRecord.set('codigo', 3010102)
      novoRecord.set('nome', 'ICMS DIFAL')
      novoRecord.set('nivel', 4)
      novoRecord.set('tipo', 'Analitica')
      novoRecord.set('chave_contabil', chaveContabil)
      novoRecord.set('chave_nome', chaveNome)
      novoRecord.set('natureza', natureza)
      novoRecord.set('grupo', grupo)
      novoRecord.set('conta_pai', paiId)
      novoRecord.set('conta_pai_codigo', paiCodigo)
      novoRecord.set('conta_pai_nome', paiNome)
      novoRecord.set('ordem', 2)
      novoRecord.set('ativo', true)
      novoRecord.set('habilita_compromissos', false)
      novoRecord.set('origem_tipo', 'manual')
      novoRecord.set('origem_id', '')

      app.save(novoRecord)
      console.log('[0127_ajuste_plano_contas] Conta 3010102 criada com sucesso.')
    }
  },
  (app) => {
    try {
      const rec = app.findFirstRecordByData('plano_contas_itens', 'codigo', 3010102)
      if (rec) {
        app.delete(rec)
      }
    } catch (_) {}

    try {
      app
        .db()
        .newQuery(`
        UPDATE plano_contas_itens
        SET nivel = 3,
            conta_pai = 'si5fxeg8ih77uwb',
            conta_pai_codigo = 3010000,
            conta_pai_nome = 'CMV - INSUMOS (REAL)',
            tipo = 'Sintetica',
            updated = datetime('now')
        WHERE id = '59sv0ekg7fvuexb' OR codigo = 3010101
      `)
        .execute()
    } catch (_) {}
  },
)
