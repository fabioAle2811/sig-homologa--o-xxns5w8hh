// Server-side route: POST /backend/v1/residuo/agente — v2
//
// ARQUITETURA (lição do E2E 04/10): o platform corta request HTTP em ~60s.
// Ciclo agente com leituras não cabe (fast morre sem relatório; reasoning
// vira 500 @59.8s). Solução: o HOOK pré-computa a evidência determinística
// (soma de vendas_itens por numero_pedido do dia/filial — SQL barato) e
// entrega a tabela no briefing. O agente (tier fast) SÓ julga e executa
// 1 update por venda — sem tool reads — e cabe no 60s.
//
// Dispara o agente "residuo-vendas" sobre o resíduo sintético (R58-*) de um
// dia. Contrato: nunca apaga — reescreve np real quando a prova fecha,
// marca ativo=false em cancelamento, anota "IA: <dúvida>" em caso ambíguo.
//
// Auth: header X-IfToken OU ?token= (mesmo padrão dos outros hooks) contra
// o segredo RESIDUO_AGENT_TOKEN.
//
// Body:
//   { dia: "2026-10-04" }        → processa o resíduo de 1 dia (1 filial ou todas)
//   { filial: "Santo Disco" }    → restringe a 1 filial (opcional)
//   { limite: 30 }               → máximo de vendas sintéticas por chamada (default 30)
//
// Resposta: { success, versao: "v2", resumo, processadas }

routerAdd(
  'POST',
  '/backend/v1/residuo/agente',
  (e) => {
    function readVal(map, wantKey) {
      if (!map) return ''
      for (const k in map) {
        if (String(k).toLowerCase() === wantKey) {
          const v = map[k]
          if (v === null || v === undefined) return ''
          if (Array.isArray(v)) return v.length > 0 ? String(v[0]) : ''
          return String(v)
        }
      }
      return ''
    }

    const token =
      readVal(e.requestInfo().headers, 'x-iftoken') || readVal(e.requestInfo().query, 'token')

    let expected = ''
    try {
      expected = $secrets.get('RESIDUO_AGENT_TOKEN') || ''
    } catch (err) {
      expected = ''
    }
    if (!expected || token !== expected) {
      return e.json(401, { error: 'Token inválido' })
    }

    const body = e.requestInfo().body || {}
    const dia = String(body.dia || '').trim()
    const filial = String(body.filial || '').trim()
    const limite = Math.min(Math.max(Number(body.limite || 30), 1), 200)

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) {
      return e.json(400, { error: 'dia deve ser YYYY-MM-DD' })
    }

    // raio do resíduo
    let filtro = "numero_pedido ~ 'R58-' && data = {:dia}"
    const bind = { dia: dia + ' 00:00:00.000Z' }
    if (filial) {
      filtro += ' && filial = {:filial}'
      bind.filial = filial
    }
    let alvos = []
    try {
      alvos = $app.findRecordsByFilter('vendas', filtro, '-valor', limite, 0, bind)
    } catch (err) {
      return e.json(500, { error: 'falha ao listar resíduo', detalhe: String(err) })
    }
    if (alvos.length === 0) {
      return e.json(200, {
        success: true,
        versao: 'v2',
        processadas: 0,
        resumo: 'Sem resíduo sintético no dia.',
      })
    }

    // EVIDÊNCIA PRÉ-MASTIGADA: soma dos itens por np (vendas_itens do dia/filial)
    let fItens = 'data = {:dia}'
    const bindItens = { dia: dia + ' 00:00:00.000Z' }
    if (filial) {
      fItens += ' && filial = {:filial}'
      bindItens.filial = filial
    }
    let itens = []
    try {
      itens = $app.findRecordsByFilter('vendas_itens', fItens, '', 500, 0, bindItens)
    } catch (err) {
      itens = []
    }
    const somaPorNp = {}
    const nPorNp = {}
    for (let i = 0; i < itens.length; i++) {
      const np = itens[i].getString('numero_pedido') || ''
      if (!np) continue
      const val = itens[i].getFloat('valor') || 0
      somaPorNp[np] = (somaPorNp[np] || 0) + val
      nPorNp[np] = (nPorNp[np] || 0) + 1
    }
    // tabela compacta np → soma (ordenada por np)
    const nps = Object.keys(somaPorNp).sort()
    const tabela = nps
      .map(function (np) {
        return np + ' = ' + somaPorNp[np].toFixed(2) + ' (' + nPorNp[np] + ' itens)'
      })
      .join('\n')

    // briefing por venda
    const lista = alvos
      .map((r) => {
        return (
          'id=' +
          r.id +
          ' np=' +
          (r.getString('numero_pedido') || '') +
          ' canal=' +
          (r.getString('canal') || '') +
          ' modalidade=' +
          (r.getString('modalidade') || '') +
          ' valor=' +
          (r.getString('valor') || '0') +
          ' hora=' +
          (r.getString('hora') || '') +
          ' cliente=' +
          (r.getString('cliente') || '') +
          ' obs=' +
          (r.getString('observacao') || '')
        )
      })
      .join('\n')

    const mensagem =
      'Processe o resíduo sintético de ' +
      dia +
      (filial ? ' (' + filial + ')' : '') +
      '. A evidência JÁ FOI PRÉ-COMPUTADA abaixo — NÃO use tools de leitura; julgue cada venda com a tabela e execute 1 update por venda conforme o system prompt.\n\n' +
      '=== VENDAS SINTÉTICAS (julgar + 1 update cada) ===\n' +
      lista +
      '\n\n=== SOMA DOS ITENS POR NUMERO_PEDIDO (vendas_itens do dia; só pizzas — soma não fechar não prova inexistência) ===\n' +
      (tabela || '(nenhum item registrado no dia)')

    let resultado
    try {
      resultado = $ai.agent('residuo-vendas').chat({
        user_id: 'pmw0uuska8ljc2y',
        conversation_id: null,
        message: mensagem,
      })
    } catch (err) {
      let msg = String(err && err.message ? err.message : err)
      let status = 502
      try {
        if (err instanceof SkipAiConfigError) status = 503
        else if (err instanceof SkipAiAgentsError) status = err.status || 500
      } catch (_) {}
      return e.json(status, { error: 'agente falhou', detalhe: msg.slice(0, 400) })
    }

    return e.json(200, {
      success: true,
      versao: 'v2',
      processadas: alvos.length,
      conversation_id: resultado.conversation_id || '',
      resumo: (resultado.content || '').slice(0, 4000),
    })
  },
  // Sem $apis.requireAuth: auth pelo X-IfToken/?token= (mesmo padrão dos hooks).
)

