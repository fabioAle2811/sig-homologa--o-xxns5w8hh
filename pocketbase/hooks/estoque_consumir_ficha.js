// Server-side route: POST /backend/v1/estoque/consumir-ficha
// Motor de consumo de estoque e expansão de ficha técnica orientado a vendas validadas.
//
// Autenticação:
// Token secreto via header (X-IfToken / Authorization Bearer) ou query param ?token=
// comparado contra ESTOQUE_MOV_TOKEN, VENDAS_CONSOLIDAR_TOKEN ou VENDAS_ITENS_INGEST_TOKEN.
//
// Body:
// { "vendaId": "<string>" }
//
// Regras:
// - Valida existência e validado === true da venda; 400 se inexistente ou não validada.
// - Idempotência: deduplica contra movimentacoes_estoque existentes com origem = 'venda' e documento = vendaId.
// - Para cada item em vendas_itens do pedido da venda:
//   - Resolução de produto por produto_id (se relation preenchida) ou fallback normalizado idêntico a resolverProduto.
//   - Se não resolvido: contabilizado em itensSemVinculo.
//   - Se resolvido:
//     * tipo Revenda E conta_estoque === true -> 1 movimentacao_estoque (baixa, item_tipo: produto)
//     * tipo Producao ou Composto -> expansão recursiva em produto_insumos até profundidade 2:
//       componentes sku com conta_estoque === true geram baixa com fator_correcao (gross = liquid / (1 - fc/100)).
//       componentes produto entram na recursão com cycle guard por produto.
// - Itens sem conta_estoque são contabilizados em itensSemVinculo.
// - Resposta: { itensProcessados, itensSemVinculo, baixasGeradas, duplicatasEvitadas, duracaoMs }
//
// Regras JSVM PocketBase:
// - Nada de escopo top-level referenciado dentro de callbacks de hook.
// - Todas as funções auxiliares e caches inline dentro do callback do routerAdd.
// - try/catch ao redor de operações de banco e parsing.
// - Erros logados com prefixo [estoque/consumir-ficha] e mensagens em Português do Brasil.

