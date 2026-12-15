// pocketbase/hooks/conciliar_fatura.js
// POST /backend/v1/conciliar-fatura — conciliação INTERNA da fatura de cartão
// (Caminho A, decisão do Fábio 01/11/2026).
//
// A fatura de cartão não tem extrato OFX: o "fechamento" dela é interno —
// o CRÉDITO da transferência de pagamento (banco→cartão, transferencia_id)
// contra o LOTE de itens liquidados da competência. Conciliar = marcar os dois
// lados com conciliado = true quando a soma FECHA (crédito == soma dos itens).
//
// Réguas idênticas às da tela /faturas:
// - Crédito: lancamentos com transferencia_id != "", natureza Credito,
//   conta_pagamento = contaId, data na competência (mais recente se houver 2+).
// - Itens: conta_pagamento = contaId, vencimento (fallback data) na competência,
//   liquidado = true.
//
// Marcador: conciliado_mov_id = "fatura:<transferenciaId>" (sintético — nunca
// colide com ids de movimentos_extrato, que são pb_ de 15 chars).
//
// Idempotente: se todos já estão conciliados com o MESMO marcador → 200.
// action = "desconciliar" limpa o marcador nos dois lados.
//
// NÃO apaga nada. NÃO toca em movimentos_extrato (a conciliação bancária da
// conta corrente segue separada, no fluxo normal).

