// Server-side route: POST /backend/v1/estoque/gatilho-vendas
// GATILHO HÍBRIDO (decisão do Fábio 22/10/2026) da baixa de estoque por venda.
//
// Desenho:
//   - Chamado pelo cron 'estoque_gatilho_cron' 30 min após cada tick do
//     consolidador (10:30 / 13:30 UTC = 07:30 / 10:30 BRT), e também pode ser
//     chamado manualmente com { de, ate } para backfill.
//   - Para cada dia da janela: busca vendas ATIVAS do dia, filtra as que ainda
//     NÃO têm movimentacao_estoque com origem='venda' e documento=venda.id
//     (idempotência por venda), e chama a rota do motor
//     POST /backend/v1/estoque/consumir-ficha { vendaId, modo:'auto' }
//     (modo auto = não exige validado=true — fila de revisão na tela é o freio).
//   - Orçamento de tempo: processa em lotes de vendas e retorna dias restantes
//     p/ o próximo tick (rota idempotente, re-rodada não duplica).
//   - Resposta: { sucesso, dias: [{dia, processadas, baixas, semVinculo, erros}],
//     restantes, duracaoMs }
//
// Autenticação: token ESTOQUE_MOV_TOKEN (query ?token= — padrão da casa).
//
// Regras JSVM: nada de escopo top-level; helpers inline; e.next() n/a (rota).

