/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0395: reparo pontual (passo 2) do bug v0.0.1778 (liquidação em
 * lote replicou o juro de R$ 0,01 em TODOS os itens do lote em vez de uma
 * única vez).
 *
 * Lote liq_1ss4cdt5mmeuyj1 (Giro INSS, 07/11/26) — lançamentos principais
 * (tipo_origem='lancamento'; os ajustes derivados duplicados já foram
 * desativados pela migração 0394):
 *   - z5phkv9lmcnecnz  — juros 0,01, valor_liquidacao 357,15 (MANTER: aqui
 *     mora o juro único de 0,01)
 *   - 204oxcwuocmp2p2  — juros 0,01, valor_liquidacao 426,31 (CORRIGIR:
 *     juros -> 0, valor_liquidacao -> 426,30)
 *
 * Resultado: soma dos itens = 783,45 (783,44 + 0,01 de juros uma única vez),
 * conforme o valor informado no modal de liquidação.
 *
 * Cerca de segurança: só mexe nos ids exatos e somente se pertencerem ao lote
 * liq_1ss4cdt5mmeuyj1 com tipo_origem='lancamento'. Idempotente: segunda
 * execução é no-op (Regra CERBERO mig 0359). Não toca em espelhos de plano de
 * contas (nenhum espelho é criado/alterado por este reparo).
 *
 * Em uma cópia limpa do projeto (replay de migrações) este reparo é no-op:
 * os ids alvo não existem lá.
 */
migrate(
  (app) => {
    const LOG = '[reparo_juros_item_2_liq_inss]'
    const LIQ_ID = 'liq_1ss4cdt5mmeuyj1'

    // id -> { juros, valor_liquidacao } esperados APÓS o reparo
    const ALVOS = {
      '204oxcwuocmp2p2': { juros: 0, valor_liquidacao: 426.3 },
      z5phkv9lmcnecnz: { juros: 0.01, valor_liquidacao: 357.15 },
    }

    let corrigidos = 0
    let jaCorretos = 0
    let naoEncontrados = 0
    let foraDaCerca = 0

    const ids = Object.keys(ALVOS)
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]
      const esperado = ALVOS[id]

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

      // Cerca de segurança: lançamento principal do lote alvo
      const tipoOrigem = String(rec.getString('tipo_origem') || '')
      const liqId = String(rec.getString('liquidacao_id') || '')
      if (tipoOrigem !== 'lancamento' || liqId !== LIQ_ID) {
        foraDaCerca++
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

      const juros = Number(rec.getFloat('juros') || 0)
      const vl = Number(rec.getFloat('valor_liquidacao') || 0)

      if (
        Math.abs(juros - esperado.juros) < 0.005 &&
        Math.abs(vl - esperado.valor_liquidacao) < 0.005
      ) {
        jaCorretos++
        continue
      }

      // Só grava o que está fora do esperado
      let mudou = false
      if (Math.abs(juros - esperado.juros) >= 0.005) {
        rec.set('juros', esperado.juros)
        mudou = true
      }
      if (Math.abs(vl - esperado.valor_liquidacao) >= 0.005) {
        rec.set('valor_liquidacao', esperado.valor_liquidacao)
        mudou = true
      }
      if (mudou) {
        app.save(rec)
        corrigidos++
      } else {
        jaCorretos++
      }
    }

    console.log(
      LOG +
        ' Concluido: corrigidos=' +
        corrigidos +
        ', ja_corretos=' +
        jaCorretos +
        ', fora_da_cerca=' +
        foraDaCerca +
        ', nao_encontrados=' +
        naoEncontrados,
    )
  },
  (app) => {
    // down: no-op — reparo pontual de dados, não revertido
    const LOG = '[reparo_juros_item_2_liq_inss]'
    console.log(LOG + ' down: no-op')
    return
  },
)
