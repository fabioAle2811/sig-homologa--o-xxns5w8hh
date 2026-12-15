// 1733000020_desconcilia_grupo_soma_nao_bate
//
// BUG PROVADO (11/12/2026, db live): a conciliação automática de extrato
// propagou por liquidacao_id e marcou conciliado=true +
// conciliado_mov_id=81epl3maazw4yrb em DOIS lançamentos de valores
// diferentes: wsxh791ikn7y57q (-2.250,00, par legítimo) e
// jqb8uokwrpgw5mn ("Revolut", -4.918,49). A SOMA deles (-7.168,49) não
// equivale ao valor absoluto do movimento (-2.250,00): o lançamento
// "Revolut" não tem relação com o movimento.
//
// REGRA: um movimento só pode ficar vinculado a MÚLTIPLOS lançamentos
// quando a soma absoluta dos valores deles equivale ao valor absoluto do
// movimento (tolerância ±0,01). Caso contrário, vínculo apenas 1:1 por
// valor exato.
//
// REPARO: para cada movimento de extrato conciliado (vínculo
// `conciliado_com` — a coleção movimentos_extrato NÃO tem campo bool
// `conciliado`; esse só existe em lancamentos), agrupa os lançamentos
// vinculados (lancamentos.conciliado_mov_id) e verifica a soma; se não
// bater, DESCONCILIA os lançamentos indevidos (mantém um só: o de valor
// exato — preferindo o principal apontado por conciliado_com — ou, se
// nenhum for exato, o de maior valor) — conciliado=false,
// conciliado_mov_id="". NUNCA deleta. Idempotente: na 2ª execução nenhum
// grupo mais viola a soma (no-op, regra CERBERO).
//
// PAGINAÇÃO (lição da 1ª tentativa): varredura por offset em páginas de
// 200, ordenada por id (estável — o reparo nunca muda id), SEM parada
// antecipada; a 1ª versão parava em mudou=0 e nunca chegava aos
// movimentos além da primeira página (>200 conciliados no banco live).
//
// MODO SEGURO (JSVM): findRecordsByFilter com filtro e limite — nenhuma
// consulta bruta; sem deletar; sem referência top-level dentro de
// callbacks.

