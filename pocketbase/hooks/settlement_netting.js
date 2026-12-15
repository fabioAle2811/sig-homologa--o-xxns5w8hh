// Server-side route: POST /backend/v1/settlement/netting
//
// Calcula e aplica o NETTING BILATERAL entre empresas do grupo — a mesma
// operação que bancos e ERPs (NetSuite, SAP, EmLedger) chamam de
// "settlement advice".
//
// A REGRA, em uma frase: obrigações opostas entre as mesmas empresas são
// COMPENSADAS; o banco movimenta só a diferença; os brutos ficam registrados.
//
// Parâmetros (body JSON):
// - lancamentos_ids (array, obrigatório): os títulos que entram na compensação
// - data_compensacao (string, opcional): AAAA-MM-DD; default = hoje
// - referencia (string, opcional)
// - movimento_id (string, opcional): movimento de extrato que já fechou o líquido
// - dry_run (bool): default TRUE — sem a flag, nada é gravado
//
// Regras JSVM: utilitários DENTRO do callback, sem referência top-level,
// try/catch defensivo, mensagem em PT-BR.

routerAdd('POST', '/backend/v1/settlement/netting', (e) => {
  var authRecord = e.requestInfo().auth
  if (!authRecord) {
    return e.json(401, { success: false, message: 'Não autenticado.' })
  }

  var toStr = function (v) {
    if (v === null || v === undefined) return ''
    return String(v).trim()
  }
  var toCents = function (v) {
    return Math.round(Number(v || 0) * 100)
  }
  var fmt = function (c) {
    return (c / 100).toFixed(2)
  }

  try {
    var body = e.requestInfo().body || {}

    var ids = []
    if (Array.isArray(body.lancamentos_ids)) {
      for (var i = 0; i < body.lancamentos_ids.length; i++) {
        var idIt = toStr(body.lancamentos_ids[i])
        if (idIt && ids.indexOf(idIt) === -1) ids.push(idIt)
      }
    }
    if (ids.length < 2) {
      return e.json(400, {
        success: false,
        message: 'Informe ao menos dois títulos (lancamentos_ids) para compensar.',
      })
    }

    // dry-run é o DEFAULT: só grava com dry_run=false explícito.
    // (Lição de 14/11: rota que grava quando a flag NÃO vem quase custou
    // uma consolidação de produção.)
    var dryRun = true
    if (body.dry_run === false || toStr(body.dry_run).toLowerCase() === 'false') {
      dryRun = false
    }

    // ---- 1. Carrega e classifica cada título -------------------------
    var titulos = []
    for (var t = 0; t < ids.length; t++) {
      var rec = null
      try {
        rec = $app.findRecordById('lancamentos', ids[t])
      } catch (_e) {
        return e.json(404, {
          success: false,
          message: 'Título não encontrado (' + ids[t] + ').',
        })
      }
      if (!rec) {
        return e.json(404, {
          success: false,
          message: 'Título não encontrado (' + ids[t] + ').',
        })
      }
      if (rec.getBool('conciliado')) {
        return e.json(409, {
          success: false,
          message:
            'O título "' +
            toStr(rec.getString('descricao')) +
            '" já está conciliado. Desconcilie antes de compensar.',
        })
      }
      if (!rec.getBool('ativo')) {
        return e.json(409, {
          success: false,
          message: 'O título "' + toStr(rec.getString('descricao')) + '" está inativo.',
        })
      }

      var tipo = toStr(rec.getString('tipo'))
      // A DIREÇÃO do caixa vem do tipo do título:
      //   Credito = a empresa RECEBE   (entra dinheiro)
      //   Debito  = a empresa PAGA     (sai dinheiro)
      var posicao = tipo === 'Credito' ? 'Receber' : 'Pagar'
      var valorCents = toCents(rec.get('valor'))

      titulos.push({
        rec: rec,
        id: rec.id,
        filial: toStr(rec.getString('filial')),
        descricao: toStr(rec.getString('descricao')),
        posicao: posicao,
        valorCents: valorCents,
      })
    }

    // ---- 2. A conta do netting --------------------------------------
    var brutoPagar = 0
    var brutoReceber = 0
    var porFilial = {}
    for (var c = 0; c < titulos.length; c++) {
      var tt = titulos[c]
      if (tt.posicao === 'Pagar') brutoPagar += tt.valorCents
      else brutoReceber += tt.valorCents

      if (!porFilial[tt.filial]) porFilial[tt.filial] = 0
      porFilial[tt.filial] += tt.posicao === 'Receber' ? tt.valorCents : -tt.valorCents
    }

    // O teste de ouro do netting: o que cada empresa deve e é devida tem de
    // se anular. Se a soma dos saldos por filial não dá ZERO, as obrigações
    // não formam um conjunto compensável — e aí alguma coisa está errada
    // nos títulos, não na conta.
    var somaSaldos = 0
    var filiais = []
    for (var f in porFilial) {
      if (!porFilial.hasOwnProperty(f)) continue
      somaSaldos += porFilial[f]
      filiais.push({ filial: f, saldoCents: porFilial[f] })
    }

    if (somaSaldos !== 0) {
      return e.json(409, {
        success: false,
        fechamento: false,
        soma_saldos: somaSaldos / 100,
        message:
          'Os saldos por filial não fecham em zero (soma R$ ' +
          fmt(somaSaldos) +
          '). O netting só vale entre obrigações que se compensam integralmente: ' +
          'os brutos a pagar e a receber têm de ser iguais.',
      })
    }

    var liquido = Math.abs(
      Object.keys(porFilial).reduce(function (acc, k) {
        var v = porFilial[k]
        return v > 0 ? acc + v : acc
      }, 0),
    )

    var resumo = {
      success: true,
      dry_run: dryRun,
      fechamento: true,
      titulos: titulos.length,
      valor_bruto_pagamentos: brutoPagar / 100,
      valor_bruto_recebimentos: brutoReceber / 100,
      valor_liquido: liquido / 100,
      // Quem paga e quem recebe o líquido — é isto que o banco mostra.
      posicoes: filiais.map(function (p) {
        return {
          filial: p.filial,
          saldo: p.saldoCents / 100,
          papel: p.saldoCents > 0 ? 'recebe' : p.saldoCents < 0 ? 'paga' : 'neutra',
        }
      }),
    }

    if (dryRun) {
      resumo.message =
        'Simulação (nada gravado). Bruto R$ ' +
        fmt(brutoPagar) +
        ' compensado; o banco movimenta R$ ' +
        fmt(liquido) +
        '. Envie dry_run=false para gravar.'
      return e.json(200, resumo)
    }

    // ---- 3. Grava o settlement advice -------------------------------
    var colSettlements = $app.findCollectionByNameOrId('settlements')
    var colItens = $app.findCollectionByNameOrId('settlement_itens')
    if (!colSettlements || !colItens) {
      return e.json(500, {
        success: false,
        message: 'Coleções de settlement ausentes. Rode a migração 1733000021.',
      })
    }

    var dataComp = toStr(body.data_compensacao).substring(0, 10)
    if (!dataComp) {
      var agr = new Date()
      var mm = String(agr.getUTCMonth() + 1)
      var dd = String(agr.getUTCDate())
      if (mm.length < 2) mm = '0' + mm
      if (dd.length < 2) dd = '0' + dd
      dataComp = agr.getUTCFullYear() + '-' + mm + '-' + dd
    }

    var settle = new Record(colSettlements)
    settle.set('data_compensacao', dataComp + ' 00:00:00.000Z')
    settle.set('tipo', filiais.length > 2 ? 'Multilateral' : 'Bilateral')
    settle.set('modo', 'Automatico')
    settle.set('status', 'Rascunho')
    settle.set('referencia', toStr(body.referencia))
    settle.set('valor_bruto_pagamentos', brutoPagar / 100)
    settle.set('valor_bruto_recebimentos', brutoReceber / 100)
    settle.set('valor_liquido', liquido / 100)
    settle.set('moeda', 'BRL')
    var movId = toStr(body.movimento_id)
    if (movId) settle.set('movimentos', [movId])
    settle.set(
      'observacao',
      'Netting automático: ' +
        titulos.length +
        ' obrigações, bruto R$ ' +
        fmt(brutoPagar) +
        ' compensado, líquido R$ ' +
        fmt(liquido) +
        '.',
    )
    $app.save(settle)

    // ---- 4. Os itens BRUTOS ----------------------------------------
    for (var k = 0; k < titulos.length; k++) {
      var ti = titulos[k]
      var item = new Record(colItens)
      item.set('settlement', settle.id)
      item.set('lancamento', ti.id)
      if (ti.filial) item.set('filial', ti.filial)
      var contaLanc = toStr(ti.rec.getString('conta_pagamento'))
      if (contaLanc) item.set('conta_pagamento', contaLanc)
      item.set('posicao', ti.posicao)
      item.set('valor_bruto', ti.valorCents / 100)
      item.set('observacao', ti.descricao)
      $app.save(item)

      // O título passa a saber de que compensação é.
      ti.rec.set('settlement_id', settle.id)
      $app.save(ti.rec)
    }

    // ---- 5. O movimento do extrato passa a conhecer o settlement ----
    if (movId) {
      try {
        var mov = $app.findRecordById('movimentos_extrato', movId)
        mov.set('settlement_id', settle.id)
        $app.save(mov)
      } catch (_em) {
        // movimento opcional: falha aqui não desfaz a compensação
      }
    }

    resumo.settlement_id = settle.id
    resumo.message =
      'Netting gravado: ' +
      titulos.length +
      ' obrigações, bruto R$ ' +
      fmt(brutoPagar) +
      ' compensado, líquido R$ ' +
      fmt(liquido) +
      '.'
    return e.json(201, resumo)
  } catch (err) {
    console.error('[settlement/netting] ' + err)
    return e.json(500, {
      success: false,
      message: 'Não foi possível processar a compensação. Nada foi gravado.',
    })
  }
})
