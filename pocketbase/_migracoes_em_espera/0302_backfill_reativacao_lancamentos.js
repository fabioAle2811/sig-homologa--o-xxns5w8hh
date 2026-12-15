/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0302: Backfill de reativação em lote de 12 lançamentos liquidados órfãos (ativo=false -> ativo=true).
 *
 * Contexto: 12 lançamentos específicos com liquidado=true, conciliado=false e ativo=false
 * que ficaram invisíveis no painel de Conciliação e fora da DRE. A cerca de backend v0.0.1320
 * impede liquidar inativo; este backfill reativa os registros prévios à cerca.
 *
 * Segurança / Idempotência:
 * - Seleciona por ID E valida a condição de segurança:
 *   liquidado = true && conciliado = false && ativo = false && (conciliado_mov_id = '' || conciliado_mov_id = null)
 * - Atualiza ESTRITAMENTE o campo 'ativo' para true; nenhum outro campo é modificado.
 * - É no-op em banco vazio ou se o registro já estiver ativo=true ou divergente.
 * - Registros deliberadamente excluídos são respeitados e jamais tocados.
 */

migrate(
  (app) => {
    const targetIds = [
      '0dyfan89j99b0lp', // NF-e #328036, R$ 760,00
      'kmb9hi72h30civ1', // NF-e #40258, R$ 319,00 (total R$ 1.487,50)
      'p00qabpa11xdlfr', // NF-e #40258, R$ 1.168,50 (total R$ 1.487,50)
      'c3i58vugfcauykl', // NF-e #39675 parc 2, R$ 350,55 (total R$ 1.028,05)
      '1k3kpv73ow9qhl4', // NF-e #39675 parc 2, R$ 677,50 (total R$ 1.028,05)
      'gfbntxcuzdnxsvp', // NF-e #16612561 item 1, R$ 397,26
      'lkl9t8x9fd7zbx8', // NF-e #16612561 item 2, R$ 244,36
      'ux10qwynq2t80oc', // NF-e #16612561 item 3, R$ 528,02
      'jvrymvgk28wkzqs', // Energia elétrica Spazio #103133942, R$ 2.899,87
      '28jq0v2upy8776b', // NF-e #19488 Bella parc 2, R$ 1.240,25
      'blx6oi86cwimoxk', // NF-e #19547 Bella parc 2, R$ 537,50 (total R$ 1.064,00)
      'qjj50z4b3roa12n', // NF-e #19547 Bella parc 2, R$ 526,50 (total R$ 1.064,00)
    ]

    let reativados = 0
    let divergentes = 0
    let naoEncontrados = 0

    for (let i = 0; i < targetIds.length; i++) {
      const id = targetIds[i]
      let record = null

      try {
        record = app.findRecordById('lancamentos', id)
      } catch (_) {
        console.log(
          '[0302_backfill_reativacao_lancamentos] Registro id=' + id + ' não encontrado no banco.',
        )
        naoEncontrados++
        continue
      }

      if (!record) {
        naoEncontrados++
        continue
      }

      const isLiquidado = record.getBool('liquidado') === true
      const isConciliado = record.getBool('conciliado') === true
      const isAtivo = record.getBool('ativo') === true
      const conciliadoMovId = (record.getString('conciliado_mov_id') || '').trim()

      // Validação de segurança estrita:
      // Deve ser liquidado=true, conciliado=false, ativo=false, sem conciliado_mov_id
      if (isLiquidado && !isConciliado && !isAtivo && !conciliadoMovId) {
        record.set('ativo', true)
        app.save(record)
        reativados++
        console.log(
          '[0302_backfill_reativacao_lancamentos] ID ' +
            id +
            ' reativado com sucesso (ativo=true).',
        )
      } else {
        console.log(
          '[0302_backfill_reativacao_lancamentos] ID ' +
            id +
            ' divergiu das condições de segurança e NÃO foi alterado: ' +
            'liquidado=' +
            isLiquidado +
            ', conciliado=' +
            isConciliado +
            ', ativo=' +
            isAtivo +
            ', conciliado_mov_id=' +
            conciliadoMovId,
        )
        divergentes++
      }
    }

    console.log(
      '[0302_backfill_reativacao_lancamentos] Resumo: ' +
        reativados +
        ' reativado(s), ' +
        divergentes +
        ' divergente(s), ' +
        naoEncontrados +
        ' não encontrado(s).',
    )
  },
  (_app) => {
    // Migration de backfill pontual de reativação de dados; rollback não destrutivo.
  },
)