routerAdd(
  'POST',
  '/backend/v1/conciliar-fatura',
  (e) => {
    var authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { success: false, message: 'Não autenticado.' })
    }

    var toStr = function (v) {
      if (v === null || v === undefined) return ''
      return String(v).trim()
    }

    var round2 = function (n) {
      return Math.round(Number(n) * 100) / 100
    }

    try {
      var body = e.requestInfo().body || {}
      var action = toStr(body.action).toLowerCase() || 'conciliar'
      var contaId = toStr(body.contaId)
      var competencia = toStr(body.competencia) // YYYY-MM

      if (!contaId) {
        return e.json(400, { success: false, message: 'Conta do cartão não informada.' })
      }
      if (!/^\d{4}-\d{2}$/.test(competencia)) {
        return e.json(400, { success: false, message: 'Competência inválida (use YYYY-MM).' })
      }
      if (action !== 'conciliar' && action !== 'desconciliar') {
        return e.json(400, { success: false, message: 'Ação inválida (conciliar|desconciliar).' })
      }

      // 1. Créditos das transferências de pagamento na competência (a fatura
      // pode ser paga em 2+ transferências — caso out/26 Unique: 1.700,19 +
      // 7.778,98; conciliar TODOS contra o lote)
      var creditos = $app.findRecordsByFilter(
        'lancamentos',
        'transferencia_id != "" && natureza = "Credito" && conta_pagamento = {:conta}',
        '-data',
        0,
        0,
        { conta: contaId },
      )
      var creditosComp = []
      for (var i = 0; i < creditos.length; i++) {
        if (toStr(creditos[i].get('data')).slice(0, 7) === competencia) {
          creditosComp.push(creditos[i])
        }
      }
      var credito = creditosComp.length > 0 ? creditosComp[0] : null

      // 2. Itens liquidados da fatura (mesma régua do front — transferencia_id
      // = "" EXCLUI os créditos das transferências de pagamento, que também
      // têm conta_pagamento = cartão e liquidado = true; sem isso a soma
      // dobraria: 50 itens + 2 créditos = 2× a fatura)
      var itens = $app.findRecordsByFilter(
        'lancamentos',
        'conta_pagamento = {:conta} && liquidado = true && transferencia_id = ""',
        'vencimento',
        0,
        0,
        { conta: contaId },
      )
      var itensFatura = []
      for (var j = 0; j < itens.length; j++) {
        var venc = toStr(itens[j].get('vencimento') || itens[j].get('data')).slice(0, 7)
        if (venc === competencia) itensFatura.push(itens[j])
      }

      if (itensFatura.length === 0 && !credito) {
        return e.json(400, {
          success: false,
          message: 'Nenhum lançamento encontrado para ' + competencia + ' nesta conta.',
        })
      }

      var marcador =
        creditosComp.length > 0
          ? 'fatura:' +
            creditosComp
              .map((c) => toStr(c.get('transferencia_id')))
              .sort()
              .join(',')
          : 'fatura:sem-par'

      // -------------------------------------------------------------
      // DESCONCILIAR — limpa o marcador nos dois lados
      // -------------------------------------------------------------
      if (action === 'desconciliar') {
        var limpos = 0
        $app.runInTransaction((txApp) => {
          var alvos = itensFatura.slice()
          for (var ci = 0; ci < creditosComp.length; ci++) alvos.push(creditosComp[ci])
          for (var k = 0; k < alvos.length; k++) {
            var rec = txApp.findRecordById('lancamentos', alvos[k].id)
            if (
              rec.getBool('conciliado') &&
              toStr(rec.get('conciliado_mov_id')).indexOf('fatura:') === 0
            ) {
              rec.set('conciliado', false)
              rec.set('conciliado_mov_id', '')
              txApp.save(rec)
              limpos++
            }
          }
        })
        return e.json(200, {
          success: true,
          message: 'Fatura desconciliada (' + limpos + ' lançamento(s)).',
          desconciliados: limpos,
        })
      }

      // -------------------------------------------------------------
      // CONCILIAR — prova da soma antes de marcar
      // -------------------------------------------------------------
      if (!credito) {
        return e.json(400, {
          success: false,
          message:
            'Nenhuma transferência de pagamento encontrada na competência — a fatura precisa estar paga (transferência banco→cartão) para conciliar.',
        })
      }
      if (itensFatura.length === 0) {
        return e.json(400, {
          success: false,
          message: 'Nenhum item liquidado encontrado na competência.',
        })
      }

      var somaItens = 0
      var jaConciliadosOutro = 0
      var todosMeuMarcador = true
      for (var m = 0; m < itensFatura.length; m++) {
        somaItens += Number(itensFatura[m].get('valor') || 0)
        var conc = itensFatura[m].getBool('conciliado')
        var mid = toStr(itensFatura[m].get('conciliado_mov_id'))
        if (conc && mid && mid !== marcador) jaConciliadosOutro++
        if (!conc || mid !== marcador) todosMeuMarcador = false
      }
      somaItens = round2(somaItens)
      var somaCreditos = 0
      for (var sc = 0; sc < creditosComp.length; sc++) {
        somaCreditos += Number(creditosComp[sc].get('valor') || 0)
      }
      somaCreditos = round2(somaCreditos)

      // Idempotência: já conciliada com este marcador (créditos + itens)
      var todosCreditosOk = true
      for (var tc = 0; tc < creditosComp.length; tc++) {
        if (
          !creditosComp[tc].getBool('conciliado') ||
          toStr(creditosComp[tc].get('conciliado_mov_id')) !== marcador
        ) {
          todosCreditosOk = false
          break
        }
      }
      if (todosCreditosOk && todosMeuMarcador) {
        return e.json(200, {
          success: true,
          message: 'Fatura já conciliada.',
          jaConciliada: true,
        })
      }

      // PROVA: soma dos créditos == soma dos itens (tolerância 1 centavo)
      if (Math.abs(somaCreditos - somaItens) > 0.01) {
        return e.json(400, {
          success: false,
          message:
            'Divergência: ' +
            creditosComp.length +
            ' transferência(s) somam R$ ' +
            somaCreditos.toFixed(2) +
            ' ≠ soma dos itens R$ ' +
            somaItens.toFixed(2) +
            ' (' +
            itensFatura.length +
            ' item(ns)). Feche a fatura antes de conciliar.',
        })
      }

      // Aviso: itens já conciliados por outro vínculo (não bloqueia — o
      // marcador anterior pode ser resíduo; a troca é registrada)
      var aviso = ''
      if (jaConciliadosOutro > 0) {
        aviso =
          jaConciliadosOutro +
          ' item(ns) estavam conciliados com outro vínculo e foram re-marcados.'
      }

      var marcados = 0
      $app.runInTransaction((txApp) => {
        var alvos = itensFatura.slice()
        for (var ci = 0; ci < creditosComp.length; ci++) alvos.push(creditosComp[ci])
        for (var n = 0; n < alvos.length; n++) {
          var rec = txApp.findRecordById('lancamentos', alvos[n].id)
          rec.set('conciliado', true)
          rec.set('conciliado_mov_id', marcador)
          txApp.save(rec)
          marcados++
        }
      })

      return e.json(200, {
        success: true,
        message:
          'Fatura conciliada: ' +
          creditosComp.length +
          ' transferência(s) R$ ' +
          somaCreditos.toFixed(2) +
          ' = ' +
          itensFatura.length +
          ' item(ns) R$ ' +
          somaItens.toFixed(2) +
          (aviso ? ' · ' + aviso : ''),
        marcador: marcador,
        marcados: marcados,
      })
    } catch (err) {
      console.error('[conciliar_fatura] Erro:', err)
      return e.json(500, {
        success: false,
        message: 'Erro interno ao conciliar a fatura.',
      })
    }
  },
  $apis.requireAuth(),
)
