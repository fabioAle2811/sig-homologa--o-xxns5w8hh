/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0184: Desativar registro tipo='canal', nome='Balcao' (sem acento, id ddhlrnuq8kkdvv1)
 *
 * A migration 0183 semeou DOIS registros de canal para o mesmo valor:
 * - "Balcao" (sem acento, id ddhlrnuq8kkdvv1)
 * - "Balcão" (com acento, id 2r3tknryrmquty9)
 *
 * Registros da coleção vendas usam exclusivamente "Balcão" (com acento).
 * Ação: DESATIVAR (ativo = false, nunca excluir) o registro tipo='canal', nome='Balcao'.
 * Idempotente. Não toca em nenhum outro registro.
 */

migrate(
  (app) => {
    let col
    try {
      col = app.findCollectionByNameOrId('cadastros')
    } catch (_) {
      return
    }

    // 1. Tentar localizar prioritariamente pelo ID conhecido 'ddhlrnuq8kkdvv1'
    let targetRecord = null
    try {
      targetRecord = app.findRecordById('cadastros', 'ddhlrnuq8kkdvv1')
    } catch (_) {
      // Se não encontrar por ID, busca por filtro (tipo='canal' && nome='Balcao')
    }

    if (targetRecord) {
      if (targetRecord.get('tipo') === 'canal' && targetRecord.get('ativo') !== false) {
        targetRecord.set('ativo', false)
        app.save(targetRecord)
      }
    } else {
      const records = app.findRecordsByFilter(
        'cadastros',
        "tipo = 'canal' && nome = 'Balcao'",
        '',
        10,
        0,
      )
      for (const rec of records || []) {
        if (rec.get('ativo') !== false) {
          rec.set('ativo', false)
          app.save(rec)
        }
      }
    }
  },
  (app) => {
    try {
      let targetRecord = null
      try {
        targetRecord = app.findRecordById('cadastros', 'ddhlrnuq8kkdvv1')
      } catch (_) {}

      if (targetRecord) {
        if (targetRecord.get('tipo') === 'canal') {
          targetRecord.set('ativo', true)
          app.save(targetRecord)
        }
      } else {
        const records = app.findRecordsByFilter(
          'cadastros',
          "tipo = 'canal' && nome = 'Balcao'",
          '',
          10,
          0,
        )
        for (const rec of records || []) {
          rec.set('ativo', true)
          app.save(rec)
        }
      }
    } catch (_) {}
  },
)
