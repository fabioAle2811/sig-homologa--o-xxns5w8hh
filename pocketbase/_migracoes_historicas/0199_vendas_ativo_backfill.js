/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0199: BACKFILL do soft delete (0198).
 *
 * A 0198 adicionou "ativo" sem backfill — PocketBase inicializa bool novo
 * como FALSE em registros existentes → a base inteira (1.079 vendas) nasceu
 * "inativa" e sumiu da tela (filtro default ativo=true). Mesma lição da
 * mig 0147 (validado): campo bool novo PRECISA de backfill na mesma rodada.
 *
 * Regra: ativo=true onde motivo_exclusao vazio (nenhuma inativação legítima
 * existia — a feature acabou de nascer). Quem tiver motivo preenchido fica.
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('vendas')
    const mortos = app.findRecordsByFilter(
      'vendas',
      "ativo != true && (motivo_exclusao = '' || motivo_exclusao = null)",
      '',
      5000,
      0,
    )
    let n = 0
    for (let i = 0; i < mortos.length; i++) {
      mortos[i].set('ativo', true)
      app.save(mortos[i])
      n++
    }
    console.log('[mig 0199] vendas reativadas: ' + n)
  },
  (app) => {
    // down: não reverte o backfill (reativar é o estado correto)
  },
)
