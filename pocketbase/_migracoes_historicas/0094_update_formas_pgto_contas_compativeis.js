/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    // TAREFA 1: aplicar mapeamento de contas_compativeis na coleção formas_pgto
    // 1. Garantir que o campo contas_compativeis na coleção formas_pgto aceite múltiplos registros (maxSelect: 999)
    const formasCol = app.findCollectionByNameOrId('formas_pgto')
    const contasCol = app.findCollectionByNameOrId('contas_pagamento')

    const existingField = formasCol.fields.getByName('contas_compativeis')
    if (existingField) {
      existingField.maxSelect = 999
    } else {
      formasCol.fields.add(
        new RelationField({
          name: 'contas_compativeis',
          collectionId: contasCol.id,
          cascadeDelete: false,
          required: false,
          maxSelect: 999,
        }),
      )
    }
    app.save(formasCol)

    // 2. Mapeamento exato ditado pelo usuário:
    // - Boleto: pyciv4zmctu44le, loip6g5yzepbmvg, dfyiv842aljq1ug, kat3l6jo1ja0dff
    // - Credito: ee5q7gpqkusc4vu, 6ek67fzifejfrzi, 6zme0yqcn8vcgvt
    // - Debito: pyciv4zmctu44le, loip6g5yzepbmvg, dfyiv842aljq1ug, kat3l6jo1ja0dff
    // - Dinheiro: trzca8hx3u7pir5, s02805cyuh2212e, gmlvjvg2dnghuq4
    // - PIX: pyciv4zmctu44le, loip6g5yzepbmvg, dfyiv842aljq1ug, kat3l6jo1ja0dff
    // - Transferencia: pyciv4zmctu44le, loip6g5yzepbmvg, dfyiv842aljq1ug, kat3l6jo1ja0dff
    // - Conta Fiado: []

    const mapping = [
      {
        matchNames: ['Boleto'],
        contas: ['pyciv4zmctu44le', 'loip6g5yzepbmvg', 'dfyiv842aljq1ug', 'kat3l6jo1ja0dff'],
      },
      {
        matchNames: ['Credito', 'Crédito'],
        contas: ['ee5q7gpqkusc4vu', '6ek67fzifejfrzi', '6zme0yqcn8vcgvt'],
      },
      {
        matchNames: ['Debito', 'Débito'],
        contas: ['pyciv4zmctu44le', 'loip6g5yzepbmvg', 'dfyiv842aljq1ug', 'kat3l6jo1ja0dff'],
      },
      {
        matchNames: ['Dinheiro'],
        contas: ['trzca8hx3u7pir5', 's02805cyuh2212e', 'gmlvjvg2dnghuq4'],
      },
      {
        matchNames: ['PIX', 'Pix', 'pix'],
        contas: ['pyciv4zmctu44le', 'loip6g5yzepbmvg', 'dfyiv842aljq1ug', 'kat3l6jo1ja0dff'],
      },
      {
        matchNames: ['Transferencia', 'Transferência'],
        contas: ['pyciv4zmctu44le', 'loip6g5yzepbmvg', 'dfyiv842aljq1ug', 'kat3l6jo1ja0dff'],
      },
      {
        matchNames: ['Conta Fiado', 'Fiado'],
        contas: [],
      },
    ]

    // Validação prévia de existência dos IDs de contas_pagamento
    const validContaIds = new Set()
    for (const item of mapping) {
      for (const id of item.contas) {
        try {
          const rec = app.findRecordById('contas_pagamento', id)
          if (rec && rec.id) {
            validContaIds.add(rec.id)
          }
        } catch (_) {
          // Ignora se não existir
        }
      }
    }

    // Busca todos os registros de formas_pgto
    const formasRecords = app.findRecordsByFilter('formas_pgto', '', 'ordem', 0, 0)

    for (const record of formasRecords) {
      const recNome = String(record.getString('nome') || '').trim()
      const normRecNome = recNome
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')

      for (const rule of mapping) {
        const matches = rule.matchNames.some((m) => {
          const normM = m
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
          return normRecNome === normM || recNome.toLowerCase() === m.toLowerCase()
        })

        if (matches) {
          // Filtra apenas contas que realmente existem no banco
          const filteredContas = rule.contas.filter((id) => validContaIds.has(id))
          record.set('contas_compativeis', filteredContas)
          app.save(record)
          break
        }
      }
    }
  },
  (app) => {
    // Rollback: limpa contas_compativeis de todas as formas_pgto
    try {
      const formasRecords = app.findRecordsByFilter('formas_pgto', '', 'ordem', 0, 0)
      for (const record of formasRecords) {
        record.set('contas_compativeis', [])
        app.save(record)
      }
    } catch (_) {}
  },
)