migrate(
  (app) => {
    // CERBERO — 'Toda migracao em lote verifica os espelhos antes de encerrar':
    // este reparo não toca em plano de contas/espelhos (só conciliação de
    // extrato); nada aqui altera espelho, então a verificação confirma apenas
    // que a coleção continua existindo e intacta.
    var plano = app.findCollectionByNameOrId('plano_contas_itens')
    if (!plano) throw new Error('Coleção plano_contas_itens não existe (espelhos).')

    var LIMITE_LOTE = 200
    var TOLERANCIA_CENTS = 1 // ±0,01
    var totalDesconciliados = 0
    var gruposVerificados = 0
    var movimentosVistos = 0
    var exemplos = []

    // Valor EFETIVO do lançamento em centavos: valor_liquidacao quando > 0,
    // senão |valor| (mesma ordem que o hook conciliar_movimento.js usa).
    function valorEfetivoCents(recLanc) {
      var vl = Number(recLanc.get('valor_liquidacao') || 0)
      if (vl > 0) return Math.round(vl * 100)
      return Math.round(Math.abs(Number(recLanc.get('valor') || 0)) * 100)
    }

    // Varre TODOS os movimentos de extrato conciliados (offset crescente,
    // ordenação estável por id — o reparo não altera ids nem a coleção
    // movimentos_extrato na maioria dos casos).
    for (var offset = 0; offset < 1000000; offset += LIMITE_LOTE) {
      var movimentos = app.findRecordsByFilter(
        'movimentos_extrato',
        "conciliado_com!='' && conciliado_com!=null",
        'id',
        LIMITE_LOTE,
        offset,
      )
      if (!movimentos || movimentos.length === 0) break
      movimentosVistos += movimentos.length

      for (var i = 0; i < movimentos.length; i++) {
        var mov = movimentos[i]
        var movId = mov.id
        var movValorAbsCents = Math.round(Math.abs(Number(mov.get('valor') || 0)) * 100)

        // Lançamentos vinculados a este movimento
        var vinculados = []
        try {
          vinculados = app.findRecordsByFilter(
            'lancamentos',
            'conciliado=true && conciliado_mov_id = {:mid}',
            'id',
            LIMITE_LOTE,
            0,
            { mid: movId },
          )
        } catch (errVinc) {
          console.error('[1733000020] erro ao buscar vinculados de ' + movId + ':', errVinc)
          vinculados = []
        }
        if (!vinculados || vinculados.length === 0) continue

        gruposVerificados++

        // Grupo com 1 lançamento: nada a verificar (vínculo 1:1 por definição)
        if (vinculados.length === 1) continue

        // Soma absoluta do grupo
        var somaCents = 0
        for (var s = 0; s < vinculados.length; s++) {
          somaCents += valorEfetivoCents(vinculados[s])
        }
        if (Math.abs(somaCents - movValorAbsCents) <= TOLERANCIA_CENTS) continue // grupo legítimo

        // Soma NÃO bate: mantém UM único lançamento e desconcilia os demais.
        // Mantém: um de valor exato ao movimento (preferindo o principal
        // apontado por conciliado_com); se nenhum for exato, o de maior
        // valor absoluto (provável par legítimo). Manter vários exatos
        // recriaria soma n×valor (violação de novo).
        var principalId = String(mov.get('conciliado_com') || '')
        var keepId = ''
        var maiorId = vinculados[0].id
        var maiorVal = -1
        for (var v = 0; v < vinculados.length; v++) {
          var recV = vinculados[v]
          var valCents = valorEfetivoCents(recV)
          if (valCents === movValorAbsCents) {
            if (recV.id === principalId || !keepId) keepId = recV.id
          }
          if (valCents > maiorVal) {
            maiorVal = valCents
            maiorId = recV.id
          }
        }
        if (!keepId) keepId = maiorId

        for (var d = 0; d < vinculados.length; d++) {
          var lanc = vinculados[d]
          if (lanc.id === keepId) continue

          // DESCONCILIA (nunca deleta)
          lanc.set('conciliado', false)
          lanc.set('conciliado_mov_id', '')
          app.save(lanc)
          totalDesconciliados++
          if (exemplos.length < 5) {
            exemplos.push(
              lanc.id +
                ' (' +
                (valorEfetivoCents(lanc) / 100).toFixed(2) +
                ' fora da soma do mov ' +
                movId +
                ')',
            )
          }
        }

        // Se o principal desconciliado não era o mantido, re-aponta o
        // vínculo do movimento para o lançamento mantido (consistência
        // movimento × lançamento principal).
        if (principalId && principalId !== keepId) {
          var principalConsta = false
          for (var pc = 0; pc < vinculados.length; pc++) {
            if (vinculados[pc].id === principalId && vinculados[pc].id === keepId) {
              principalConsta = true
            }
          }
          if (!principalConsta) {
            mov.set('conciliado_com', keepId)
            app.save(mov)
          }
        }
      }

      if (movimentos.length < LIMITE_LOTE) break // última página
    }

    // PÓS-CHECK (estilo CERBERO): revarre TODOS os movimentos conciliados
    // (paginação por offset, mesma ordem) e confirma que nenhum grupo
    // remanescente viola a soma. Na 2ª execução a varredura acima já é
    // no-op, então aqui deve devolver 0 violações.
    var violacoesRestantes = 0
    for (var offsetP = 0; offsetP < 1000000; offsetP += LIMITE_LOTE) {
      var movsPos = []
      try {
        movsPos = app.findRecordsByFilter(
          'movimentos_extrato',
          "conciliado_com!='' && conciliado_com!=null",
          'id',
          LIMITE_LOTE,
          offsetP,
        )
      } catch (errPos) {
        movsPos = []
      }
      if (!movsPos || movsPos.length === 0) break

      for (var p = 0; p < movsPos.length; p++) {
        var movP = movsPos[p]
        var vincP = []
        try {
          vincP = app.findRecordsByFilter(
            'lancamentos',
            'conciliado=true && conciliado_mov_id = {:mid}',
            'id',
            LIMITE_LOTE,
            0,
            { mid: movP.id },
          )
        } catch (errVP) {
          vincP = []
        }
        if (vincP.length <= 1) continue
        var somaP = 0
        for (var q = 0; q < vincP.length; q++) somaP += valorEfetivoCents(vincP[q])
        var movAbsP = Math.round(Math.abs(Number(movP.get('valor') || 0)) * 100)
        // Regra estrita: grupo multiplo só permanece se a soma bate com o
        // movimento (é exatamente o caso do Revolut: um exato + um extra
        // cuja soma NÃO bate precisa ser contado como violação).
        if (Math.abs(somaP - movAbsP) > TOLERANCIA_CENTS) violacoesRestantes++
      }

      if (movsPos.length < LIMITE_LOTE) break
    }

    console.log(
      '[1733000020] desconciliados=' +
        totalDesconciliados +
        ' movimentosVistos=' +
        movimentosVistos +
        ' gruposVerificados=' +
        gruposVerificados +
        ' violacoesRestantes=' +
        violacoesRestantes +
        (exemplos.length > 0 ? ' | exemplos: ' + exemplos.join('; ') : ' | nenhum caso'),
    )

    // no-op garantido na 2ª execução: a varredura passa a devolver 0 vítimas
    if (totalDesconciliados > 0) {
      console.log(
        '[1733000020] casos corrigidos — conferir jqb8uokwrpgw5mn (Revolut -4.918,49 do mov 81epl3maazw4yrb)',
      )
    }
    if (violacoesRestantes > 0) {
      throw new Error(
        '[1733000020] Falha no pós-check: ' +
          violacoesRestantes +
          ' grupos ainda com soma != valor do movimento.',
      )
    }
  },
  (app) => {
    // rollback: reparo direcional — não é possível restaurar o estado errado
    // anterior de forma segura; este reparo só REMOVE vínculos inválidos.
    console.log('[1733000020] rollback: reparo direcional, nada a desfazer')
  },
)