// Revisão 15/12/2026 (diagnóstico Lista de Compras): a fila travava porque
// vendas sem ficha técnica não geram movimento e voltavam em TODA execução,
// gastando o orçamento antes de chegar aos dias seguintes. Agora:
//   - dias processados do mais recente para o mais antigo (janela até 40 dias);
//   - vendas já baixadas saem por um conjunto pré-carregado do dia (1 consulta);
//   - venda que o motor processou sem gerar baixa fica adiada 6 h ($app.store),
//     e é tentada de novo depois (quando a FT for cadastrada, ela baixa sozinha);
//   - body.orcamentoMs (opcional, ≤ 24000) para o cron caber no próprio tempo.
routerAdd('POST', '/backend/v1/estoque/gatilho-vendas', (e) => {
  var inicioMs = Date.now()
  var BUDGET_MS = 24000
  var RETRY_MS = 6 * 3600 * 1000
  try {
    var bOrc = Number((e.requestInfo().body || {}).orcamentoMs || 0)
    if (bOrc >= 6000 && bOrc < BUDGET_MS) BUDGET_MS = bOrc
  } catch (_) {}

  function remainingSec() {
    var r = (BUDGET_MS - (Date.now() - inicioMs)) / 1000
    return r > 1 ? r : 1
  }

  function outOfTime() {
    return Date.now() - inicioMs > BUDGET_MS - 5000
  }

  function decodeCharcodes(s) {
    if (!s || !/^[\d,\s]+$/.test(String(s).substring(0, 40))) return s
    try {
      var parts = String(s).split(',')
      var out = ''
      for (var i = 0; i < parts.length; i++) {
        if (parts[i] !== '') out += String.fromCharCode(parseInt(parts[i], 10))
      }
      if (out.charCodeAt(0) === 0xfeff) out = out.substring(1)
      return out
    } catch (_) {
      return s
    }
  }

  function fmtDia(d) {
    return (
      d.getUTCFullYear() +
      '-' +
      ('0' + (d.getUTCMonth() + 1)).slice(-2) +
      '-' +
      ('0' + d.getUTCDate()).slice(-2)
    )
  }

  function diaMais(d, n) {
    var dt = new Date(d + 'T00:00:00Z')
    dt.setUTCDate(dt.getUTCDate() + n)
    return fmtDia(dt)
  }

  try {
    var body = e.requestInfo().body || {}

    // ------------------------------------------------------------------
    // Janela: body {de, ate} ou default D-1 (mesma régua do consolidador)
    // ------------------------------------------------------------------
    // fuso horário America/Sao_Paulo: UTC-3 — "hoje" é o dia de Brasília
    var hoje = fmtDia(new Date(Date.now() - 3 * 3600 * 1000))
    var de = String(body.de || '').trim()
    var ate = String(body.ate || '').trim()
    if (!de) de = diaMais(hoje, -1)
    if (!ate) ate = de

    // ------------------------------------------------------------------
    // Token do motor (reutiliza ESTOQUE_MOV_TOKEN)
    // ------------------------------------------------------------------
    var motorToken = ''
    try {
      motorToken = $secrets.get('ESTOQUE_MOV_TOKEN') || ''
    } catch (_) {
      motorToken = ''
    }
    if (!motorToken) {
      return e.json(500, { sucesso: false, erro: 'ESTOQUE_MOV_TOKEN ausente' })
    }

    var baseUrl = ''
    try {
      baseUrl = $secrets.get('PB_INSTANCE_URL') || ''
    } catch (_) {
      baseUrl = ''
    }
    if (!baseUrl) throw new Error('PB_INSTANCE_URL ausente: chamada à própria instância cancelada')
    baseUrl = String(baseUrl).replace(/\/+$/, '')

    // ------------------------------------------------------------------
    // Loop por dia — vendas ativas sem mov de venda ainda
    // ------------------------------------------------------------------
    var dias = []
    var d = ate
    while (true) {
      dias.push(d)
      if (d <= de) break
      d = diaMais(d, -1)
      if (dias.length >= 40) break // janela máxima 40 dias por chamada (mais recente primeiro)
    }
    var store = null
    try {
      store = $app.store()
    } catch (_) {
      store = null
    }
    var totalAdiadas = 0

    var resumoDias = []
    var diasRestantes = []
    var totalProcessadas = 0
    var totalBaixas = 0
    var totalSemVinculo = 0
    var totalErros = 0

    for (var di = 0; di < dias.length; di++) {
      if (outOfTime()) {
        diasRestantes.push(dias[di])
        for (var dr = di + 1; dr < dias.length; dr++) diasRestantes.push(dias[dr])
        break
      }
      var dia = dias[di]
      var deMs = dia + ' 00:00:00.000Z'
      var ateMs = dia + ' 23:59:59.999Z'

      // 15/12/2026 (aprovado pelo Fábio): a baixa passa a ser POR PEDIDO DE ITENS
      // (vendas_itens: filial + dia + numero_pedido), não por venda. Venda é pagamento:
      // um pedido pago em 2 formas vira 2 vendas (baixa em dobro), o delivery da Spazio
      // vem numerado "P…" e o salão "R58-007" (recibo de caixa) — nenhum casa com o
      // número dos itens. O motor recebe { pedido: {filial, dia, numero} } e grava
      // documento = 'ped_<filial>_<dia>_<numero>'. Pedido já baixado no modelo antigo
      // (documento = id de uma venda com o mesmo número) é reconhecido e pulado.
      // Vendas só servem para isso e para pular pedido 100% cancelado (ativo = false).
      var vendas = []
      var itensDia = []
      try {
        vendas = $app.findRecordsByFilter('vendas', 'data >= {:de} && data <= {:ate}', '', 0, 0, {
          de: deMs,
          ate: ateMs,
        })
        itensDia = $app.findRecordsByFilter(
          'vendas_itens',
          'data >= {:de} && data <= {:ate}',
          '',
          0,
          0,
          { de: deMs, ate: ateMs },
        )
      } catch (errV) {
        resumoDias.push({ dia: dia, erro: String(errV).slice(0, 120) })
        continue
      }

      var processadas = 0
      var baixas = 0
      var semVinculo = 0
      var erros = 0
      var puladas = 0
      var adiadas = 0

      // Vendas do dia que já têm baixa (uma consulta só)
      // 15/12/2026: um PEDIDO pago em 2+ formas vira 2+ vendas com o mesmo
      // numero_pedido; o motor expande os itens do pedido a cada venda (baixa
      // em dobro). Agora: no máximo UMA venda por pedido (filial|numero_pedido)
      // vai ao motor; se qualquer venda do pedido já tem baixa, o pedido está feito.
      var jaBaixadas = {}
      var pedidoFeito = {}
      function chavePedido(v) {
        var np = String(v.get('numero_pedido') || '').trim()
        return np ? String(v.get('filial') || '') + '|' + np : 'v|' + v.id
      }
      try {
        var movsDia = $app.findRecordsByFilter(
          'movimentacoes_estoque',
          "origem = 'venda' && data >= {:de} && data <= {:ate}",
          '',
          0,
          0,
          { de: deMs, ate: ateMs },
        )
        for (var mi = 0; mi < movsDia.length; mi++) {
          jaBaixadas[String(movsDia[mi].get('documento') || '')] = true
        }
      } catch (_) {}
      var vendaExiste = {}
      var vendaAtiva = {}
      for (var vj = 0; vj < vendas.length; vj++) {
        var chV = chavePedido(vendas[vj])
        vendaExiste[chV] = true
        if (vendas[vj].getBool('ativo')) vendaAtiva[chV] = true
        if (jaBaixadas[vendas[vj].id]) pedidoFeito[chV] = true
      }
      var pedidos = {}
      var ordemPed = []
      for (var ii = 0; ii < itensDia.length; ii++) {
        var fI = String(itensDia[ii].get('filial') || '').trim()
        var nI = String(itensDia[ii].get('numero_pedido') || '').trim()
        if (!fI || !nI) continue
        var kI = fI + '|' + nI
        if (!pedidos[kI]) {
          pedidos[kI] = { filial: fI, numero: nI }
          ordemPed.push(kI)
        }
      }
      var canceladas = 0

      for (var vi = 0; vi < ordemPed.length; vi++) {
        if (outOfTime()) {
          diasRestantes.push(dia)
          break
        }
        var chPed = ordemPed[vi]
        var ped = pedidos[chPed]
        var docPed = 'ped_' + ped.filial + '_' + dia + '_' + ped.numero
        if (pedidoFeito[chPed] || jaBaixadas[docPed]) {
          puladas++
          continue
        }
        if (vendaExiste[chPed] && !vendaAtiva[chPed]) {
          canceladas++
          continue
        }
        var chaveTent = 'gatilho_vendas_tentativa_' + docPed
        if (store) {
          try {
            var tAnt = Number(store.get(chaveTent) || 0)
            if (tAnt && Date.now() - tAnt < RETRY_MS) {
              adiadas++
              continue
            }
          } catch (_) {}
        }

        // Idempotência: já tem mov de venda com documento = do pedido?
        try {
          var jaTem = $app.findFirstRecordByFilter(
            'movimentacoes_estoque',
            "origem = 'venda' && documento = {:vid}",
            { vid: docPed },
          )
          if (jaTem) {
            puladas++
            continue
          }
        } catch (_) {
          // findFirst lança quando não acha — segue para processar
        }

        // Chama o motor (loopback) em modo auto
        try {
          var res = $http.send({
            url:
              baseUrl +
              '/backend/v1/estoque/consumir-ficha?token=' +
              encodeURIComponent(motorToken),
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              pedido: { filial: ped.filial, dia: dia, numero: ped.numero },
              modo: 'auto',
            }),
            timeout: remainingSec(),
          })
          var rj = null
          try {
            if (res.json) rj = res.json
          } catch (_) {
            rj = null
          }
          if (!rj) {
            try {
              rj = JSON.parse(decodeCharcodes(String(res.body || '')))
            } catch (_) {
              rj = null
            }
          }
          if (res.statusCode >= 200 && res.statusCode < 300 && rj) {
            processadas++
            baixas += Number(rj.baixasGeradas || 0)
            semVinculo += Number(rj.itensSemVinculo || 0)
            if (Number(rj.baixasGeradas || 0) === 0 && store) {
              try {
                store.set(chaveTent, Date.now())
              } catch (_) {}
            }
          } else {
            erros++
          }
        } catch (errMotor) {
          erros++
        }
      }

      totalProcessadas += processadas
      totalBaixas += baixas
      totalSemVinculo += semVinculo
      totalErros += erros
      totalAdiadas += adiadas
      resumoDias.push({
        adiadas: adiadas,
        canceladas: canceladas,
        dia: dia,
        pedidos: ordemPed.length,
        processadas: processadas,
        baixas: baixas,
        semVinculo: semVinculo,
        erros: erros,
        puladas: puladas,
      })
    }

    return e.json(200, {
      sucesso: true,
      janela: { de: de, ate: ate },
      dias: resumoDias,
      restantes: diasRestantes,
      totais: {
        processadas: totalProcessadas,
        baixas: totalBaixas,
        semVinculo: totalSemVinculo,
        erros: totalErros,
        adiadas: totalAdiadas,
      },
      duracaoMs: Date.now() - inicioMs,
    })
  } catch (errGeral) {
    console.error('[estoque/gatilho-vendas] Erro geral: ' + String(errGeral))
    return e.json(500, { sucesso: false, erro: 'Falha no gatilho de baixa por venda' })
  }
})
