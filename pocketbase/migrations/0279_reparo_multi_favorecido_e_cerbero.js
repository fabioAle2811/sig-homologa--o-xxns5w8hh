/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0279: Reparo de lançamentos multi-favorecido órfãos e regra CERBERO.
 *
 * PASSO 2: Localizar as 4 pernas órfãs:
 * - Favorecidos: Alice Lima e Silva (x3osd0gnzxdaosk), Francisco Antonio Ferreira da Nóbrega (9x5ziffru8rphxa),
 *   Lucas Santos Pereira (05ixuscfdk8jhpz), Sandra Maria de Lira e Silva (zhyuam4naqo6bri).
 * - Conta/Grupo: osc4mbrgl5vd869 (4010100 - Despesas com Pessoal).
 * - Filial: Santo Disco.
 * - Criadas em 2026-10-20 ~19:34 UTC.
 * - Valores: R$ 760, R$ 1.232, R$ 1.320, R$ 880.
 *
 * Reparo:
 * - Gerar UM lote_id compartilhado único.
 * - Persistir UM mestre com is_rateio_master = true, valor total R$ 4.192, lote_id compartilhado, origem_rateio = ID do próprio mestre,
 *   recorrencia = 'Sempre' (mensal padrão), recorrencia_id compartilhado.
 * - Atualizar as 4 pernas com lote_id compartilhado, origem_rateio = ID do mestre, vencimento 28/10/2026, recorrencia = 'Sempre', recorrencia_id compartilhado.
 * - Idempotente: se já possuírem lote_id preenchido ou mestre já existir, não refaz.
 *
 * PASSO 3: Inserir regra CERBERO em regras_negocio (idempotente).
 */

