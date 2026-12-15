/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0394: reparo pontual do bug v0.0.1778 (liquidação em lote replicou
 * a taxa por item — dois ajustes de juros de R$ 0,01 em vez de um).
 *
 * Alvo: ajustes derivados (tipo_origem='ajuste_liquidacao') do lote
 * liq_1ss4cdt5mmeuyj1 (Giro INSS, 09/11/26). O item z5phkv9lmcnecnz (primeiro
 * do lote) já recebeu juros=0,01 e valor_liquidacao=357,15 — portanto os DOIS
 * ajustes derivados (xsaa2kg288o39tp e br58094siacea3i) são redundantes: a
 * correção v0.0.1780 não geraria nenhum ajuste adicional (a taxa já está no
 * próprio item).
 *
 * Ação: desativa os dois ajustes (ativo=false — nunca deleta, padrão do
 * projeto: HADES/órfaos NF-e). Idempotente: se já estiverem inativos, é no-op
 * (Regra CERBERO mig 0359 — segunda execução de reparo é no-op).
 *
 * Em uma cópia limpa do projeto (replay de migrações) este reparo é no-op:
 * os ids alvo não existem lá.
 */
migrate(
  (app) => {
    const LOG = '[reparo_dedupe_ajuste_liquidacao]'
    const LIQ_ID = 'liq_1ss4cdt5mmeuyj1'
    const AJUSTES_DUPLICADOS = ['xsaa2kg288o39tp', 'br58094siacea3i']

    let desativados = 0
    let jaInativos = 0
    let naoEncontrados = 0

    for (let i = 0; i < AJUSTES_DUPLICADOS.length; i++) {
      const id = AJUSTES_DUPLICADOS[i]
      let rec = null
      try {
        rec = app.findRecordById('lancamentos', id)
      } catch (_) {
        naoEncontrados++
        continue
      }

      if (!rec) {
        naoEncontrados++
        continue
      }

      // Cerca de segurança: só mexe se for realmente um ajuste derivado do lote alvo
      const tipoOrigem = String(rec.getString('tipo_origem') || '')
      const liqId = String(rec.getString('liquidacao_id') || '')
      if (tipoOrigem !== 'ajuste_liquidacao' || liqId !== LIQ_ID) {
        console.log(
          LOG +
            ' AVISO: registro ' +
            id +
            ' nao bate com a cerca (tipo_origem=' +
            tipoOrigem +
            ', liquidacao_id=' +
            liqId +
            ') — pulado',
        )
        continue
      }

      if (rec.getBool('ativo') === false) {
        jaInativos++
        continue
      }

      rec.set('ativo', false)
      app.save(rec)
      desativados++
    }

    console.log(
      LOG +
        ' Concluido: desativados=' +
        desativados +
        ', ja_inativos=' +
        jaInativos +
        ', nao_encontrados=' +
        naoEncontrados,
    )
  },
  (app) => {
    // down: no-op — o reparo é pontual e a desativação não é revertida
    const LOG = '[reparo_dedupe_ajuste_liquidacao]'
    console.log(LOG + ' down: no-op')
    return
  },
)