// DEBUG: lê as mensagens de uma conversa do agente (diagnóstico)
routerAdd('POST', '/backend/v1/residuo/debug', (e) => {
  function readVal(map, wantKey) {
    if (!map) return ''
    for (const k in map) {
      if (String(k).toLowerCase() === wantKey) {
        const v = map[k]
        if (v === null || v === undefined) return ''
        if (Array.isArray(v)) return v.length > 0 ? String(v[0]) : ''
        return String(v)
      }
    }
    return ''
  }

  const token =
    readVal(e.requestInfo().headers, 'x-iftoken') || readVal(e.requestInfo().query, 'token')
  let expected = ''
  try {
    expected = $secrets.get('RESIDUO_AGENT_TOKEN') || ''
  } catch (err) {}
  if (!expected || token !== expected) {
    return e.json(401, { error: 'Token inválido' })
  }

  const body = e.requestInfo().body || {}
  const conv = String(body.conversation_id || '').trim()
  if (!conv) return e.json(400, { error: 'conversation_id obrigatório' })

  try {
    const msgs = $ai
      .agent('residuo-vendas')
      .listMessages({ conversation_id: conv, user_id: 'pmw0uuska8ljc2y', limit: 50 })
    return e.json(200, { success: true, total: msgs.length || 0, mensagens: msgs })
  } catch (err) {
    return e.json(500, { error: 'falha listMessages', detalhe: String(err).slice(0, 400) })
  }
})