migrate(
  (app) => {
    const colLancamentos = app.findCollectionByNameOrId('lancamentos')

    const targetFavorecidoIds = [
      'x3osd0gnzxdaosk', // Alice Lima e Silva (R$ 760)
      '9x5ziffru8rphxa', // Francisco Antonio Ferreira da Nóbrega (R$ 1.232)
      '05ixuscfdk8jhpz', // Lucas Santos Pereira (R$ 1.320)
      'zhyuam4naqo6bri', // Sandra Maria de Lira e Silva (R$ 880)
    ]

    // Buscar pernas órfãs específicas criadas em 20/10/2026 ~19:34 UTC
    const pernasOrfas = []
    for (let i = 0; i < targetFavorecidoIds.length; i++) {
      const favId = targetFavorecidoIds[i]
      try {
        const records = app.findRecordsByFilter(
          'lancamentos',
          'favorecido = {:fav} && filial = "Santo Disco" && conta = "osc4mbrgl5vd869" && created >= "2026-10-20 19:30:00.000Z" && created <= "2026-10-20 19:40:00.000Z"',
          'created',
          10,
          0,
          { fav: favId },
        )
        for (let r = 0; r < records.length; r++) {
          pernasOrfas.push(records[r])
        }
      } catch (err) {
        console.error(
          '[0279_reparo_multi_favorecido] Erro ao buscar pernas do favorecido ' + favId + ':',
          err,
        )
      }
    }

    // Filtrar apenas as que ainda estão órfãs (lote_id vazio ou origem_rateio vazia)
    const pernasParaReparar = pernasOrfas.filter((rec) => {
      const lote = (rec.getString('lote_id') || '').trim()
      const origem = (rec.getString('origem_rateio') || '').trim()
      return lote === '' || origem === ''
    })

    let reparadosCount = 0
    let loteIdCompartilhado = ''

    if (pernasParaReparar.length > 0) {
      // Verificar se já existe algum lote compartilhado em alguma das pernas
      for (let i = 0; i < pernasOrfas.length; i++) {
        const existingLote = (pernasOrfas[i].getString('lote_id') || '').trim()
        if (existingLote !== '') {
          loteIdCompartilhado = existingLote
          break
        }
      }

      if (!loteIdCompartilhado) {
        loteIdCompartilhado = 'lote-multifav-santo-disco-20261028-pessoal'
      }

      const recorrenciaIdCompartilhado = 'rec-multifav-20261028-mensal'

      // Verificar se o mestre de rateio já existe para esse lote_id
      let mestreRecord = null
      try {
        mestreRecord = app.findFirstRecordByFilter(
          colLancamentos,
          'lote_id = {:lote} && is_rateio_master = true',
          { lote: loteIdCompartilhado },
        )
      } catch (_) {}

      if (!mestreRecord) {
        mestreRecord = new Record(colLancamentos)
        mestreRecord.set('conta', 'osc4mbrgl5vd869')
        mestreRecord.set('data', '2026-10-20 00:00:00.000Z')
        mestreRecord.set('data_competencia', '2026-10-20 00:00:00.000Z')
        mestreRecord.set('vencimento', '2026-10-28 00:00:00.000Z')
        mestreRecord.set('descricao', 'Rateio Despesas com Pessoal - Multi-favorecido')
        mestreRecord.set('filial', 'Santo Disco')
        mestreRecord.set('tipo', 'Debito')
        mestreRecord.set('natureza', 'Debito')
        mestreRecord.set('tipo_pgto', 'Transferencia')
        mestreRecord.set('conta_pagamento', 'repiw0hhx9akas8')
        mestreRecord.set('valor', 4192) // 760 + 1232 + 1320 + 880
        mestreRecord.set('destino', 'Santo Disco')
        mestreRecord.set('tipo_mov', 'Nao Gera XML')
        mestreRecord.set('conciliado', false)
        mestreRecord.set('nf_assinada', false)
        mestreRecord.set('transf_mogo', 'Pendente')
        mestreRecord.set('lote_id', loteIdCompartilhado)
        mestreRecord.set('is_rateio_master', true)
        mestreRecord.set('recorrencia', 'Sempre')
        mestreRecord.set('recorrencia_id', recorrenciaIdCompartilhado)
        mestreRecord.set('ativo', true)
        mestreRecord.set('validado', false)
        app.save(mestreRecord)

        // Preencher origem_rateio com o ID do próprio mestre
        mestreRecord.set('origem_rateio', mestreRecord.id)
        app.save(mestreRecord)
        console.log(
          '[0279_reparo_multi_favorecido] Registro mestre criado com sucesso. ID: ' +
            mestreRecord.id +
            ' | lote_id: ' +
            loteIdCompartilhado,
        )
      }

      const mestreId = mestreRecord.id

      // Atualizar cada perna órfã
      for (let i = 0; i < pernasParaReparar.length; i++) {
        const perna = pernasParaReparar[i]
        perna.set('lote_id', loteIdCompartilhado)
        perna.set('origem_rateio', mestreId)
        perna.set('is_rateio_master', false)
        perna.set('recorrencia', 'Sempre')
        perna.set('recorrencia_id', recorrenciaIdCompartilhado)
        perna.set('vencimento', '2026-10-28 00:00:00.000Z')
        app.save(perna)
        reparadosCount++
      }

      console.log(
        '[0279_reparo_multi_favorecido] Reparo concluído: ' +
          reparadosCount +
          ' perna(s) reparada(s) com o lote_id compartilhado ' +
          loteIdCompartilhado +
          ' e mestre ' +
          mestreId +
          '.',
      )
    } else {
      console.log(
        '[0279_reparo_multi_favorecido] Nenhuma perna órfã pendente de reparo encontrada. Operação idempotente.',
      )
    }

    // -------------------------------------------------------------
    // PASSO 3: Regra CERBERO em regras_negocio
    // -------------------------------------------------------------
    const colRegras = app.findCollectionByNameOrId('regras_negocio')
    const tituloRegra = 'Multi-favorecido: lote, mestre e recorrência sempre persistidos'

    let regraExistente = null
    try {
      regraExistente = app.findFirstRecordByFilter(colRegras, 'titulo = {:t}', {
        t: tituloRegra,
      })
    } catch (_) {}

    if (!regraExistente) {
      const novaRegra = new Record(colRegras)
      novaRegra.set('modulo', 'Lancamentos')
      novaRegra.set('titulo', tituloRegra)
      novaRegra.set('status', 'Ativa')
      novaRegra.set('origem', 'v0.0.1228')
      novaRegra.set(
        'regra',
        'DADO um lançamento com múltiplos favorecidos, QUANDO ele é salvo, ENTÃO todas as pernas recebem o mesmo lote_id, o mestre com is_rateio_master true é persistido com origem_rateio, e a recorrência escolhida é gravada no mestre, e QUANDO a lista encontra registros com lote_id vazio ou origem_rateio vazia, ENTÃO a página renderiza com guarda e não entra em ErrorBoundary.',
      )
      novaRegra.set('filial', '')
      app.save(novaRegra)
      console.log(
        '[0279_reparo_multi_favorecido] Regra CERBERO inserida com sucesso: "' + tituloRegra + '".',
      )
    } else {
      console.log(
        '[0279_reparo_multi_favorecido] Regra CERBERO já existente: "' + tituloRegra + '".',
      )
    }
  },
  (app) => {
    // Reversão da regra CERBERO (dados das pernas não são destruídos)
    try {
      const colRegras = app.findCollectionByNameOrId('regras_negocio')
      const regra = app.findFirstRecordByFilter(colRegras, 'titulo = {:t}', {
        t: 'Multi-favorecido: lote, mestre e recorrência sempre persistidos',
      })
      if (regra) app.delete(regra)
    } catch (_) {}
  },
)
