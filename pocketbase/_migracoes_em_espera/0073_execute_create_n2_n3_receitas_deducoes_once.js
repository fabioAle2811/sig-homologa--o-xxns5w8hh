/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const planoCol = app.findCollectionByNameOrId('plano_contas_itens')

    // Step A — FIND PARENT N1 RECORDS
    // Read two records from plano_contas_itens: codigo 1900000 and codigo 2000000
    let parentReceitasNaoOp = null
    try {
      parentReceitasNaoOp = app.findFirstRecordByData('plano_contas_itens', 'codigo', 1900000)
    } catch (_) {
      parentReceitasNaoOp = null
    }

    let parentDeducoes = null
    try {
      parentDeducoes = app.findFirstRecordByData('plano_contas_itens', 'codigo', 2000000)
    } catch (_) {
      parentDeducoes = null
    }

    if (!parentReceitasNaoOp || !parentDeducoes) {
      throw new Error('Conta raiz nao encontrada (1900000 ou 2000000).')
    }

    const n1ReceitasId = parentReceitasNaoOp.id
    const n1ReceitasNome = parentReceitasNaoOp.getString('nome') || 'RECEITAS NAO OPERACIONAIS'

    const n1DeducoesId = parentDeducoes.id
    const n1DeducoesNome = parentDeducoes.getString('nome') || 'DEDUCOES DA RECEITA'

    let totalCreated = 0
    let totalSkipped = 0

    // Step B — CREATE 3 N2 ACCOUNTS UNDER RECEITAS NAO OPERACIONAIS:
    // nivel 2, tipo "Sintetica", natureza "Receita", grupo "RECEITAS", ativo true,
    // conta_pai_codigo 1900000, conta_pai_nome "RECEITAS NAO OPERACIONAIS", conta_pai set to N1 record id,
    // chave_contabil 1900, chave_nome "RECEITAS", ordem 1 through 3.
    const itensN2Receitas = [
      { codigo: 1900001, nome: 'Outras Entradas', ordem: 1 },
      { codigo: 1900002, nome: 'Rentabilidade em Aplicacoes Financeiras', ordem: 2 },
      { codigo: 1900003, nome: 'Venda de Equipamentos e Imobilizado', ordem: 3 },
    ]

    const n2ReceitasCreatedOrExisting = []

    for (let i = 0; i < itensN2Receitas.length; i++) {
      const item = itensN2Receitas[i]

      // Step E — IDEMPOTENCY CHECK
      let existing = null
      try {
        existing = app.findFirstRecordByData('plano_contas_itens', 'codigo', item.codigo)
      } catch (_) {
        existing = null
      }

      if (existing) {
        totalSkipped++
        n2ReceitasCreatedOrExisting.push({
          id: existing.id,
          codigo: item.codigo,
          nome: item.nome,
          natureza: 'Receita',
          grupo: 'RECEITAS',
          chave_contabil: 1900,
          chave_nome: 'RECEITAS',
        })
        continue
      }

      const record = new Record(planoCol)
      record.set('nivel', 2)
      record.set('tipo', 'Sintetica')
      record.set('natureza', 'Receita')
      record.set('grupo', 'RECEITAS')
      record.set('ativo', true)
      record.set('conta_pai_codigo', 1900000)
      record.set('conta_pai_nome', n1ReceitasNome)
      record.set('conta_pai', n1ReceitasId)
      record.set('chave_contabil', 1900)
      record.set('chave_nome', 'RECEITAS')
      record.set('ordem', item.ordem)
      record.set('codigo', item.codigo)
      record.set('nome', item.nome)

      app.save(record)
      totalCreated++

      n2ReceitasCreatedOrExisting.push({
        id: record.id,
        codigo: item.codigo,
        nome: item.nome,
        natureza: 'Receita',
        grupo: 'RECEITAS',
        chave_contabil: 1900,
        chave_nome: 'RECEITAS',
      })
    }

    // Step C — CREATE 12 N2 ACCOUNTS UNDER DEDUCOES DA RECEITA:
    // nivel 2, tipo "Sintetica", natureza "Deducao", grupo "DEDUCOES", ativo true,
    // conta_pai_codigo 2000000, conta_pai_nome "DEDUCOES DA RECEITA", conta_pai set to N1 record id,
    // chave_contabil 2000, chave_nome "DEDUCOES", ordem 1 through 12.
    const itensN2Deducoes = [
      { codigo: 2101001, nome: 'Simples Nacional', ordem: 1 },
      { codigo: 2101002, nome: 'Permuta', ordem: 2 },
      { codigo: 2101003, nome: 'Perdas', ordem: 3 },
      { codigo: 2101004, nome: 'Descontos e Cortesias', ordem: 4 },
      { codigo: 2101005, nome: 'Taxa de Servico', ordem: 5 },
      { codigo: 2101006, nome: 'Entregas', ordem: 6 },
      { codigo: 2101007, nome: 'Cartao de Credito', ordem: 7 },
      { codigo: 2101008, nome: 'Cartao de Debito', ordem: 8 },
      { codigo: 2101009, nome: 'Vouchers e Tickets', ordem: 9 },
      { codigo: 2101010, nome: 'iFood', ordem: 10 },
      { codigo: 2101011, nome: '99 Food', ordem: 11 },
      { codigo: 2101012, nome: 'Keeta', ordem: 12 },
    ]

    const n2DeducoesCreatedOrExisting = []

    for (let i = 0; i < itensN2Deducoes.length; i++) {
      const item = itensN2Deducoes[i]

      // Step E — IDEMPOTENCY CHECK
      let existing = null
      try {
        existing = app.findFirstRecordByData('plano_contas_itens', 'codigo', item.codigo)
      } catch (_) {
        existing = null
      }

      if (existing) {
        totalSkipped++
        n2DeducoesCreatedOrExisting.push({
          id: existing.id,
          codigo: item.codigo,
          nome: item.nome,
          natureza: 'Deducao',
          grupo: 'DEDUCOES',
          chave_contabil: 2000,
          chave_nome: 'DEDUCOES',
        })
        continue
      }

      const record = new Record(planoCol)
      record.set('nivel', 2)
      record.set('tipo', 'Sintetica')
      record.set('natureza', 'Deducao')
      record.set('grupo', 'DEDUCOES')
      record.set('ativo', true)
      record.set('conta_pai_codigo', 2000000)
      record.set('conta_pai_nome', n1DeducoesNome)
      record.set('conta_pai', n1DeducoesId)
      record.set('chave_contabil', 2000)
      record.set('chave_nome', 'DEDUCOES')
      record.set('ordem', item.ordem)
      record.set('codigo', item.codigo)
      record.set('nome', item.nome)

      app.save(record)
      totalCreated++

      n2DeducoesCreatedOrExisting.push({
        id: record.id,
        codigo: item.codigo,
        nome: item.nome,
        natureza: 'Deducao',
        grupo: 'DEDUCOES',
        chave_contabil: 2000,
        chave_nome: 'DEDUCOES',
      })
    }

    // Step D — CREATE 15 N3 ACCOUNTS (ONE UNDER EACH N2):
    // For each N2 record created in Steps B and C, create one N3 record:
    // codigo = N2 codigo + 100
    // nome = same as N2 nome
    // nivel 3, tipo "Sintetica", natureza same as N2, grupo same as N2, ativo true, habilita_compromissos true,
    // conta_pai_codigo = N2 codigo, conta_pai_nome = N2 nome, conta_pai = N2 record id,
    // chave_contabil = N2 chave_contabil, chave_nome = N2 chave_nome, ordem 1.
    const allN2 = n2ReceitasCreatedOrExisting.concat(n2DeducoesCreatedOrExisting)

    for (let i = 0; i < allN2.length; i++) {
      const n2 = allN2[i]
      const n3Codigo = n2.codigo + 100
      const n3Nome = n2.nome

      // Step E — IDEMPOTENCY CHECK
      let existing = null
      try {
        existing = app.findFirstRecordByData('plano_contas_itens', 'codigo', n3Codigo)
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
      record.set('natureza', n2.natureza)
      record.set('grupo', n2.grupo)
      record.set('ativo', true)
      record.set('habilita_compromissos', true)
      record.set('conta_pai_codigo', n2.codigo)
      record.set('conta_pai_nome', n3Nome)
      record.set('conta_pai', n2.id)
      record.set('codigo', n3Codigo)
      record.set('nome', n3Nome)
      record.set('chave_contabil', n2.chave_contabil)
      record.set('chave_nome', n2.chave_nome)
      record.set('ordem', 1)

      app.save(record)
      totalCreated++
    }

    const message =
      totalCreated + ' contas criadas e habilitadas. ' + totalSkipped + ' contas ja existiam.'
    console.log(
      JSON.stringify({
        totalCreated: totalCreated,
        totalSkipped: totalSkipped,
        message: message,
      }),
    )
  },
  (app) => {
    // Revert created N2 and N3 records if needed
    const codigosToRemove = [
      // N3 Receitas
      1900101, 1900102, 1900103,
      // N2 Receitas
      1900001, 1900002, 1900003,
      // N3 Deducoes
      2101101, 2101102, 2101103, 2101104, 2101105, 2101106, 2101107, 2101108, 2101109, 2101110,
      2101111, 2101112,
      // N2 Deducoes
      2101001, 2101002, 2101003, 2101004, 2101005, 2101006, 2101007, 2101008, 2101009, 2101010,
      2101011, 2101012,
    ]

    for (let i = 0; i < codigosToRemove.length; i++) {
      try {
        const record = app.findFirstRecordByData('plano_contas_itens', 'codigo', codigosToRemove[i])
        app.delete(record)
      } catch (_) {}
    }
  },
)
