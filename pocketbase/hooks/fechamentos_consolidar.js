// Server-side route: POST /backend/v1/fechamentos/consolidar
// Consolidação do fechamento de estoque valorizado por filial e referência (YYYY-MM).
//
// Regras JSVM PocketBase:
// - Nada de escopo top-level referenciado dentro de callbacks de hook.
// - Todas as funções auxiliares e caches inline dentro do callback do routerAdd.
// - Operações com banco em try/catch, logando com prefixo [fechamentos/consolidar].
// - Mensagens em Português do Brasil.
// - Nenhuma exclusão de registro, nenhuma reexecução permitida após Consolidado.

routerAdd('POST', '/backend/v1/fechamentos/consolidar', (e) => {
  var logPrefix = '[fechamentos/consolidar]'

  // ---------------------------------------------------------------------------
  // 1. Extração do corpo da requisição e validação de autenticação / entrada
  // ---------------------------------------------------------------------------
  try {
    var info = e.requestInfo()
    var body = (info && info.body) || {}

    // 1.1 filial (obrigatória)
    var filialParam = String(body.filial || body.filial_id || '').trim()
    if (!filialParam) {
      return e.json(400, {
        sucesso: false,
        erro: 'Filial é obrigatória.',
      })
    }

    // 1.2 referencia (obrigatória, formato YYYY-MM)
    var referenciaParam = String(body.referencia || '').trim()
    if (!referenciaParam) {
      return e.json(400, {
        sucesso: false,
        erro: 'Referência é obrigatória (formato YYYY-MM).',
      })
    }

    var regexRef = /^\d{4}-(0[1-9]|1[0-2])$/
    if (!regexRef.test(referenciaParam)) {
      return e.json(400, {
        sucesso: false,
        erro: 'Referência inválida: deve estar no formato YYYY-MM (ex: 2026-10).',
      })
    }

    // 1.3 data_fechamento (opcional, padrão: data atual ISO YYYY-MM-DD)
    var dataFechamentoParam = String(body.data_fechamento || '').trim()
    if (!dataFechamentoParam) {
      var dNow = new Date()
      var anoStr = dNow.getFullYear()
      var mesStr = ('0' + (dNow.getMonth() + 1)).slice(-2)
      var diaStr = ('0' + dNow.getDate()).slice(-2)
      dataFechamentoParam = anoStr + '-' + mesStr + '-' + diaStr
    } else {
      // Se veio no formato ISO completo com T, pegar apenas a parte da data
      if (dataFechamentoParam.indexOf('T') !== -1) {
        dataFechamentoParam = dataFechamentoParam.split('T')[0]
      }
      var regexData = /^\d{4}-\d{2}-\d{2}$/
      if (!regexData.test(dataFechamentoParam)) {
        return e.json(400, {
          sucesso: false,
          erro: 'Data de fechamento inválida (use o formato YYYY-MM-DD).',
        })
      }
    }

    // 1.4 apenas_positivos (opcional)
    var apenasPositivos =
      body.apenas_positivos === true ||
      body.apenas_positivos === 'true' ||
      body.apenas_positivos === 1 ||
      body.apenas_positivos === '1' ||
      body.so_positivos === true ||
      body.incluir_apenas_positivos === true

    var observacaoReq = String(body.observacao || '').trim()

    // -------------------------------------------------------------------------
    // 2. Resolução da filial
    // -------------------------------------------------------------------------
    var filialRec = null
    try {
      filialRec = $app.findRecordById('filiais', filialParam)
    } catch (_) {
      filialRec = null
    }

    if (!filialRec) {
      try {
        var filiaisPorNome = $app.findRecordsByFilter(
          'filiais',
          'nome = {:nome} || nome_fantasia = {:nome}',
          '',
          1,
          0,
          { nome: filialParam },
        )
        if (filiaisPorNome && filiaisPorNome.length > 0) {
          filialRec = filiaisPorNome[0]
        }
      } catch (errBuscaNome) {
        console.warn(logPrefix + ' Aviso ao buscar filial por nome:', errBuscaNome)
      }
    }

    if (!filialRec && filialParam.toLowerCase() === 'spazio') {
      try {
        var filialSpazio = $app.findRecordsByFilter(
          'filiais',
          'nome = "Spazio Santo Disco" || nome_fantasia = "Spazio Santo Disco"',
          '',
          1,
          0,
        )
        if (filialSpazio && filialSpazio.length > 0) {
          filialRec = filialSpazio[0]
        }
      } catch (_) {}
    }

    if (!filialRec) {
      return e.json(400, {
        sucesso: false,
        erro: 'Filial não encontrada.',
      })
    }

    var filialId = filialRec.id
    var filialNome = String(filialRec.getString('nome') || '').trim()

    // -------------------------------------------------------------------------
    // 3. Verificação de fechamento existente da filial + referência
    // -------------------------------------------------------------------------
    var fechamentosExistentes = []
    try {
      fechamentosExistentes = $app.findRecordsByFilter(
        'fechamentos_estoque',
        'filial = {:filialId} && referencia = {:ref}',
        '-created',
        10,
        0,
        { filialId: filialId, ref: referenciaParam },
      )
    } catch (errBuscaFech) {
      console.error(logPrefix + ' Erro ao consultar fechamentos existentes:', errBuscaFech)
      return e.json(500, {
        sucesso: false,
        erro: 'Erro interno ao consultar fechamentos anteriores.',
      })
    }

    if (fechamentosExistentes && fechamentosExistentes.length > 0) {
      for (var fe = 0; fe < fechamentosExistentes.length; fe++) {
        var statusExistente = String(fechamentosExistentes[fe].getString('status') || '').trim()
        if (statusExistente === 'Consolidado') {
          return e.json(400, {
            sucesso: false,
            erro:
              'A referência ' +
              referenciaParam +
              ' para a filial ' +
              (filialNome || filialId) +
              ' já está consolidada. Para gerar novamente, é necessário cancelar o fechamento anterior primeiro.',
          })
        }
      }
    }

    // -------------------------------------------------------------------------
    // 4. Coleta de Itens Elegíveis (SKUs e Produtos)
    // -------------------------------------------------------------------------
    function pertenceAFilial(rawDestino, alvoId, alvoNome) {
      if (!rawDestino) return false
      var destArr = []
      if (Array.isArray(rawDestino)) {
        destArr = rawDestino
      } else {
        var str = String(rawDestino).trim()
        if (str.charAt(0) === '[') {
          try {
            var parsed = JSON.parse(str)
            if (Array.isArray(parsed)) destArr = parsed
            else destArr = [str]
          } catch (_) {
            destArr = [str]
          }
        } else if (str) {
          destArr = [str]
        }
      }

      var alvoIdUpper = String(alvoId || '').toUpperCase()
      var alvoNomeUpper = String(alvoNome || '').toUpperCase()

      for (var d = 0; d < destArr.length; d++) {
        var itemDest = String(destArr[d] || '')
          .trim()
          .toUpperCase()
        if (!itemDest) continue
        if (itemDest === 'TODAS' || itemDest === 'AMBAS') return true
        if (alvoIdUpper && itemDest === alvoIdUpper) return true
        if (alvoNomeUpper && itemDest === alvoNomeUpper) return true
        if (
          alvoNomeUpper &&
          (itemDest.indexOf(alvoNomeUpper) === 0 || alvoNomeUpper.indexOf(itemDest) === 0)
        ) {
          return true
        }
      }
      return false
    }

    // 4.1 SKUs com conta_estoque = true
    var skusCandidatos = []
    try {
      skusCandidatos = $app.findRecordsByFilter('skus', 'conta_estoque = true', 'item', 0, 0)
    } catch (errSkus) {
      console.error(logPrefix + ' Erro ao carregar SKUs candidatos:', errSkus)
      skusCandidatos = []
    }

    var skusFiltrados = []
    for (var sk = 0; sk < skusCandidatos.length; sk++) {
      var skuRec = skusCandidatos[sk]
      var skuDestino = skuRec.get('destino')
      var skuFilialId = String(skuRec.getString('filial_id') || '').trim()

      var skuPertence = false
      if (pertenceAFilial(skuDestino, filialId, filialNome)) {
        skuPertence = true
      } else if (skuFilialId && skuFilialId === filialId) {
        skuPertence = true
      }

      if (skuPertence) {
        skusFiltrados.push(skuRec)
      }
    }

    // 4.2 Produtos Producao ou Composto com conta_estoque = true
    var produtosCandidatos = []
    try {
      produtosCandidatos = $app.findRecordsByFilter(
        'produtos',
        '(tipo = "Producao" || tipo = "Composto") && conta_estoque = true',
        'nome',
        0,
        0,
      )
    } catch (errProds) {
      console.error(logPrefix + ' Erro ao carregar Produtos candidatos:', errProds)
      produtosCandidatos = []
    }

    var produtosFiltrados = []
    for (var pr = 0; pr < produtosCandidatos.length; pr++) {
      var prodRec = produtosCandidatos[pr]
      var prodFiliais = prodRec.get('filiais')
      var prodFilialId = String(prodRec.getString('filial_id') || '').trim()

      var prodPertence = false
      if (pertenceAFilial(prodFiliais, filialId, filialNome)) {
        prodPertence = true
      } else if (prodFilialId && prodFilialId === filialId) {
        prodPertence = true
      }

      if (prodPertence) {
        produtosFiltrados.push(prodRec)
      }
    }

    // -------------------------------------------------------------------------
    // 5. Caches para cálculo de custo e componentes
    // -------------------------------------------------------------------------
    var allSkusCacheById = {}
    try {
      var allSkus = $app.findRecordsByFilter('skus', '', '', 0, 0)
      for (var asi = 0; asi < allSkus.length; asi++) {
        allSkusCacheById[allSkus[asi].id] = allSkus[asi]
      }
    } catch (errAllSkus) {
      console.warn(logPrefix + ' Aviso ao carregar cache geral de SKUs:', errAllSkus)
    }

    var allProdsCacheById = {}
    try {
      var allProds = $app.findRecordsByFilter('produtos', '', '', 0, 0)
      for (var api = 0; api < allProds.length; api++) {
        allProdsCacheById[allProds[api].id] = allProds[api]
      }
    } catch (errAllProds) {
      console.warn(logPrefix + ' Aviso ao carregar cache geral de Produtos:', errAllProds)
    }

    var insumosPorProdutoId = {}
    try {
      var allInsumos = $app.findRecordsByFilter('produto_insumos', '', 'ordem', 0, 0)
      for (var insI = 0; insI < allInsumos.length; insI++) {
        var insRec = allInsumos[insI]
        var pId = String(insRec.getString('produto_id') || '').trim()
        if (pId) {
          if (!insumosPorProdutoId[pId]) insumosPorProdutoId[pId] = []
          insumosPorProdutoId[pId].push(insRec)
        }
      }
    } catch (errInsumos) {
      console.warn(logPrefix + ' Aviso ao carregar cache de produto_insumos:', errInsumos)
    }

    // -------------------------------------------------------------------------
    // 6. Resolução de cada item: quantidade, custo, status e componentes
    // -------------------------------------------------------------------------
    var snapshotLinhas = []

    // FASE 3 da frente Lista de Compras (14/12/2026): a QUANTIDADE de cada item é o saldo
    // DA FILIAL do fechamento, derivado do filme até o fim de data_fechamento, com a régua
    // do corte (inventário é âncora; dia <= âncora é absorvido). Antes era estoque_atual,
    // o espelho GLOBAL que soma as filiais — o fechamento de uma filial valorava o
    // estoque das outras. Item com inventário no próprio dia do fechamento sai com
    // origem_quantidade = contagem_fisica.
    var saldoFilialItem = {}
    try {
      var fimFech = dataFechamentoParam + ' 23:59:59.999Z'
      var offFech = 0
      for (var gFech = 0; gFech < 500; gFech++) {
        var loteFech = $app.findRecordsByFilter(
          'movimentacoes_estoque',
          'filial = {:f} && data <= {:d}',
          'data,created,id',
          2000,
          offFech,
          { f: filialId, d: fimFech },
        )
        if (!loteFech || loteFech.length === 0) break
        for (var mf = 0; mf < loteFech.length; mf++) {
          var mvF = loteFech[mf]
          var tiF = mvF.getString('item_tipo')
          var idF = tiF === 'produto' ? mvF.getString('item_produto') : mvF.getString('item_sku')
          if (!idF) continue
          var chF = tiF + '|' + idF
          if (!saldoFilialItem[chF]) saldoFilialItem[chF] = { s: 0, a: '' }
          var xF = saldoFilialItem[chF]
          var tF = mvF.getString('tipo')
          var oF = mvF.getString('origem')
          var qF = Number(mvF.get('quantidade')) || 0
          var dF = String(mvF.getString('data') || '').slice(0, 10)
          var srF = mvF.get('saldo_resultante')
          var temSrF = srF !== null && srF !== undefined && srF !== ''
          if (tF === 'ajuste' && oF === 'inventario') {
            xF.s = temSrF ? Number(srF) || 0 : 0
            xF.a = dF
            continue
          }
          if (xF.a && dF && dF <= xF.a) continue
          if (tF === 'entrada' || tF === 'estorno' || tF === 'correcao') xF.s += qF
          else if (tF === 'baixa') xF.s -= qF
          else if (tF === 'ajuste') xF.s = temSrF ? Number(srF) || 0 : xF.s - qF
        }
        if (loteFech.length < 2000) break
        offFech += 2000
      }
    } catch (errFilme) {
      console.error(logPrefix + ' erro ao derivar saldo da filial:', errFilme)
      return e.json(500, {
        sucesso: false,
        erro: 'Não foi possível calcular o saldo da filial para o fechamento.',
      })
    }

    // 6.1 Processar SKUs
    for (var si = 0; si < skusFiltrados.length; si++) {
      var sRec = skusFiltrados[si]
      var sEst = saldoFilialItem['sku|' + sRec.id]
      var sQtd = sEst ? Math.round(sEst.s * 1000) / 1000 : 0
      if (apenasPositivos && sQtd <= 0) {
        continue
      }

      var sCodigo = String(sRec.get ? sRec.get('codigo') : sRec.codigo || '')
      var sNome = String(sRec.getString('item') || '')
      var sUnidade = String(
        sRec.getString('unidade_contagem') || sRec.getString('unidade_consumo') || '',
      )

      var sCusto = Number(sRec.get ? sRec.get('custo') : sRec.custo) || 0
      var sStatusCusto = 'Sem custo'
      if (sCusto > 0) {
        sStatusCusto = 'Calculado'
      }

      var sValorLinha = Math.round(sQtd * sCusto * 100) / 100

      snapshotLinhas.push({
        item_tipo: 'sku',
        sku_id: sRec.id,
        produto_id: '',
        codigo: sCodigo,
        nome: sNome,
        unidade: sUnidade,
        quantidade: sQtd,
        custo_unitario: sCusto,
        valor_total: sValorLinha,
        origem_quantidade:
          sEst && sEst.a === dataFechamentoParam ? 'contagem_fisica' : 'saldo_atual',
        status_custo: sStatusCusto,
        componentes_sem_custo: 0,
        observacao: '',
      })
    }

    // 6.2 Processar Produtos (Produção / Composto)
    for (var pi = 0; pi < produtosFiltrados.length; pi++) {
      var pRec = produtosFiltrados[pi]
      var pEst = saldoFilialItem['produto|' + pRec.id]
      var pQtd = pEst ? Math.round(pEst.s * 1000) / 1000 : 0
      if (apenasPositivos && pQtd <= 0) {
        continue
      }

      var pCodigo = String(pRec.get ? pRec.get('codigo') : pRec.codigo || '')
      var pNome = String(pRec.getString('nome') || '')
      var pUnidade = ''
      try {
        var uCompRel = String(pRec.getString('unidade_compra') || '').trim()
        if (uCompRel) {
          var uRec = $app.findRecordById('unidades_medida', uCompRel)
          if (uRec) pUnidade = uRec.getString('sigla') || uRec.getString('nome') || ''
        }
      } catch (_) {}

      var pCusto = Number(pRec.get ? pRec.get('custo_medio') : pRec.custo_medio) || 0

      // Análise dos componentes na ficha técnica (produto_insumos)
      var fichaComponentes = insumosPorProdutoId[pRec.id] || []
      var componentesSemCusto = 0
      var temComponentes = fichaComponentes.length > 0

      for (var fc = 0; fc < fichaComponentes.length; fc++) {
        var compRec = fichaComponentes[fc]
        var compTipo = String(compRec.getString('item_tipo') || '').trim()
        var compSemCusto = false

        if (compTipo === 'sku') {
          var compSkuId = String(compRec.getString('sku_id') || '').trim()
          var compSkuRec = compSkuId ? allSkusCacheById[compSkuId] : null
          var compSkuCusto = compSkuRec
            ? Number(compSkuRec.get ? compSkuRec.get('custo') : compSkuRec.custo) || 0
            : 0
          if (compSkuCusto <= 0) {
            compSemCusto = true
          }
        } else if (compTipo === 'produto') {
          var compProdId = String(compRec.getString('produto_componente_id') || '').trim()
          var compProdRec = compProdId ? allProdsCacheById[compProdId] : null
          var compProdCusto = compProdRec
            ? Number(compProdRec.get ? compProdRec.get('custo_medio') : compProdRec.custo_medio) ||
              0
            : 0
          if (compProdCusto <= 0) {
            compSemCusto = true
          }
        }

        if (compSemCusto) {
          componentesSemCusto++
        }
      }

      var pStatusCusto = 'Sem custo'
      if (pCusto <= 0) {
        pStatusCusto = 'Sem custo'
      } else if (temComponentes && componentesSemCusto > 0) {
        pStatusCusto = 'Parcial'
      } else {
        pStatusCusto = 'Calculado'
      }

      var pValorLinha = Math.round(pQtd * pCusto * 100) / 100

      snapshotLinhas.push({
        item_tipo: 'produto',
        sku_id: '',
        produto_id: pRec.id,
        codigo: pCodigo,
        nome: pNome,
        unidade: pUnidade,
        quantidade: pQtd,
        custo_unitario: pCusto,
        valor_total: pValorLinha,
        origem_quantidade:
          pEst && pEst.a === dataFechamentoParam ? 'contagem_fisica' : 'saldo_atual',
        status_custo: pStatusCusto,
        componentes_sem_custo: componentesSemCusto,
        observacao: '',
      })
    }

    // -------------------------------------------------------------------------
    // 7. Validação de filial sem itens (PASSO 5)
    // -------------------------------------------------------------------------
    if (snapshotLinhas.length === 0) {
      return e.json(400, {
        sucesso: false,
        erro:
          'Nenhum item com controle de estoque habilitado foi encontrado para a filial ' +
          (filialNome || filialId) +
          '. O fechamento não foi criado.',
      })
    }

    // -------------------------------------------------------------------------
    // 8. Agregações e Cálculos
    // -------------------------------------------------------------------------
    var itensTotal = snapshotLinhas.length
    var itensCalculados = 0
    var itensParciais = 0
    var itensSemCusto = 0
    var valorTotal = 0

    for (var li = 0; li < snapshotLinhas.length; li++) {
      var linha = snapshotLinhas[li]
      valorTotal += Number(linha.valor_total) || 0
      if (linha.status_custo === 'Calculado') {
        itensCalculados++
      } else if (linha.status_custo === 'Parcial') {
        itensParciais++
      } else {
        itensSemCusto++
      }
    }

    valorTotal = Math.round(valorTotal * 100) / 100
    var coberturaPercentual =
      itensTotal > 0 ? Math.round((itensCalculados / itensTotal) * 1000) / 10 : 0

    // -------------------------------------------------------------------------
    // 9. Gravação do Snapshot em Transação Atômica
    // -------------------------------------------------------------------------
    var fechamentosCol = $app.findCollectionByNameOrId('fechamentos_estoque')
    var itensCol = $app.findCollectionByNameOrId('fechamento_itens')

    var fechamentoIdCriado = ''

    try {
      $app.runInTransaction((txApp) => {
        // 9.1 Criar registro pai (fechamentos_estoque)
        var novoFechamento = new Record(fechamentosCol)
        novoFechamento.set('referencia', referenciaParam)
        novoFechamento.set('data_fechamento', dataFechamentoParam)
        novoFechamento.set('status', 'Consolidado')
        novoFechamento.set('filial', filialId)
        novoFechamento.set('valor_total', valorTotal)
        novoFechamento.set('itens_total', itensTotal)
        novoFechamento.set('itens_calculados', itensCalculados)
        novoFechamento.set('itens_parciais', itensParciais)
        novoFechamento.set('itens_sem_custo', itensSemCusto)
        novoFechamento.set('cobertura_percentual', coberturaPercentual)
        if (observacaoReq) {
          novoFechamento.set('observacao', observacaoReq)
        }

        txApp.save(novoFechamento)
        fechamentoIdCriado = novoFechamento.id

        // 9.2 Criar cada linha de fechamento_itens
        for (var idx = 0; idx < snapshotLinhas.length; idx++) {
          var itemData = snapshotLinhas[idx]
          var novoItem = new Record(itensCol)
          novoItem.set('fechamento', fechamentoIdCriado)
          novoItem.set('item_tipo', itemData.item_tipo)
          if (itemData.sku_id) {
            novoItem.set('sku', itemData.sku_id)
          }
          if (itemData.produto_id) {
            novoItem.set('produto', itemData.produto_id)
          }
          novoItem.set('codigo', itemData.codigo)
          novoItem.set('nome', itemData.nome)
          novoItem.set('unidade', itemData.unidade)
          novoItem.set('quantidade', itemData.quantidade)
          novoItem.set('custo_unitario', itemData.custo_unitario)
          novoItem.set('valor_total', itemData.valor_total)
          novoItem.set('origem_quantidade', itemData.origem_quantidade)
          novoItem.set('status_custo', itemData.status_custo)
          novoItem.set('componentes_sem_custo', itemData.componentes_sem_custo)
          if (itemData.observacao) {
            novoItem.set('observacao', itemData.observacao)
          }

          txApp.save(novoItem)
        }
      })
    } catch (errTx) {
      console.error(logPrefix + ' Erro na transação de gravação do snapshot:', errTx)
      return e.json(500, {
        sucesso: false,
        erro: 'Erro interno ao salvar os dados do fechamento.',
      })
    }

    console.log(
      logPrefix +
        ' Fechamento consolidado com sucesso id=' +
        fechamentoIdCriado +
        ' ref=' +
        referenciaParam +
        ' filial=' +
        filialId +
        ' valor_total=' +
        valorTotal +
        ' itens=' +
        itensTotal +
        ' cobertura=' +
        coberturaPercentual +
        '%',
    )

    // -------------------------------------------------------------------------
    // 10. Resposta de Sucesso
    // -------------------------------------------------------------------------
    return e.json(200, {
      sucesso: true,
      id: fechamentoIdCriado,
      valor_total: valorTotal,
      itens_total: itensTotal,
      itens_calculados: itensCalculados,
      itens_parciais: itensParciais,
      itens_sem_custo: itensSemCusto,
      cobertura_percentual: coberturaPercentual,
      referencia: referenciaParam,
      filial: filialId,
      status: 'Consolidado',
    })
  } catch (errGeral) {
    console.error(logPrefix + ' Falha inesperada durante a execução:', errGeral)
    return e.json(500, {
      sucesso: false,
      erro: 'Erro inesperado ao consolidar o fechamento de estoque.',
    })
  }
})
