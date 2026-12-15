// Server-side route: POST /backend/v1/consumos-equipe/ingest
// Baixa manual — refeição da equipe (spec Fábio 02/11/2026).
//
// Body: { data: "YYYY-MM-DD", qtd_pessoas?: number, observacao?: string,
//         itens: [{ item_tipo: "sku"|"produto", item_id: string, quantidade: number,
//                  sabores?: [{ produto_id, fracao }] }] }
//
// Regras:
// - Auth: usuário logado (e.auth). Permissão módulo consumo_diario: edicao ou admin
//   (Admin role passa direto). consulta/sem_acesso → 403.
// - Filial: a filial do USUÁRIO (user.filial). Admin pode informar body.filial_id.
// - Idempotência: 1 registro consumos_equipe por (data, filial) — reenvio substitui
//   (deleta movs antigas origem=consumo documento=consumoId e recria).
// - Baixa por item (mesma mecânica da venda):
//   * sku → baixa direta com fator de correção (bruto = líquido / (1 - fc/100))
//   * produto → expande ficha técnica (produto_insumos, profundidade 2, cycle guard);
//     ficha pendente → baixa direta do produto (fila de revisão evidencia)
//   * multi-sabor: itens[].sabores resolve cada sabor como produto com fração normalizada
// - Valor gerencial: produto = custo da ficha (Σ componente × custo); sku = custo médio
//   (sku.custo). Linha sem custo → status_custo 'Sem custo' (relaxado pré-operacional).
// - NÃO cria venda; movs com origem 'consumo' e documento = consumoId.
//
// Regras JSVM: nada de escopo top-level referenciado em callbacks; helpers inline; try/catch.