routerAdd('POST', '/backend/v1/estoque/consumir-ficha', (e) => {
  var inicioMs = Date.now()

  // ---------------------------------------------------------------------------
  // 1. Extração de cabeçalhos e validação de autenticação por token de segredo
  // ---------------------------------------------------------------------------
  function lerHeaderOuQuery(map, wantKey) {
    if (!map) return ''
    for (var k in map) {
      if (String(k).toLowerCase() === wantKey) {
        var v = map[k]
        if (v === null || v === undefined) return ''
        if (Array.isArray(v)) return v.length > 0 ? String(v[0]) : ''
        return String(v)
      }
    }
    return ''
  }

  var tokenRecebido =
    lerHeaderOuQuery(e.requestInfo().headers, 'x-iftoken') ||
    lerHeaderOuQuery(e.requestInfo().query, 'token')

  if (!tokenRecebido) {
    var authHeader = lerHeaderOuQuery(e.requestInfo().headers, 'authorization')
    if (authHeader && authHeader.toLowerCase().indexOf('bearer ') === 0) {
      tokenRecebido = authHeader.substring(7).trim()
    }
  }

  var tokensValidos = []
  function coletarSegredo(chave) {
    try {
      var s = $secrets.get(chave)
      if (s && String(s).trim() !== '') tokensValidos.push(String(s).trim())
    } catch (_) {}
    try {
      var o = $os.getenv(chave)
      if (o && String(o).trim() !== '') tokensValidos.push(String(o).trim())
    } catch (_) {}
  }

  coletarSegredo('ESTOQUE_MOV_TOKEN')
  coletarSegredo('VENDAS_CONSOLIDAR_TOKEN')
  coletarSegredo('VENDAS_ITENS_INGEST_TOKEN')

  var autenticado = false
  if (tokenRecebido) {
    for (var t = 0; t < tokensValidos.length; t++) {
      if (tokensValidos[t] === tokenRecebido) {
        autenticado = true
        break
      }
    }
  }

  // Se nenhum token foi configurado no ambiente, ou se não bateu, rejeita
  if (!autenticado) {
    return e.json(401, {
      sucesso: false,
      erro: 'Token inválido ou não autorizado',
    })
  }

  // ---------------------------------------------------------------------------
  // 2. Leitura e validação do corpo da requisição
  // ---------------------------------------------------------------------------
  var body = e.requestInfo().body || {}
  var vendaId = String(body.vendaId || body.venda_id || '').trim()

  // 15/12/2026 — MODO PEDIDO (aprovado pelo Fábio): { pedido: {filial: <id>, dia: 'AAAA-MM-DD',
  // numero: '<numero_pedido dos itens>'} }. A baixa segue os ITENS do pedido (vendas_itens),
  // não a venda (que é pagamento). documento = 'ped_<filial>_<dia>_<numero>' — é a chave
  // de idempotência no lugar do id da venda. Chamado pelo gatilho em modo auto.
  var modoPedido = false
  var pedFilial = ''
  var pedDia = ''
  var pedNumero = ''
  if (!vendaId && body.pedido && typeof body.pedido === 'object') {
    pedFilial = String(body.pedido.filial || '').trim()
    pedDia = String(body.pedido.dia || '')
      .trim()
      .slice(0, 10)
    pedNumero = String(body.pedido.numero || '').trim()
    if (pedFilial && /^\d{4}-\d{2}-\d{2}$/.test(pedDia) && pedNumero) {
      modoPedido = true
      vendaId = 'ped_' + pedFilial + '_' + pedDia + '_' + pedNumero
    }
  }

  if (!vendaId) {
    return e.json(400, {
      sucesso: false,
      erro: 'Venda não encontrada ou não validada',
      detalhe: 'vendaId é obrigatório',
    })
  }

  // ---------------------------------------------------------------------------
  // 3. Carregar e verificar registro da venda
  // ---------------------------------------------------------------------------
  var vendaRecord = null
  if (modoPedido) {
    // Registro sintético: o restante do motor lê filial/data/numero por estas funções.
    var pedCampos = {
      filial: pedFilial,
      numero_pedido: pedNumero,
      id_ped: '',
      data: pedDia + ' 00:00:00.000Z',
    }
    vendaRecord = {
      id: vendaId,
      getBool: function () {
        return true
      },
      getString: function (k) {
        return pedCampos[k] !== undefined ? String(pedCampos[k]) : ''
      },
      get: function (k) {
        return pedCampos[k] !== undefined ? pedCampos[k] : ''
      },
    }
  } else {
    try {
      vendaRecord = $app.findRecordById('vendas', vendaId)
    } catch (errVenda) {
      vendaRecord = null
    }
  }

  if (!vendaRecord) {
    return e.json(400, {
      sucesso: false,
      erro: 'Venda não encontrada ou não validada',
    })
  }

  var ehValidado = vendaRecord.getBool
    ? vendaRecord.getBool('validado')
    : Boolean(vendaRecord.get ? vendaRecord.get('validado') : vendaRecord.validado)

  // Modo AUTO (híbrido — decisão do Fábio 22/10/2026): o gatilho automático
  // pós-consolidação baixa vendas NÃO validadas (fila de revisão na tela faz o
  // freio). Chamada manual (vendaId sem modo) mantém o portão validado=true.
  var modoAuto = String(body.modo || '').toLowerCase() === 'auto'

  // Modo AUTO (híbrido — decisão do Fábio 22/10/2026): o gatilho automático
  // pós-consolidação baixa vendas NÃO validadas (fila de revisão na tela faz o
  // freio). Chamada manual (vendaId sem modo) mantém o portão validado=true.
  if (!ehValidado && !modoAuto) {
    return e.json(400, {
      sucesso: false,
      erro: 'Venda não encontrada ou não validada',
    })
  }

  var filialVenda =
    (vendaRecord.getString
      ? vendaRecord.getString('filial')
      : vendaRecord.get
        ? vendaRecord.get('filial')
        : vendaRecord.filial) || ''

  var dataVenda = vendaRecord.get ? vendaRecord.get('data') : vendaRecord.data
  var numeroPedidoVenda =
    (vendaRecord.getString
      ? vendaRecord.getString('numero_pedido')
      : vendaRecord.get
        ? vendaRecord.get('numero_pedido')
        : vendaRecord.numero_pedido) || ''
  var idPedVenda =
    (vendaRecord.getString
      ? vendaRecord.getString('id_ped')
      : vendaRecord.get
        ? vendaRecord.get('id_ped')
        : vendaRecord.id_ped) || ''

  // Resolução de filial relation (para gravar no campo filial de movimentacoes_estoque).
  // BUG 22/10 (prova em logs): vendas com filial 'Spazio' não casavam com a filial
  // 'Spazio Santo Disco' → filialIdRel vazio → save do mov falhava 'filial: cannot be
  // blank' → TODAS as baixas de vendas Spazio falhavam silenciosamente. Fix: apelidos
  // conhecidos + fallback por prefixo (nome da filial começa com o valor da venda).
  var filialIdRel = ''
  if (filialVenda) {
    var filialVendaStr = String(filialVenda).trim()
    var filialAliases = {
      'Santo Disco': 'Santo Disco',
      SD: 'Santo Disco',
      Spazio: 'Spazio Santo Disco',
      'Spazio Santo Disco': 'Spazio Santo Disco',
      BSide: 'BSide',
      BlackSheep: 'BSide',
    }
    var nomeAlvo = filialAliases[filialVendaStr] || ''
    try {
      var fById = $app.findRecordById('filiais', filialVendaStr)
      if (fById) filialIdRel = fById.id
    } catch (_) {}
    if (!filialIdRel && nomeAlvo) {
      try {
        var fByName = $app.findFirstRecordByData('filiais', 'nome', nomeAlvo)
        if (fByName) filialIdRel = fByName.id
      } catch (_) {}
    }
    if (!filialIdRel) {
      try {
        var fAll = $app.findRecordsByFilter('filiais', '', '', 50, 0)
        for (var fi = 0; fi < fAll.length; fi++) {
          var fnome = String(fAll[fi].get ? fAll[fi].get('nome') : fAll[fi].nome || '')
          if (fnome.indexOf(filialVendaStr) === 0 || filialVendaStr.indexOf(fnome) === 0) {
            filialIdRel = fAll[fi].id
            break
          }
        }
      } catch (_) {}
    }
  }

  // Resposta padrão
  var resposta = {
    sucesso: true,
    itensProcessados: 0,
    itensSemVinculo: 0,
    baixasGeradas: 0,
    duplicatasEvitadas: 0,
    duracaoMs: 0,
  }

  // ---------------------------------------------------------------------------
  // 4. Verificação de deduplicação e movimentos já existentes
  //    origem = 'venda' && documento = vendaId (usando índice idx_mov_estoque_origem_doc)
  // ---------------------------------------------------------------------------
  var movsExistentes = []
  try {
    movsExistentes = $app.findRecordsByFilter(
      'movimentacoes_estoque',
      'origem = "venda" && documento = {:docId}',
      '',
      5000,
      0,
      { docId: vendaId },
    )
  } catch (errMovExist) {
    console.warn(
      '[estoque/consumir-ficha] Aviso ao buscar movimentacoes existentes da venda ' + vendaId + ':',
      errMovExist,
    )
    movsExistentes = []
  }

  // Mapa de duplicatas existentes para evitar recriação
  // chave: item_tipo + '_' + (item_sku || item_produto)
  var chavesMovExistentes = {}
  for (var m = 0; m < movsExistentes.length; m++) {
    var mx = movsExistentes[m]
    var mxTipo =
      (mx.getString ? mx.getString('item_tipo') : mx.get ? mx.get('item_tipo') : mx.item_tipo) || ''
    var mxSku =
      (mx.getString ? mx.getString('item_sku') : mx.get ? mx.get('item_sku') : mx.item_sku) || ''
    var mxProd =
      (mx.getString
        ? mx.getString('item_produto')
        : mx.get
          ? mx.get('item_produto')
          : mx.item_produto) || ''
    var mxTarget = mxTipo === 'sku' ? mxSku : mxProd
    if (mxTarget) {
      chavesMovExistentes[mxTipo + '_' + mxTarget] = true
    }
  }

  // ---------------------------------------------------------------------------
  // 5. Buscar vendas_itens da venda
  //    Busca por numero_pedido, filial e data; ou id_ped se preenchido
  // ---------------------------------------------------------------------------
  var vendasItens = []
  var dataApenasDia = ''
  if (dataVenda) {
    dataApenasDia = String(dataVenda).slice(0, 10)
  }

  try {
    if (numeroPedidoVenda) {
      var filterItens = 'numero_pedido = {:np}'
      var paramsItens = { np: numeroPedidoVenda }
      if (filialVenda) {
        filterItens += ' && filial = {:f}'
        paramsItens.f = filialVenda
      }
      if (dataApenasDia) {
        filterItens += ' && data >= {:dInicio} && data <= {:dFim}'
        paramsItens.dInicio = dataApenasDia + ' 00:00:00.000Z'
        paramsItens.dFim = dataApenasDia + ' 23:59:59.999Z'
      }

      vendasItens = $app.findRecordsByFilter('vendas_itens', filterItens, '', 500, 0, paramsItens)
    }

    if ((!vendasItens || vendasItens.length === 0) && idPedVenda) {
      vendasItens = $app.findRecordsByFilter('vendas_itens', 'id_ped = {:idp}', '', 500, 0, {
        idp: idPedVenda,
      })
    }
  } catch (errItens) {
    console.error(
      '[estoque/consumir-ficha] Erro ao buscar itens de vendas_itens para venda ' + vendaId + ':',
      errItens,
    )
    vendasItens = []
  }

  // Se já havia movimentos gerados e não há novos itens a processar, retorna idempotente
  if (movsExistentes.length > 0 && (!vendasItens || vendasItens.length === 0)) {
    resposta.duplicatasEvitadas = movsExistentes.length
    resposta.duracaoMs = Date.now() - inicioMs
    return e.json(200, resposta)
  }

  // ---------------------------------------------------------------------------
  // 6. Lógica de normalização de nome e resolução de produto (idêntica a vendas_consolidar.js)
  // ---------------------------------------------------------------------------
  function normalizaNome(s) {
    var out = String(s || '').normalize('NFKD')
    out = out.replace(/[\u0300-\u036f]/g, '')
    out = out.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ')
    out = out.replace(/\s+/g, ' ').trim()
    return out
  }

  var produtoCachePorTexto = {}
  var produtosCacheLista = null

  function resolverProduto(textoProduto) {
    var raw = String(textoProduto || '').trim()
    if (!raw) return ''
    if (produtoCachePorTexto[raw] !== undefined) {
      return produtoCachePorTexto[raw]
    }

    if (produtosCacheLista === null) {
      try {
        produtosCacheLista = $app.findRecordsByFilter('produtos', 'ativo = true', 'id', 0, 0)
      } catch (errP) {
        try {
          produtosCacheLista = $app.findRecordsByFilter('produtos', '', 'id', 0, 0)
        } catch (_) {
          produtosCacheLista = []
        }
      }
      if (!produtosCacheLista) produtosCacheLista = []
    }

    var pNorm = normalizaNome(raw)
    var isNum = /^\d+$/.test(raw)
    var numVal = isNum ? Number(raw) : null

    // 1. Casamento por codigo (quando raw for numérico)
    if (isNum && numVal !== null) {
      var matchesCod = produtosCacheLista.filter(function (p) {
        var cod = Number(p.get ? p.get('codigo') : p.codigo)
        return cod === numVal
      })
      if (matchesCod.length === 1) {
        produtoCachePorTexto[raw] = matchesCod[0].id
        return matchesCod[0].id
      }
      if (matchesCod.length > 1) {
        produtoCachePorTexto[raw] = ''
        return ''
      }
    }

    // 2. Casamento por nome normalizado
    if (pNorm) {
      var matchesNome = produtosCacheLista.filter(function (p) {
        var nm = String(p.get ? p.get('nome') : p.nome || '')
        return normalizaNome(nm) === pNorm
      })
      if (matchesNome.length === 1) {
        produtoCachePorTexto[raw] = matchesNome[0].id
        return matchesNome[0].id
      }
      if (matchesNome.length > 1) {
        produtoCachePorTexto[raw] = ''
        return ''
      }
    }

    produtoCachePorTexto[raw] = ''
    return ''
  }

  // ---------------------------------------------------------------------------
  // 6b. Resolução de SKU por nome (bebidas/insumos de revenda — Fábio 22/10).
  //     O motor v1 só resolvia em `produtos`; bebidas vivem em `skus`
  //     (ex: 'Coca-Cola Zero 2L' = sku ert9mfzz7w3dai9, conta_estoque=true).
  //     Retorna { tipo:'sku'|'produto', id } ou null.
  // ---------------------------------------------------------------------------
  var skuCachePorTexto = {}
  var skusCacheLista = null

  function carregarSkusLista() {
    if (skusCacheLista === null) {
      try {
        skusCacheLista = $app.findRecordsByFilter('skus', 'ativo = true', 'id', 0, 0)
      } catch (errS) {
        try {
          skusCacheLista = $app.findRecordsByFilter('skus', '', 'id', 0, 0)
        } catch (_) {
          skusCacheLista = []
        }
      }
      if (!skusCacheLista) skusCacheLista = []
    }
    return skusCacheLista
  }

  // ---------------------------------------------------------------------------
  // 6c. depara_mogo (mapa curado nome Mogo → codigo_plano — Fábio 22/10).
  //     Prioridade 0 da resolução: a chave de execução é o CÓDIGO do Plano
  //     (regra CAD-PLANO-CHAVE), nunca nome normalizado. Sem entrada no mapa
  //     = segue para o fluxo anterior (nunca adivinha). Entradas 'pendente'
  //     não resolvem — ficam para a fila de revisão.
  // ---------------------------------------------------------------------------
  var deparaCachePorNome = {}
  var deparaCacheLista = null

  function resolverViaDepara(textoItem) {
    var raw = String(textoItem || '').trim()
    if (!raw) return null
    if (deparaCachePorNome[raw] !== undefined) {
      return deparaCachePorNome[raw] || null
    }
    if (deparaCacheLista === null) {
      try {
        deparaCacheLista = $app.findRecordsByFilter('depara_mogo', 'ativo = true', 'id', 0, 0)
      } catch (errD) {
        try {
          deparaCacheLista = $app.findRecordsByFilter('depara_mogo', '', 'id', 0, 0)
        } catch (_) {
          deparaCacheLista = []
        }
      }
      if (!deparaCacheLista) deparaCacheLista = []
    }
    var alvo = null
    for (var d = 0; d < deparaCacheLista.length; d++) {
      var recD = deparaCacheLista[d]
      var nm = String(recD.get ? recD.get('nome_mogo') : recD.nome_mogo || '')
      if (nm !== raw) {
        continue
      }
      var codPlano = Number(recD.get ? recD.get('codigo_plano') : recD.codigo_plano)
      var conf = String(recD.get ? recD.get('confiabilidade') : recD.confiabilidade || '')
      if (codPlano && conf !== 'pendente') {
        // Resolve PELO CÓDIGO do Plano, preferindo o item que CONTROLA estoque
        // (conta_estoque=true — bebidas vivem no sku; o gêmeo cardápio pode ter
        // conta_estoque=false). Sem controlador: produto primeiro, sku depois.
        var pr = null
        try {
          pr = $app.findFirstRecordByData('produtos', 'codigo', codPlano)
        } catch (_) {
          pr = null
        }
        var sk = null
        try {
          sk = $app.findFirstRecordByData('skus', 'codigo', codPlano)
        } catch (_) {
          sk = null
        }
        var prOk = pr && (pr.getBool ? pr.getBool('ativo') : true)
        var skOk = sk && (sk.getBool ? sk.getBool('ativo') : true)
        var prStock = prOk && (pr.getBool ? pr.getBool('conta_estoque') : false)
        var skStock = skOk && (sk.getBool ? sk.getBool('conta_estoque') : false)
        if (skStock && !prStock) {
          alvo = { tipo: 'sku', id: sk.id }
        } else if (prOk) {
          alvo = { tipo: 'produto', id: pr.id }
        } else if (skOk) {
          alvo = { tipo: 'sku', id: sk.id }
        }
      }
      break
    }
    deparaCachePorNome[raw] = alvo
    return alvo
  }

  function resolverItem(textoItem) {
    var raw = String(textoItem || '').trim()
    if (!raw) return null
    // 0. depara_mogo — mapa curado (chave de execução = código do Plano).
    var viaDepara = resolverViaDepara(raw)
    if (viaDepara) return viaDepara
    var viaProduto = resolverProduto(raw)
    if (viaProduto) return { tipo: 'produto', id: viaProduto }
    if (skuCachePorTexto[raw] !== undefined) {
      return skuCachePorTexto[raw] ? { tipo: 'sku', id: skuCachePorTexto[raw] } : null
    }
    var sNorm = normalizaNome(raw)
    var skus = carregarSkusLista()
    var matches = skus.filter(function (s) {
      var nm = String(s.get ? s.get('item') : s.item || '')
      return normalizaNome(nm) === sNorm
    })
    var resultado = null
    if (matches.length === 1) {
      resultado = { tipo: 'sku', id: matches[0].id }
    }
    skuCachePorTexto[raw] = resultado ? resultado.id : ''
    return resultado
  }

  function criarBaixaSku(skuId, quantidade, obsStr) {
    var skuRec = carregarSkuPorId(skuId)
    if (!skuRec) {
      resposta.itensSemVinculo++
      return
    }
    var contaEstoqueSku = skuRec.getBool
      ? skuRec.getBool('conta_estoque')
      : Boolean(skuRec.get ? skuRec.get('conta_estoque') : skuRec.conta_estoque)
    if (!contaEstoqueSku) {
      resposta.itensSemVinculo++
      return
    }
    var nomeSku =
      (skuRec.getString
        ? skuRec.getString('item')
        : skuRec.get
          ? skuRec.get('item')
          : skuRec.item) || skuId

    var fc = Number(skuRec.get ? skuRec.get('fator_correcao') : skuRec.fator_correcao) || 0
    var qtdFinal = Number(quantidade) || 0
    // Regra: itens de revenda/venda unitária SEM fator de correção (FC <= 0) baixam quantidade inteira/exata.
    // Tolerância para ruído de float / agregação de frações (ex: 1.01 ou 0.99 viram 1).
    if (fc <= 0 || fc >= 100) {
      if (Math.abs(qtdFinal - Math.round(qtdFinal)) < 0.05) {
        qtdFinal = Math.round(qtdFinal)
      }
    } else {
      qtdFinal = qtdFinal / (1 - fc / 100)
    }

    criarBaixa(
      'sku',
      skuId,
      qtdFinal,
      '',
      'Revenda SKU: ' +
        nomeSku +
        (obsStr ? ' | ' + obsStr : '') +
        (fc > 0 && fc < 100 ? ' (FC: ' + fc + '%)' : ''),
    )
  }

  // Caches de registros auxiliares por ID para não recarregar repetidamente
  var cacheProdutosPorId = {}
  function carregarProdutoPorId(pId) {
    if (!pId) return null
    if (cacheProdutosPorId[pId] !== undefined) return cacheProdutosPorId[pId]
    try {
      var rec = $app.findRecordById('produtos', String(pId))
      cacheProdutosPorId[pId] = rec
      return rec
    } catch (_) {
      cacheProdutosPorId[pId] = null
      return null
    }
  }

  var cacheSkusPorId = {}
  function carregarSkuPorId(sId) {
    if (!sId) return null
    if (cacheSkusPorId[sId] !== undefined) return cacheSkusPorId[sId]
    try {
      var sRec = $app.findRecordById('skus', String(sId))
      cacheSkusPorId[sId] = sRec
      return sRec
    } catch (_) {
      cacheSkusPorId[sId] = null
      return null
    }
  }

  var cacheInsumosPorProdutoId = {}
  function carregarInsumosDoProduto(pId) {
    if (!pId) return []
    if (cacheInsumosPorProdutoId[pId] !== undefined) return cacheInsumosPorProdutoId[pId]
    try {
      var ins = $app.findRecordsByFilter(
        'produto_insumos',
        'produto_id = {:pid}',
        'ordem',
        500,
        0,
        { pid: pId },
      )
      if (!ins || ins.length === 0) {
        // Fallback: ficha técnica pendente — baixa o PRODUTO em si (fila de
        // revisão mostra o que falta ficha; quando a ficha nascer, a baixa
        // passa a expandir os insumos automaticamente).
        cacheInsumosPorProdutoId[pId] = []
        resposta.fichasPendentes = (resposta.fichasPendentes || 0) + 1
        return null
      }
      cacheInsumosPorProdutoId[pId] = ins
      return ins
    } catch (errIns) {
      console.warn(
        '[estoque/consumir-ficha] Aviso ao buscar produto_insumos do produto ' + pId + ':',
        errIns,
      )
      cacheInsumosPorProdutoId[pId] = []
      return null
    }
  }
  var movCol = null
  try {
    movCol = $app.findCollectionByNameOrId('movimentacoes_estoque')
  } catch (errCol) {
    console.error('[estoque/consumir-ficha] Coleção movimentacoes_estoque não disponível:', errCol)
    return e.json(500, {
      sucesso: false,
      erro: 'Coleção movimentacoes_estoque não encontrada no banco',
    })
  }

  // ---------------------------------------------------------------------------
  // 7. Função auxiliar para criar movimentação de baixa
  // ---------------------------------------------------------------------------
  function criarBaixa(itemTipo, targetId, quantidade, unidadeStr, obsStr) {
    var chaveDupe = itemTipo + '_' + targetId
    if (chavesMovExistentes[chaveDupe]) {
      resposta.duplicatasEvitadas++
      return false
    }

    var qtdNum = Number(quantidade)
    if (isNaN(qtdNum) || qtdNum <= 0) {
      return false
    }

    try {
      var novoMov = new Record(movCol)
      novoMov.set('tipo', 'baixa')
      novoMov.set('item_tipo', itemTipo)
      if (itemTipo === 'sku') {
        novoMov.set('item_sku', targetId)
      } else {
        novoMov.set('item_produto', targetId)
      }
      novoMov.set('quantidade', Math.round(qtdNum * 10000) / 10000)
      if (unidadeStr) novoMov.set('unidade', unidadeStr)
      if (filialIdRel) novoMov.set('filial', filialIdRel)
      if (dataVenda) novoMov.set('data', dataVenda)
      novoMov.set('origem', 'venda')
      novoMov.set('documento', vendaId)

      var observacaoFinal = 'Consumo de venda id=' + vendaId
      if (numeroPedidoVenda) observacaoFinal += ' (Pedido ' + numeroPedidoVenda + ')'
      if (obsStr) observacaoFinal += ' | ' + obsStr
      novoMov.set('observacao', observacaoFinal)

      $app.save(novoMov)
      chavesMovExistentes[chaveDupe] = true
      resposta.baixasGeradas++
      return true
    } catch (errSaveMov) {
      console.error(
        '[estoque/consumir-ficha] Erro ao criar movimentacao_estoque ' +
          itemTipo +
          ' ' +
          targetId +
          ':',
        errSaveMov,
      )
      return false
    }
  }

  // ---------------------------------------------------------------------------
  // 8. Expansão recursiva de ficha técnica (profundidade máxima 2, com cycle guard)
  // ---------------------------------------------------------------------------
  function expandirFicha(
    produtoId,
    qtdVendida,
    profundidade,
    produtosVisitados,
    produtoOrigemNome,
  ) {
    if (profundidade > 5) {
      return
    }

    if (produtosVisitados[produtoId]) {
      return
    }
    produtosVisitados[produtoId] = true

    var componentes = carregarInsumosDoProduto(produtoId)
    if (componentes === null) {
      // Ficha técnica pendente: baixa o PRODUTO em si (fila de revisão
      // evidencia o que falta ficha; ficha nascida passa a expandir sozinha).
      criarBaixa(
        'produto',
        produtoId,
        qtdVendida,
        '',
        'Ficha técnica pendente — baixa direta do produto',
      )
      return
    }
    if (!componentes || componentes.length === 0) {
      return
    }

    for (var c = 0; c < componentes.length; c++) {
      var comp = componentes[c]
      var compTipo =
        (comp.getString
          ? comp.getString('item_tipo')
          : comp.get
            ? comp.get('item_tipo')
            : comp.item_tipo) || ''
      var compQtdLiquida = Number(comp.get ? comp.get('quantidade') : comp.quantidade) || 0
      var compUnidade =
        (comp.getString
          ? comp.getString('unidade')
          : comp.get
            ? comp.get('unidade')
            : comp.unidade) || ''

      // Quantidade consumida = quantidade na ficha * quantidade vendida
      var consumoLiquido = compQtdLiquida * qtdVendida
      if (consumoLiquido <= 0) continue

      if (compTipo === 'sku') {
        var skuId =
          (comp.getString
            ? comp.getString('sku_id')
            : comp.get
              ? comp.get('sku_id')
              : comp.sku_id) || ''
        if (!skuId) {
          resposta.itensSemVinculo++
          continue
        }

        var skuRec = carregarSkuPorId(skuId)
        if (!skuRec) {
          resposta.itensSemVinculo++
          continue
        }

        var skuContaEstoque = skuRec.getBool
          ? skuRec.getBool('conta_estoque')
          : Boolean(skuRec.get ? skuRec.get('conta_estoque') : skuRec.conta_estoque)

        if (!skuContaEstoque) {
          resposta.itensSemVinculo++
          continue
        }

        // Conversão de líquido para bruto:
        // gross = liquid / (1 - skus.fator_correcao / 100)
        // missing ou zero fator_correcao => gross = liquid
        var fc = Number(skuRec.get ? skuRec.get('fator_correcao') : skuRec.fator_correcao) || 0
        var consumoBruto = consumoLiquido
        if (fc > 0 && fc < 100) {
          consumoBruto = consumoLiquido / (1 - fc / 100)
        } else {
          // FC=0 -> quantidade pura sem expansão de quebra. Se próximo de inteiro (ruído float), arredonda.
          if (Math.abs(consumoBruto - Math.round(consumoBruto)) < 0.015) {
            consumoBruto = Math.round(consumoBruto)
          }
        }

        var unidSku =
          (skuRec.getString
            ? skuRec.getString('unidade_contagem')
            : skuRec.get
              ? skuRec.get('unidade_contagem')
              : skuRec.unidade_contagem) || compUnidade

        var skuNome =
          (skuRec.getString
            ? skuRec.getString('item')
            : skuRec.get
              ? skuRec.get('item')
              : skuRec.item) || skuId

        var obs = 'Insumo ficha de ' + (produtoOrigemNome || produtoId)
        if (fc > 0) obs += ' (FC: ' + fc + '%)'

        criarBaixa('sku', skuId, consumoBruto, unidSku, obs)
      } else if (compTipo === 'produto') {
        var subProdId =
          (comp.getString
            ? comp.getString('produto_componente_id')
            : comp.get
              ? comp.get('produto_componente_id')
              : comp.produto_componente_id) || ''
        if (!subProdId) {
          resposta.itensSemVinculo++
          continue
        }

        // Recurse se profundidade permitir
        if (profundidade < 5) {
          expandirFicha(
            subProdId,
            consumoLiquido,
            profundidade + 1,
            produtosVisitados,
            produtoOrigemNome,
          )
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 9. Processar cada item de vendas_itens da venda
  // ---------------------------------------------------------------------------
  for (var i = 0; i < vendasItens.length; i++) {
    var itemRec = vendasItens[i]
    resposta.itensProcessados++

    var produtoIdRel =
      (itemRec.getString
        ? itemRec.getString('produto_id')
        : itemRec.get
          ? itemRec.get('produto_id')
          : itemRec.produto_id) || ''

    var textoProdutoItem =
      (itemRec.getString
        ? itemRec.getString('produto')
        : itemRec.get
          ? itemRec.get('produto')
          : itemRec.produto) || ''

    var qtdItem = Number(itemRec.get ? itemRec.get('quantidade') : itemRec.quantidade) || 0
    if (qtdItem <= 0) qtdItem = 1

    // PIZZAS MULTI-SABOR (Fábio 22/10): item 'Individual/Grande' com sabores
    // '1/2 - X | 1/2 - Y' NÃO é um produto — é a fração de cada sabor. Resolve
    // CADA sabor como produto (fração × quantidade) e processa em paralelo.
    // Sem sabores: fluxo normal (produto da linha).
    var textoSaboresItem = ''
    try {
      textoSaboresItem = itemRec.getString
        ? itemRec.getString('sabores')
        : itemRec.get
          ? itemRec.get('sabores')
          : itemRec.sabores || ''
    } catch (_) {
      textoSaboresItem = ''
    }

    if (String(textoSaboresItem || '').trim() !== '') {
      var pedacos = String(textoSaboresItem).split('|')
      var partes = []
      var somaFrac = 0
      var todosResolvidos = true
      for (var ps = 0; ps < pedacos.length; ps++) {
        var pedaco = String(pedacos[ps] || '').trim()
        if (!pedaco) continue
        var mFrac = pedaco.match(/^(\d+)\s*\/\s*(\d+)\s*-\s*(.+)$/)
        if (!mFrac) {
          todosResolvidos = false
          break
        }
        var num = Number(mFrac[1])
        var den = Number(mFrac[2])
        var saborNome = String(mFrac[3] || '').trim()
        var fracao = den > 0 ? num / den : 1
        var saborId = resolverProduto(saborNome)
        if (!saborId) {
          todosResolvidos = false
          break
        }
        somaFrac += fracao
        partes.push({ id: saborId, fracao: fracao, nome: saborNome })
      }

      if (todosResolvidos && partes.length > 0 && somaFrac > 0) {
        for (var pp = 0; pp < partes.length; pp++) {
          var parte = partes[pp]
          var fracaoNorm = parte.fracao / somaFrac
          var qtdSabor = fracaoNorm * qtdItem
          var prodRecSabor = carregarProdutoPorId(parte.id)
          if (!prodRecSabor) {
            resposta.itensSemVinculo++
            continue
          }
          var tipoSabor =
            (prodRecSabor.getString
              ? prodRecSabor.getString('tipo')
              : prodRecSabor.get
                ? prodRecSabor.get('tipo')
                : prodRecSabor.tipo) || ''
          var contaEstoqueSabor = prodRecSabor.getBool
            ? prodRecSabor.getBool('conta_estoque')
            : Boolean(
                prodRecSabor.get ? prodRecSabor.get('conta_estoque') : prodRecSabor.conta_estoque,
              )
          var nomeSabor =
            (prodRecSabor.getString
              ? prodRecSabor.getString('nome')
              : prodRecSabor.get
                ? prodRecSabor.get('nome')
                : prodRecSabor.nome) || parte.nome
          if (tipoSabor === 'Revenda') {
            if (contaEstoqueSabor) {
              criarBaixa(
                'produto',
                parte.id,
                qtdSabor,
                '',
                'Pizza ' +
                  parte.nome +
                  ' (fração ' +
                  fracaoNorm.toFixed(2) +
                  ' de venda multi-sabor)',
              )
            } else {
              resposta.itensSemVinculo++
            }
          } else {
            var cycleGuardSabor = {}
            expandirFicha(parte.id, qtdSabor, 1, cycleGuardSabor, nomeSabor)
          }
        }
        continue
      }
      // sabores presentes mas NÃO resolvidos: cai no fluxo normal abaixo
      // (contabiliza sem vínculo — visível na fila de revisão)
    }

    var produtoResolvidoId = produtoIdRel
    var skuResolvidoId = ''
    if (!produtoResolvidoId && textoProdutoItem) {
      var itemResolvido = resolverItem(textoProdutoItem)
      if (itemResolvido && itemResolvido.tipo === 'sku') {
        skuResolvidoId = itemResolvido.id
      } else if (itemResolvido) {
        produtoResolvidoId = itemResolvido.id
        // Se resolveu por texto e vendas_itens não tinha produto_id gravado, tenta atualizar
        try {
          itemRec.set('produto_id', produtoResolvidoId)
          $app.save(itemRec)
        } catch (_) {}
      }
    }

    // SKU de revenda (bebidas/insumos): baixa direta do sku
    if (!produtoResolvidoId && skuResolvidoId) {
      criarBaixaSku(skuResolvidoId, qtdItem, '')
      continue
    }

    if (!produtoResolvidoId) {
      resposta.itensSemVinculo++
      continue
    }

    var prodRec = carregarProdutoPorId(produtoResolvidoId)
    if (!prodRec) {
      resposta.itensSemVinculo++
      continue
    }

    var prodTipo =
      (prodRec.getString
        ? prodRec.getString('tipo')
        : prodRec.get
          ? prodRec.get('tipo')
          : prodRec.tipo) || ''
    var prodNome =
      (prodRec.getString
        ? prodRec.getString('nome')
        : prodRec.get
          ? prodRec.get('nome')
          : prodRec.nome) || ''
    var prodContaEstoque = prodRec.getBool
      ? prodRec.getBool('conta_estoque')
      : Boolean(prodRec.get ? prodRec.get('conta_estoque') : prodRec.conta_estoque)

    // Regra:
    // tipo Revenda AND conta_estoque true: 1 movimentacao_estoque baixa do produto
    if (prodTipo === 'Revenda') {
      if (prodContaEstoque) {
        criarBaixa('produto', produtoResolvidoId, qtdItem, '', 'Produto revenda: ' + prodNome)
      } else {
        resposta.itensSemVinculo++
      }
    } else if (prodTipo === 'Producao' || prodTipo === 'Composto') {
      // Expansão recursiva até profundidade 2
      var cycleGuard = {}
      expandirFicha(produtoResolvidoId, qtdItem, 1, cycleGuard, prodNome)
    } else {
      // Tipo desconhecido ou sem conta_estoque
      if (prodContaEstoque) {
        criarBaixa('produto', produtoResolvidoId, qtdItem, '', prodNome)
      } else {
        resposta.itensSemVinculo++
      }
    }
  }

  resposta.duracaoMs = Date.now() - inicioMs
  return e.json(200, resposta)
})
