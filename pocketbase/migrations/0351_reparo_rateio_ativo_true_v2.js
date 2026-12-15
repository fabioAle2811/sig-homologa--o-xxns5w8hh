/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0351:
 * Reparo corretivo da flag `ativo` em registros de rateio na coleção `lancamentos`.
 *
 * Contexto:
 * Registros de rateio criados pelo hook `lancamentos_rateio_create.js` nasceram com `ativo = 0` / false
 * (pois o hook anterior não gravava o campo e o BoolField em SQLite grava 0 para registros criados sem valor).
 *
 * Escopo:
 * - RESTRITO aos registros pertencentes ao fluxo de rateio:
 *   `is_rateio_master = 1` OU `origem_rateio IS NOT NULL AND TRIM(origem_rateio) != ''`.
 * - E ONDE a flag ativo estiver vazia/falsy inicial:
 *   Em SQLite / PocketBase, BoolField não setado fica como 0 ou NULL.
 *   Aplicamos o reparo para atualizar esses registros de rateio para `ativo = 1` (true).
 * - Registros que já foram deliberadamente desativados ou ativados não rateio não são tocados.
 * - Idempotente: rodar novamente encontra 0 registros elegíveis.
 */

migrate(
  (app) => {
    const PREFIX = '[0351_reparo_rateio_ativo_true_v2]'

    try {
      // 1. Contar quantos registros de rateio estão com ativo != 1 (ativo = 0 ou NULL)
      const querySelect = `
        SELECT id, is_rateio_master, origem_rateio, ativo
        FROM lancamentos
        WHERE (
          is_rateio_master = 1
          OR (origem_rateio IS NOT NULL AND TRIM(origem_rateio) != '')
        )
        AND (
          ativo IS NULL
          OR ativo = 0
          OR ativo = ''
        )
      `

      // Executar UPDATE direto no SQLite via db().newQuery()
      const queryUpdate = `
        UPDATE lancamentos
        SET ativo = 1
        WHERE (
          is_rateio_master = 1
          OR (origem_rateio IS NOT NULL AND TRIM(origem_rateio) != '')
        )
        AND (
          ativo IS NULL
          OR ativo = 0
          OR ativo = ''
        )
      `

      // Como o PocketBase db().newQuery().execute() roda diretamente a instrução SQL:
      app.db().newQuery(queryUpdate).execute()

      console.log(PREFIX + ' Reparo SQL executado com sucesso.')
    } catch (err) {
      console.error(
        PREFIX + ' Erro ao executar reparo:',
        err && err.message ? err.message : String(err),
      )
      throw err
    }
  },
  (_app) => {
    console.log('[0351_reparo_rateio_ativo_true_v2] Rollback executado (no-op).')
  },
)
