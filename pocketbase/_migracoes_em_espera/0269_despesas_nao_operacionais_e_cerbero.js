/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    console.log(
      '[migration 0269] Iniciando criação do grupo de Despesas Não Operacionais (6900) e regra CERBERO...',
    )

    const planoCol = app.findCollectionByNameOrId('plano_contas_itens')

    // STEP 1.1: Garantir que chave_contabil aceite o valor 6900 caso seja um select fechado
    try {
      const chaveField = planoCol.fields.getByName('chave_contabil')
      if (chaveField && chaveField.type === 'select') {
        const values = chaveField.values || []
        const has6900 = values.some((v) => String(v) === '6900')
        if (!has6900) {
          values.push('6900')
          chaveField.values = values
          app.save(planoCol)
          console.log('[migration 0269] Campo chave_contabil atualizado para incluir 6900.')
        }
      }
    } catch (errChave) {
      console.warn('[migration 0269] Verificação do campo chave_contabil:', errChave)
    }

    // Helper para buscar contrapartida 1900
    const getCounterpart = (codigo) => {
      try {
        return app.findFirstRecordByData('plano_contas_itens', 'codigo', codigo)
      } catch (_) {
        return null
      }
    }

    // Helper para verificar se código já existe em plano_contas_itens
    const findByCodigo = (codigo) => {
      try {
        return app.findFirstRecordByData('plano_contas_itens', 'codigo', codigo)
      } catch (_) {
        return null
      }
    }

    // Helper para verificar se nome já existe sob o mesmo pai
    const findByNomeSobPai = (contaPaiId, nome) => {
      try {
        const records = app.findRecordsByFilter(
          'plano_contas_itens',
          'conta_pai = {:contaPaiId} && nome = {:nome}',
          '',
          1,
          0,
          { contaPaiId: contaPaiId || '', nome: nome },
        )
        return records && records.length > 0 ? records[0] : null
      } catch (_) {
        return null
      }
    }

    let contasCriadas = 0
    let contasIgnoradas = 0

    // =========================================================================
    // STEP 1.2: CRIAR CONTA N1 6900000 DESPESAS NAO OPERACIONAIS
    // =========================================================================
    const c1900000 = getCounterpart(1900000)
    let n1Record = findByCodigo(6900000)

    if (n1Record) {
      contasIgnoradas++
      console.log('[migration 0269] Conta N1 6900000 já existente, ignorada.')
    } else {
      n1Record = new Record(planoCol)
      n1Record.set('codigo', 6900000)
      n1Record.set('nome', 'DESPESAS NAO OPERACIONAIS')
      n1Record.set('grupo', 'DESPESAS')
      n1Record.set('chave_contabil', 6900)
      n1Record.set('chave_nome', 'DESPESAS')
      n1Record.set('natureza', 'Despesa')
      n1Record.set('nivel', c1900000 ? Number(c1900000.get('nivel') || 1) : 1)
      n1Record.set('tipo', c1900000 ? c1900000.getString('tipo') || 'Sintetica' : 'Sintetica')
      n1Record.set('ativo', true)
      n1Record.set('conta_pai', '')
      n1Record.set('conta_pai_codigo', 0)
      n1Record.set('conta_pai_nome', '')
      n1Record.set('ordem', c1900000 ? Number(c1900000.get('ordem') || 6) : 6)
      n1Record.set('habilita_compromissos', false)
      n1Record.set('origem_tipo', 'manual')
      n1Record.set('origem_id', '')

      app.save(n1Record)
      contasCriadas++
      console.log('[migration 0269] Conta N1 6900000 criada com sucesso.')
    }

    const n1Id = n1Record.id
    const n1Nome = n1Record.getString('nome') || 'DESPESAS NAO OPERACIONAIS'

    // =========================================================================
    // STEP 1.3: CRIAR CONTAS N2 (6900001, 6900002, 6900003)
    // =========================================================================
    const n2Defs = [
      {
        codigo: 6900001,
        nome: 'Outras Saídas',
        contrapartida: 1900001,
        ordem: 6900001,
      },
      {
        codigo: 6900002,
        nome: 'Juros e Tarifas de Mútuos',
        contrapartida: 1900002,
        ordem: 6900002,
      },
      {
        codigo: 6900003,
        nome: 'Perdas com Equipamentos e Imobilizado',
        contrapartida: 1900003,
        ordem: 6900003,
      },
    ]

    const n2RecordsByCodigo = {}

    for (let i = 0; i < n2Defs.length; i++) {
      const def = n2Defs[i]
      const counterpart = getCounterpart(def.contrapartida)
      let n2Rec = findByCodigo(def.codigo)
      if (!n2Rec) {
        n2Rec = findByNomeSobPai(n1Id, def.nome)
      }

      if (n2Rec) {
        contasIgnoradas++
        n2RecordsByCodigo[def.codigo] = n2Rec
        console.log(
          '[migration 0269] Conta N2 ' + def.codigo + ' (' + def.nome + ') já existente, ignorada.',
        )
        continue
      }

      n2Rec = new Record(planoCol)
      n2Rec.set('codigo', def.codigo)
      n2Rec.set('nome', def.nome)
      n2Rec.set('grupo', 'DESPESAS')
      n2Rec.set('chave_contabil', 6900)
      n2Rec.set('chave_nome', 'DESPESAS')
      n2Rec.set('natureza', 'Despesa')
      n2Rec.set('nivel', counterpart ? Number(counterpart.get('nivel') || 2) : 2)
      n2Rec.set('tipo', counterpart ? counterpart.getString('tipo') || 'Analitica' : 'Analitica')
      n2Rec.set('ativo', true)
      n2Rec.set('conta_pai', n1Id)
      n2Rec.set('conta_pai_codigo', 6900000)
      n2Rec.set('conta_pai_nome', n1Nome)
      n2Rec.set('ordem', counterpart ? Number(counterpart.get('ordem') || def.ordem) : def.ordem)
      n2Rec.set('habilita_compromissos', false)
      n2Rec.set(
        'origem_tipo',
        counterpart ? counterpart.getString('origem_tipo') || 'manual' : 'manual',
      )
      n2Rec.set('origem_id', '')
      if (counterpart && counterpart.getString('unidade_padrao')) {
        n2Rec.set('unidade_padrao', counterpart.getString('unidade_padrao'))
      }

      app.save(n2Rec)
      contasCriadas++
      n2RecordsByCodigo[def.codigo] = n2Rec
      console.log(
        '[migration 0269] Conta N2 ' + def.codigo + ' (' + def.nome + ') criada com sucesso.',
      )
    }

    // =========================================================================
    // STEP 1.4: CRIAR CONTAS N4 FILHAS (6900101, 6900102, 6900103)
    // =========================================================================
    const n4Defs = [
      {
        codigo: 6900101,
        nome: 'Outras Saídas',
        paiCodigo: 6900001,
        contrapartida: 1900101,
        habilita_compromissos: true,
      },
      {
        codigo: 6900102,
        nome: 'Juros de Mútuo',
        paiCodigo: 6900002,
        contrapartida: 1900104,
        habilita_compromissos: false,
      },
      {
        codigo: 6900103,
        nome: 'Perda na Venda de Equipamento',
        paiCodigo: 6900003,
        contrapartida: 1900103,
        habilita_compromissos: true,
      },
    ]

    for (let j = 0; j < n4Defs.length; j++) {
      const def = n4Defs[j]
      const counterpart = getCounterpart(def.contrapartida)
      const parentRecord = n2RecordsByCodigo[def.paiCodigo] || findByCodigo(def.paiCodigo)
      const parentId = parentRecord ? parentRecord.id : ''
      const parentNome = parentRecord ? parentRecord.getString('nome') : ''

      let n4Rec = findByCodigo(def.codigo)
      if (!n4Rec && parentId) {
        n4Rec = findByNomeSobPai(parentId, def.nome)
      }

      if (n4Rec) {
        contasIgnoradas++
        console.log(
          '[migration 0269] Conta N4 ' + def.codigo + ' (' + def.nome + ') já existente, ignorada.',
        )
        continue
      }

      n4Rec = new Record(planoCol)
      n4Rec.set('codigo', def.codigo)
      n4Rec.set('nome', def.nome)
      n4Rec.set('grupo', 'DESPESAS')
      n4Rec.set('chave_contabil', 6900)
      n4Rec.set('chave_nome', 'DESPESAS')
      n4Rec.set('natureza', 'Despesa')
      n4Rec.set('nivel', counterpart ? Number(counterpart.get('nivel') || 3) : 3)
      n4Rec.set('tipo', counterpart ? counterpart.getString('tipo') || 'Sintetica' : 'Sintetica')
      n4Rec.set('ativo', true)
      n4Rec.set('conta_pai', parentId)
      n4Rec.set('conta_pai_codigo', def.paiCodigo)
      n4Rec.set('conta_pai_nome', parentNome)
      n4Rec.set('ordem', counterpart ? Number(counterpart.get('ordem') || 1) : 1)
      n4Rec.set(
        'habilita_compromissos',
        counterpart ? counterpart.getBool('habilita_compromissos') : def.habilita_compromissos,
      )
      n4Rec.set('origem_tipo', counterpart ? counterpart.getString('origem_tipo') || '' : '')
      n4Rec.set('origem_id', '')
      if (counterpart && counterpart.getString('unidade_padrao')) {
        n4Rec.set('unidade_padrao', counterpart.getString('unidade_padrao'))
      }

      app.save(n4Rec)
      contasCriadas++
      console.log(
        '[migration 0269] Conta N4 ' + def.codigo + ' (' + def.nome + ') criada com sucesso.',
      )
    }

    console.log(
      '[migration 0269] Resumo do Plano de Contas: ' +
        contasCriadas +
        ' conta(s) criada(s) com sucesso. ' +
        contasIgnoradas +
        ' conta(s) ignorada(s) por já existirem.',
    )

    // =========================================================================
    // STEP 3: REGRA CERBERO NA COLEÇÃO regras_negocio
    // =========================================================================
    const regrasCol = app.findCollectionByNameOrId('regras_negocio')
    const moduloRegra = 'DRE'
    const tituloRegra = 'Despesas Não Operacionais: bloco 6900 na DRE'
    const statusRegra = 'Ativa'
    const versaoOrigem = 'v0.0.1203'
    const textoRegra =
      'DADO um lançamento do tipo Débito em conta do grupo DESPESAS com chave contábil 6900, QUANDO a DRE é calculada, ENTÃO o valor soma no bloco Despesas Não Operacionais exibido imediatamente após Receitas Não Operacionais, o subtotal Resultado Não Operacional passa a ser Receitas Não Operacionais menos Despesas Não Operacionais, e o Resultado do Período também deduz Despesas Não Operacionais, e QUANDO ocorre um estorno em conta 6900, ENTÃO apenas os totais gerais são afetados, sem reduzir o bloco.'

    let existingRegra = null
    try {
      existingRegra = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && (titulo = {:titulo} || titulo ~ {:tituloBusca})',
        {
          modulo: moduloRegra,
          titulo: tituloRegra,
          tituloBusca: 'bloco 6900 na DRE',
        },
      )
    } catch (_) {
      existingRegra = null
    }

    if (existingRegra) {
      existingRegra.set('modulo', moduloRegra)
      existingRegra.set('titulo', tituloRegra)
      existingRegra.set('regra', textoRegra)
      existingRegra.set('status', statusRegra)
      existingRegra.set('origem', versaoOrigem)
      existingRegra.set('filial', '')
      app.save(existingRegra)
      console.log('[migration 0269] Regra CERBERO atualizada com sucesso: ' + existingRegra.id)
    } else {
      const novaRegra = new Record(regrasCol, {
        modulo: moduloRegra,
        titulo: tituloRegra,
        regra: textoRegra,
        status: statusRegra,
        origem: versaoOrigem,
        filial: '',
      })
      app.save(novaRegra)
      console.log('[migration 0269] Regra CERBERO inserida com sucesso: ' + novaRegra.id)
    }
  },
  (app) => {
    // Reversão segura: preservação estrita de integridade de dados (nunca deletar registros em cascata)
    console.log(
      '[migration 0269] Revertendo migration 0269 (no-op para integridade histórica de registros).',
    )
  },
)