routerAdd('POST', '/backend/v1/consumos-equipe/ingest', (e) => {
  var inicioMs = Date.now()
  var logPrefix = '[consumos_equipe]'

  try {
    var info = e.requestInfo()
    var body = (info && info.body) || {}
    var auth = info && info.auth ? info.auth : e.auth

    if (!auth) {
      return e.json(401, { sucesso: false, erro: 'Não autorizado. Faça login para continuar.' })
    }

    // ------------------------------------------------------------------
    // 1. PERMISSÃO: módulo consumo_diario — edicao ou admin
    // ------------------------------------------------------------------
    var userRole = String((auth.getString ? auth.getString('role') : auth.role) || '').trim()
    var isAdminRole = userRole === 'Admin'
    var nivel = ''
    try {
      var permRecord = $app.findFirstRecordByData(
        'permissoes',
        'user',
        auth.id,
        'modulo',
        'consumo_diario',
      )
      if (permRecord) nivel = String(permRecord.getString('nivel') || '').trim()
    } catch (_) {
      nivel = ''
    }
    if (!nivel) {
      if (userRole === 'Gestor') nivel = 'edicao'
      else if (userRole === 'Estoque') nivel = 'consulta'
      else nivel = 'sem_acesso'
    }
    if (!isAdminRole && nivel !== 'edicao' && nivel !== 'admin') {
      return e.json(403, {
        sucesso: false,
        erro: 'Você não tem permissão para registrar consumo da equipe (módulo Consumo Diário).',
      })
    }

    // ------------------------------------------------------------------
    // 2. FILIAL: a do usuário; Admin pode informar filial_id
    // ------------------------------------------------------------------
    var filialUsuario = String(
      (auth.getString ? auth.getString('filial') : auth.filial) || '',
    ).trim()
    var filialId = ''
    if (isAdminRole) {
      var filialBody = String(body.filial_id || '').trim()
      if (filialBody) {
        try {
          var fBody = $app.findRecordById('filiais', filialBody)
          if (fBody) filialId = fBody.id
        } catch (_) {}
      }
    }
    if (!filialId && filialUsuario) {
      try {
        var fUser = $app.findRecordById('filiais', filialUsuario)
        if (fUser) filialId = fUser.id
      } catch (_) {
        try {
          var fByName = $app.findFirstRecordByData('filiais', 'nome', filialUsuario)
          if (fByName) filialId = fByName.id
        } catch (_) {}
      }
    }
    if (!filialId) {
      return e.json(400, {
        sucesso: false,
        erro: 'Filial do usuário não resolvida. Configure a filial do usuário ou informe filial_id (Admin).',
      })
    }

    // ------------------------------------------------------------------
    // 3. ENTRADA: data, qtd_pessoas, observacao, itens
    // ------------------------------------------------------------------
    var dataStr = String(body.data || '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dataStr)) {
      return e.json(400, { sucesso: false, erro: 'Data inválida (use YYYY-MM-DD).' })
    }
    var qtdPessoas = Number(body.qtd_pessoas) || 0
    var observacao = String(body.observacao || '')
      .trim()
      .substring(0, 500)
    var itens = Array.isArray(body.itens) ? body.itens : []
    if (itens.length === 0) {
      return e.json(400, { sucesso: false, erro: 'Nenhum item no consumo.' })
    }

    // ------------------------------------------------------------------
    // 4. CACHES: skus, produtos, fichas
    // ------------------------------------------------------------------
    var skusPorId = {}
    try {
      var allSkus = $app.findRecordsByFilter('skus', '', '', 0, 0)
      for (var i = 0; i < allSkus.length; i++) skusPorId[allSkus[i].id] = allSkus[i]
    } catch (_) {}

    var produtosPorId = {}
    try {
      var allProds = $app.findRecordsByFilter('produtos', '', '', 0, 0)
      for (var p = 0; p < allProds.length; p++) produtosPorId[allProds[p].id] = allProds[p]
    } catch (_) {}

    var fichasPorProduto = {}
    function fichaDe(produtoId) {
      if (fichasPorProduto[produtoId] !== undefined) return fichasPorProduto[produtoId]
      var ins = []
      try {
        ins = $app.findRecordsByFilter('produto_insumos', 'produto_id = {:pid}', 'ordem', 200, 0, {
          pid: produtoId,
        })
      } catch (_) {
        ins = []
      }
      fichasPorProduto[produtoId] = ins || []
      return fichasPorProduto[produtoId]
    }

    // ------------------------------------------------------------------
    // 5. EXPANSÃO: gera lista de baixas [{item_tipo, item_id, qtd_bruta, unidade, custo_unit, obs}]
    // ------------------------------------------------------------------
    var baixas = []
    var chaveDedupe = {}

    function skuCustoDe(skuRec) {
      return Number(skuRec.get ? skuRec.get('custo') : skuRec.custo) || 0
    }

    function custoFichaDe(produtoId, profundidade, visitados) {
      // Σ componente × custo (profundidade 2, cycle guard)
      if (profundidade > 2 || visitados[produtoId]) return { custo: 0, completo: false }
      visitados[produtoId] = true
      var ficha = fichaDe(produtoId)
      if (!ficha || ficha.length === 0) return { custo: 0, completo: false }
      var total = 0
      var completo = true
      for (var c = 0; c < ficha.length; c++) {
        var comp = ficha[c]
        var compTipo = String(comp.getString('item_tipo') || '').trim()
        var compQtd = Number(comp.get ? comp.get('quantidade') : comp.quantidade) || 0
        if (compTipo === 'sku') {
          var skuId = String(comp.getString('sku_id') || '').trim()
          var skuRec = skuId ? skusPorId[skuId] : null
          var custo = skuRec ? skuCustoDe(skuRec) : 0
          if (custo <= 0) completo = false
          total += compQtd * custo
        } else if (compTipo === 'produto') {
          var subId = String(comp.getString('produto_componente_id') || '').trim()
          var subRec = subId ? produtosPorId[subId] : null
          var subCusto = 0
          if (subRec) {
            var direto = Number(subRec.get ? subRec.get('custo_medio') : subRec.custo_medio) || 0
            if (direto > 0) {
              subCusto = direto
            } else {
              var r2 = custoFichaDe(subId, profundidade + 1, visitados)
              subCusto = r2.custo
              if (!r2.completo) completo = false
            }
          } else {
            completo = false
          }
          total += compQtd * subCusto
        }
      }
      return { custo: Math.round(total * 10000) / 10000, completo: completo }
    }

    function addBaixa(itemTipo, itemId, qtdBruta, unidadeStr, custoUnit, obsStr, statusCusto) {
      if (!itemId || !(qtdBruta > 0)) return
      var chave = itemTipo + '_' + itemId
      if (chaveDedupe[chave]) {
        // acumula no existente
        for (var b = 0; b < baixas.length; b++) {
          if (baixas[b].item_tipo === itemTipo && baixas[b].item_id === itemId) {
            baixas[b].quantidade = Math.round((baixas[b].quantidade + qtdBruta) * 10000) / 10000
            return
          }
        }
      }
      chaveDedupe[chave] = true
      baixas.push({
        item_tipo: itemTipo,
        item_id: itemId,
        quantidade: Math.round(qtdBruta * 10000) / 10000,
        unidade: unidadeStr || '',
        custo_unitario: custoUnit || 0,
        status_custo: statusCusto || (custoUnit > 0 ? 'Calculado' : 'Sem custo'),
        observacao: obsStr || '',
      })
    }

    function baixarSku(skuId, qtdLiquida, obsStr) {
      var skuRec = skusPorId[skuId]
      if (!skuRec) return
      var contaEstoque = skuRec.getBool
        ? skuRec.getBool('conta_estoque')
        : Boolean(skuRec.get ? skuRec.get('conta_estoque') : skuRec.conta_estoque)
      if (!contaEstoque) return
      var fc = Number(skuRec.get ? skuRec.get('fator_correcao') : skuRec.fator_correcao) || 0
      var qtdBruta = qtdLiquida
      if (fc > 0 && fc < 100) qtdBruta = qtdLiquida / (1 - fc / 100)
      var unid =
        String(skuRec.getString('unidade_contagem') || '') ||
        String(skuRec.getString('unidade_consumo') || '')
      var custo = skuCustoDe(skuRec)
      var obs = obsStr || ''
      if (fc > 0) obs = (obs ? obs + ' | ' : '') + 'FC ' + fc + '%'
      addBaixa('sku', skuId, qtdBruta, unid, custo, obs, custo > 0 ? 'Calculado' : 'Sem custo')
    }

    function baixarProduto(produtoId, qtdVendida, obsStr, profundidade, visitados) {
      if (profundidade > 2) return
      if (visitados[produtoId]) return
      visitados[produtoId] = true
      var prodRec = produtosPorId[produtoId]
      if (!prodRec) return
      var tipo = String(prodRec.getString('tipo') || '').trim()
      var ficha = fichaDe(produtoId)

      if (tipo === 'Revenda' || !ficha || ficha.length === 0) {
        // Revenda ou ficha pendente → baixa direta do produto
        var conta = prodRec.getBool
          ? prodRec.getBool('conta_estoque')
          : Boolean(prodRec.get ? prodRec.get('conta_estoque') : prodRec.conta_estoque)
        if (!conta) return
        var custoDireto =
          Number(prodRec.get ? prodRec.get('custo_medio') : prodRec.custo_medio) || 0
        var obsFinal = obsStr || ''
        if (tipo !== 'Revenda' && (!ficha || ficha.length === 0)) {
          obsFinal = (obsFinal ? obsFinal + ' | ' : '') + 'Ficha técnica pendente — baixa direta'
        }
        addBaixa(
          'produto',
          produtoId,
          qtdVendida,
          '',
          custoDireto,
          obsFinal,
          custoDireto > 0 ? 'Calculado' : 'Sem custo',
        )
        return
      }

      // Producao/Composto com ficha → expande
      for (var c = 0; c < ficha.length; c++) {
        var comp = ficha[c]
        var compTipo = String(comp.getString('item_tipo') || '').trim()
        var compQtd = Number(comp.get ? comp.get('quantidade') : comp.quantidade) || 0
        var consumoLiquido = compQtd * qtdVendida
        if (consumoLiquido <= 0) continue
        if (compTipo === 'sku') {
          var skuId = String(comp.getString('sku_id') || '').trim()
          if (skuId)
            baixarSku(
              skuId,
              consumoLiquido,
              'Insumo ficha de ' + String(prodRec.getString('nome') || ''),
            )
        } else if (compTipo === 'produto') {
          var subId = String(comp.getString('produto_componente_id') || '').trim()
          if (subId) {
            baixarProduto(
              subId,
              consumoLiquido,
              'Componente de ' + String(prodRec.getString('nome') || ''),
              profundidade + 1,
              visitados,
            )
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 6. PROCESSAR ITENS DO FORM
    // ------------------------------------------------------------------
    for (var it = 0; it < itens.length; it++) {
      var item = itens[it]
      var itemTipo = String(item.item_tipo || '').trim()
      var itemId = String(item.item_id || '').trim()
      var qtd = Number(item.quantidade) || 0
      if (!itemId || qtd <= 0) continue

      if (itemTipo === 'sku') {
        baixarSku(itemId, qtd, '')
      } else if (itemTipo === 'produto') {
        // multi-sabor: sabores = [{produto_id, fracao}]
        var sabores = Array.isArray(item.sabores) ? item.sabores : []
        if (sabores.length > 0) {
          var somaFrac = 0
          for (var sb = 0; sb < sabores.length; sb++) {
            somaFrac += Number(sabores[sb].fracao) || 0
          }
          if (somaFrac > 0) {
            for (var sb2 = 0; sb2 < sabores.length; sb2++) {
              var sab = sabores[sb2]
              var fracNorm = (Number(sab.fracao) || 0) / somaFrac
              var qtdSabor = fracNorm * qtd
              var prodRec = produtosPorId[String(sab.produto_id || '')]
              var nomeSabor = prodRec ? String(prodRec.getString('nome') || '') : ''
              baixarProduto(
                String(sab.produto_id || ''),
                qtdSabor,
                'Fração ' + fracNorm.toFixed(2) + ' de consumo multi-sabor',
                1,
                {},
              )
            }
          }
        } else {
          baixarProduto(itemId, qtd, '', 1, {})
        }
      }
    }

    if (baixas.length === 0) {
      return e.json(400, {
        sucesso: false,
        erro: 'Nenhum item com controle de estoque foi resolvido no consumo.',
      })
    }

    // ------------------------------------------------------------------
    // 7. VALOR GERENCIAL + COBERTURA
    // ------------------------------------------------------------------
    var valorTotal = 0
    var valorComCusto = 0
    var linhasComCusto = 0
    for (var b2 = 0; b2 < baixas.length; b2++) {
      var linha = baixas[b2]
      var valorLinha = Math.round(linha.quantidade * linha.custo_unitario * 100) / 100
      linha.valor = valorLinha
      valorTotal += valorLinha
      if (linha.status_custo === 'Calculado') {
        valorComCusto += valorLinha
        linhasComCusto++
      }
    }
    valorTotal = Math.round(valorTotal * 100) / 100
    valorComCusto = Math.round(valorComCusto * 100) / 100
    var cobertura = baixas.length > 0 ? Math.round((linhasComCusto / baixas.length) * 1000) / 10 : 0

    // ------------------------------------------------------------------
    // 8. IDEMPOTÊNCIA: 1 registro por (data, filial) — reenvio substitui
    // ------------------------------------------------------------------
    var consumoExistente = null
    try {
      consumoExistente = $app.findFirstRecordByFilter(
        'consumos_equipe',
        'data = {:data} && filial = {:filial}',
        { data: dataStr + ' 00:00:00.000Z', filial: filialId },
      )
    } catch (_) {
      consumoExistente = null
    }

    var movCol = $app.findCollectionByNameOrId('movimentacoes_estoque')
    var consumoId = ''

    if (consumoExistente) {
      // 14/12/2026: estorna as baixas antigas (movimento não se apaga) e recria
      consumoId = consumoExistente.id
      try {
        var movsAntigos = $app.findRecordsByFilter(
          'movimentacoes_estoque',
          'origem = "consumo" && documento = {:doc}',
          '',
          500,
          0,
          { doc: consumoId },
        )
        for (var md = 0; md < movsAntigos.length; md++) {
          try {
            var movIngE = movsAntigos[md]
            // Movimento não se apaga (regra Hades 14/12/2026): estorno com sinal, mesma data.
            var eIgT = movIngE.getString('tipo')
            if (eIgT !== 'ajuste' && eIgT !== 'estorno') {
              var eIgDoc = 'estorno_' + movIngE.id
              var eIgJa = $app.findRecordsByFilter(
                'movimentacoes_estoque',
                'documento = {:d} && tipo = "estorno"',
                '',
                1,
                0,
                { d: eIgDoc },
              )
              if (!eIgJa || eIgJa.length === 0) {
                var eIgQ = Number(movIngE.get('quantidade')) || 0
                var eIgRec = new Record($app.findCollectionByNameOrId('movimentacoes_estoque'))
                eIgRec.set('item_tipo', movIngE.getString('item_tipo'))
                if (movIngE.getString('item_tipo') === 'produto') {
                  eIgRec.set('item_produto', movIngE.getString('item_produto'))
                } else {
                  eIgRec.set('item_sku', movIngE.getString('item_sku'))
                }
                eIgRec.set('tipo', 'estorno')
                eIgRec.set('origem', movIngE.getString('origem') || 'nfe')
                eIgRec.set('quantidade', eIgT === 'baixa' ? eIgQ : -eIgQ)
                eIgRec.set('filial', movIngE.getString('filial'))
                eIgRec.set('data', movIngE.get('data'))
                eIgRec.set('unidade', movIngE.getString('unidade'))
                eIgRec.set('documento', eIgDoc)
                eIgRec.set(
                  'observacao',
                  'Estorno do movimento ' +
                    movIngE.id +
                    ' (' +
                    eIgT +
                    ' ' +
                    eIgQ +
                    '): ' +
                    'consumo ' +
                    consumoId +
                    ' relançado.',
                )
                $app.save(eIgRec)
              }
            }
          } catch (_) {}
        }
      } catch (_) {}
      consumoExistente.set('itens', JSON.stringify(baixas))
      consumoExistente.set('qtd_pessoas', qtdPessoas)
      consumoExistente.set('valor_total', valorTotal)
      consumoExistente.set('valor_com_custo', valorComCusto)
      consumoExistente.set('cobertura_custo', cobertura)
      consumoExistente.set('status', 'Baixado')
      consumoExistente.set('observacao', observacao)
      consumoExistente.set('usuario', auth.id)
      $app.save(consumoExistente)
    } else {
      var colConsumos = $app.findCollectionByNameOrId('consumos_equipe')
      var novo = new Record(colConsumos)
      novo.set('data', dataStr + ' 00:00:00.000Z')
      novo.set('filial', filialId)
      novo.set('usuario', auth.id)
      novo.set('qtd_pessoas', qtdPessoas)
      novo.set('itens', JSON.stringify(baixas))
      novo.set('valor_total', valorTotal)
      novo.set('valor_com_custo', valorComCusto)
      novo.set('cobertura_custo', cobertura)
      novo.set('status', 'Baixado')
      novo.set('observacao', observacao)
      $app.save(novo)
      consumoId = novo.id
    }

    // ------------------------------------------------------------------
    // 9. CRIAR MOVS DE BAIXA (origem consumo, documento = consumoId)
    // ------------------------------------------------------------------
    var movsCriados = 0
    for (var b3 = 0; b3 < baixas.length; b3++) {
      var bx = baixas[b3]
      var movRec = new Record(movCol)
      movRec.set('item_tipo', bx.item_tipo)
      if (bx.item_tipo === 'sku') movRec.set('item_sku', bx.item_id)
      else movRec.set('item_produto', bx.item_id)
      movRec.set('tipo', 'baixa')
      movRec.set('quantidade', bx.quantidade)
      if (bx.unidade) movRec.set('unidade', bx.unidade)
      movRec.set('filial', filialId)
      movRec.set('data', dataStr + ' 00:00:00.000Z')
      movRec.set('origem', 'consumo')
      movRec.set('documento', consumoId)
      movRec.set('usuario', auth.id)
      var obsMov = 'Consumo equipe id=' + consumoId
      if (qtdPessoas > 0) obsMov += ' (' + qtdPessoas + ' pessoas)'
      if (bx.observacao) obsMov += ' | ' + bx.observacao
      movRec.set('observacao', obsMov)
      try {
        $app.save(movRec)
        movsCriados++
      } catch (errMov) {
        console.error(
          logPrefix + ' erro ao salvar mov ' + bx.item_tipo + ' ' + bx.item_id + ':',
          errMov,
        )
      }
    }

    return e.json(200, {
      sucesso: true,
      consumo_id: consumoId,
      filial: filialId,
      data: dataStr,
      qtd_pessoas: qtdPessoas,
      baixas: baixas.length,
      movs_criados: movsCriados,
      valor_total: valorTotal,
      valor_com_custo: valorComCusto,
      cobertura_custo: cobertura,
      duracaoMs: Date.now() - inicioMs,
    })
  } catch (errGeral) {
    console.error('[consumos_equipe] erro inesperado:', errGeral)
    return e.json(500, {
      sucesso: false,
      erro: 'Erro inesperado ao registrar o consumo da equipe.',
    })
  }
})
