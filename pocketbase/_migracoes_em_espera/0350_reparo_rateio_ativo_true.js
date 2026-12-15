/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0350:
 * Reparo único e idempotente da flag `ativo` em registros de rateio na coleção `lancamentos`.
 *
 * Contexto:
 * Registros de rateio (mestre e parcelas) criados pelo hook anterior nasceram com o campo `ativo`
 * vazio/nulo, pois o hook não persistia a flag `ativo`.
 *
 * Escopo:
 * - RESTRITO aos registros que pertencem ao fluxo de rateio:
 *   identificados por `is_rateio_master = true` OU `origem_rateio != ''` (e não nulo).
 * - E ONDE a flag `ativo` esteja vazia/nula:
 *   em SQLite / PocketBase BoolField, `ativo IS NULL` ou `ativo = ''`.
 * - NÃO toca registros que já têm ativo gravado explicitamente em true ou em false (1 ou 0).
 * - Preserva todos os demais campos e valores intactos.
 * - Idempotente (seguro para rodar múltiplas vezes, no-op em base vazia ou após primeira execução).
 * - Reporta a quantidade de registros atualizados.
 */

migrate(
  (app) => {
    const PREFIX = '[0350_reparo_rateio_ativo_true]'

    try {
      // 1. Localizar registros de rateio com flag ativo vazia ou nula
      // Usamos findRecordsByFilter da API PocketBase
      const filter =
        "(is_rateio_master = true || origem_rateio != '') && (ativo = null || ativo = '')"
      const registrosParaReparo =
        app.findRecordsByFilter('lancamentos', filter, 'created', 10000, 0) || []

      const totalElegiveis = registrosParaReparo.length

      if (totalElegiveis === 0) {
        console.log(
          PREFIX +
            ' Nenhum registro de rateio com flag ativo vazia/nula encontrado. Atualizados: 0 (idempotente/no-op).',
        )
        return
      }

      console.log(
        PREFIX +
          ' Localizados ' +
          totalElegiveis +
          ' registro(s) de rateio com flag ativo vazia/nula. Iniciando reparo...',
      )

      let atualizados = 0

      for (let i = 0; i < totalElegiveis; i++) {
        const rec = registrosParaReparo[i]
        rec.set('ativo', true)
        app.save(rec)
        atualizados++
      }

      console.log(
        PREFIX +
          ' Reparo executado com sucesso: ' +
          atualizados +
          ' de ' +
          totalElegiveis +
          ' registro(s) atualizado(s) com ativo = true.',
      )
    } catch (err) {
      console.error(
        PREFIX + ' Erro ao executar reparo de ativo em lancamentos de rateio:',
        err && err.message ? err.message : String(err),
      )
      throw err
    }
  },
  (_app) => {
    // Migration de reparo de dados idempotente; rollback no-op não destrutivo.
    console.log('[0350_reparo_rateio_ativo_true] Rollback executado (no-op).')
  },
)
