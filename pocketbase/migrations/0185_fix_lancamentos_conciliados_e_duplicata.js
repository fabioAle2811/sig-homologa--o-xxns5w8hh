/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0185: Correções de dados em lançamentos conciliados
 *
 * 1. BACKFILL - Marcar conciliado = true nos 3 lançamentos legítimos já conciliados com extrato:
 *    - e91ycxip72rqmyq (IOF ADICIONAL 186.72)
 *    - he6qjs5lenxfx27 (IOF IMPOSTO 11.91)
 *    - ho0xixuap35v5fw (Boleto F360 20.64)
 *
 * 2. REMOVE THE DUPLICATE - Soft-delete do rascunho de teste 205jwxkqfz1u72d (ativo = false).
 *    É a duplicata de IOF 186.72 com validado false e sem movimento apontando.
 *
 * 3. REACTIVATE THE LINK TARGET - Reativar yh80zqspnvzl9cn (ativo = true),
 *    alvo legítimo do movimento conciliado de -253.51 (boleto, conciliação automática).
 *
 * Idempotente.
 */

migrate(
  (app) => {
    // 1. Backfill conciliado = true
    const backfillIds = ['e91ycxip72rqmyq', 'he6qjs5lenxfx27', 'ho0xixuap35v5fw']
    for (let i = 0; i < backfillIds.length; i++) {
      try {
        const rec = app.findRecordById('lancamentos', backfillIds[i])
        if (rec && !rec.get('conciliado')) {
          rec.set('conciliado', true)
          app.save(rec)
        }
      } catch (err) {
        console.log('Erro ao atualizar lançamento conciliado ' + backfillIds[i] + ':', err)
      }
    }

    // 2. Soft-delete duplicate draft 205jwxkqfz1u72d (ativo = false)
    try {
      const draft = app.findRecordById('lancamentos', '205jwxkqfz1u72d')
      if (draft && draft.get('ativo') !== false) {
        draft.set('ativo', false)
        app.save(draft)
      }
    } catch (err) {
      console.log('Erro ao desativar rascunho duplicado 205jwxkqfz1u72d:', err)
    }

    // 3. Reactivate legitimate target yh80zqspnvzl9cn (ativo = true)
    try {
      const target = app.findRecordById('lancamentos', 'yh80zqspnvzl9cn')
      if (target) {
        let changed = false
        if (target.get('ativo') !== true) {
          target.set('ativo', true)
          changed = true
        }
        // Garantir que conciliado também reflita seu estado conciliado se necessário
        if (!target.get('conciliado')) {
          target.set('conciliado', true)
          changed = true
        }
        if (changed) {
          app.save(target)
        }
      }
    } catch (err) {
      console.log('Erro ao reativar alvo de conciliação yh80zqspnvzl9cn:', err)
    }
  },
  (app) => {
    // Reversão
    const backfillIds = ['e91ycxip72rqmyq', 'he6qjs5lenxfx27', 'ho0xixuap35v5fw']
    for (let i = 0; i < backfillIds.length; i++) {
      try {
        const rec = app.findRecordById('lancamentos', backfillIds[i])
        if (rec && rec.get('conciliado')) {
          rec.set('conciliado', false)
          app.save(rec)
        }
      } catch (_) {}
    }

    try {
      const draft = app.findRecordById('lancamentos', '205jwxkqfz1u72d')
      if (draft) {
        draft.set('ativo', true)
        app.save(draft)
      }
    } catch (_) {}

    try {
      const target = app.findRecordById('lancamentos', 'yh80zqspnvzl9cn')
      if (target) {
        target.set('ativo', false)
        target.set('conciliado', false)
        app.save(target)
      }
    } catch (_) {}
  },
)
