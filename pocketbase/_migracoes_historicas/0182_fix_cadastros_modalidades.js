/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0182: Corrigir dados de tipo = 'modalidade' na colecao 'cadastros'
 *
 * 1. Renomear registros incorretos mantendo ids e historico:
 *    - "Mesa" -> "Crédito à Vista"
 *    - "Balcao" -> "Débito"
 *    - "Delivery" -> "PIX"
 *    - "Comanda" -> "Dinheiro"
 *
 * 2. Inserir modalidades que faltam (idempotente):
 *    - "IFood Online"
 *    - "Desconto"
 *    - "Assinada"
 *
 * 3. Nao alterar tipo_operacao e bandeiras.
 */

migrate(
  (app) => {
    let col
    try {
      col = app.findCollectionByNameOrId('cadastros')
    } catch (_) {
      return
    }

    const renames = [
      { from: 'Mesa', to: 'Crédito à Vista' },
      { from: 'Balcao', to: 'Débito' },
      { from: 'Delivery', to: 'PIX' },
      { from: 'Comanda', to: 'Dinheiro' },
    ]

    for (const item of renames) {
      // Verificar se o nome novo ja existe para evitar duplicar
      const destRecords = app.findRecordsByFilter(
        'cadastros',
        `tipo = 'modalidade' && nome = '${item.to}'`,
        '',
        1,
        0,
      )

      if (!destRecords || destRecords.length === 0) {
        // Buscar o registro com o nome antigo
        const srcRecords = app.findRecordsByFilter(
          'cadastros',
          `tipo = 'modalidade' && nome = '${item.from}'`,
          '',
          1,
          0,
        )

        if (srcRecords && srcRecords.length > 0) {
          const rec = srcRecords[0]
          rec.set('nome', item.to)
          rec.set('ativo', true)
          app.save(rec)
        }
      }
    }

    const newModalidades = ['IFood Online', 'Desconto', 'Assinada']

    for (const nome of newModalidades) {
      const existing = app.findRecordsByFilter(
        'cadastros',
        `tipo = 'modalidade' && nome = '${nome}'`,
        '',
        1,
        0,
      )

      if (!existing || existing.length === 0) {
        const record = new Record(col)
        record.set('tipo', 'modalidade')
        record.set('nome', nome)
        record.set('ativo', true)
        app.save(record)
      }
    }
  },
  (app) => {
    try {
      app.findCollectionByNameOrId('cadastros')
    } catch (_) {
      return
    }

    // Reversao: renomear de volta e remover os novos
    const reverses = [
      { from: 'Crédito à Vista', to: 'Mesa' },
      { from: 'Débito', to: 'Balcao' },
      { from: 'PIX', to: 'Delivery' },
      { from: 'Dinheiro', to: 'Comanda' },
    ]

    for (const item of reverses) {
      const records = app.findRecordsByFilter(
        'cadastros',
        `tipo = 'modalidade' && nome = '${item.from}'`,
        '',
        1,
        0,
      )
      if (records && records.length > 0) {
        const rec = records[0]
        rec.set('nome', item.to)
        app.save(rec)
      }
    }

    const added = ['IFood Online', 'Desconto', 'Assinada']
    for (const nome of added) {
      const records = app.findRecordsByFilter(
        'cadastros',
        `tipo = 'modalidade' && nome = '${nome}'`,
        '',
        1,
        0,
      )
      if (records && records.length > 0) {
        app.delete(records[0])
      }
    }
  },
)
