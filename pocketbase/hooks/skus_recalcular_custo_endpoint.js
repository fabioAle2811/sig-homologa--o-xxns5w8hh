// Server-side route: POST /backend/v1/skus/recalcular-custo-movel
// Recalcula o custo médio móvel ponderado para SKUs e Produtos considerando compras validadas (validado = true).
// Aplica auto-link retroativo via contas espelho N4 e gera movimentações de estoque retroativas para compras validadas.
// Aceita body opcional com lista de ids de skus ({ ids?: string[] })
// Retorna objeto-resumo com totalProcessados, totalErros, produtosProcessados, produtosErros, movimentosGerados, vinculacoesAuto, fallbackQtd e duplicatasEvitadas.

routerAdd(
  'POST',
  '/backend/v1/skus/recalcular-custo-movel',
  (e) => {
    try {
      var body = {}
      var query = {}
      try {
        var info = e.requestInfo()
        body = info && info.body ? info.body : {}
        query = info && info.query ? info.query : {}
      } catch (_) {
        body = {}
        query = {}
      }

      var dryRunParam =
        (body && body.dryRun !== undefined ? body.dryRun : undefined) !== undefined
          ? body.dryRun
          : query && query.dryRun !== undefined
            ? query.dryRun
            : false
      var dryRun =
        dryRunParam === true || dryRunParam === 'true' || dryRunParam === 1 || dryRunParam === '1'

      // Parâmetros opcionais limit e offset
      var rawLimit =
        body && body.limit !== undefined
          ? body.limit
          : query && query.limit !== undefined
            ? query.limit
            : undefined
      var rawOffset =
        body && body.offset !== undefined
          ? body.offset
          : query && query.offset !== undefined
            ? query.offset
            : undefined

      var parsedLimit = rawLimit !== undefined ? parseInt(String(rawLimit), 10) : NaN
      var limit = !isNaN(parsedLimit) && parsedLimit > 0 ? parsedLimit : 50

      var parsedOffset = rawOffset !== undefined ? parseInt(String(rawOffset), 10) : NaN
      var offset = !isNaN(parsedOffset) && parsedOffset >= 0 ? parsedOffset : 0

      // Helper para montar o mapa de elegibilidade do plano de contas
      // Elegível se:
      //  1. origem_tipo === 'insumo' || origem_tipo === 'produto'
      //  2. ou na cadeia de conta_pai até a raiz contém um nó com codigo 3010000 ou 3000050 ou nome começando com "MPP"
      var getContasElegiveisMap = function () {
        var map = {}
        try {
          var allContas = $app.findRecordsByFilter('plano_contas_itens', '', 'codigo', 0, 0)
          if (!allContas || allContas.length === 0) return map

          var contaById = {}
          for (var cIdx = 0; cIdx < allContas.length; cIdx++) {
            var cRec = allContas[cIdx]
            contaById[String(cRec.id)] = cRec
          }

          var memo = {}
          var checkElegivel = function (cId) {
            if (!cId) return false
            var idKey = String(cId)
            if (memo[idKey] !== undefined) return memo[idKey]

            var cNode = contaById[idKey]
            if (!cNode) {
              memo[idKey] = false
              return false
            }

            var oTipo = String(
              (cNode.getString
                ? cNode.getString('origem_tipo')
                : cNode.get
                  ? cNode.get('origem_tipo')
                  : cNode.origem_tipo) || '',
            )
              .trim()
              .toLowerCase()

            if (oTipo === 'insumo' || oTipo === 'produto') {
              memo[idKey] = true
              return true
            }

            var curr = cNode
            var steps = 0
            var visited = {}
            while (curr && steps < 25) {
              var currId = String(curr.id)
              if (visited[currId]) break
              visited[currId] = true
              steps++

              var cCode = Number(curr.get ? curr.get('codigo') : curr.codigo) || 0
              var cName = String(
                (curr.getString
                  ? curr.getString('nome')
                  : curr.get
                    ? curr.get('nome')
                    : curr.nome) || '',
              )
                .trim()
                .toUpperCase()

              if (cCode === 3010000 || cCode === 3000050 || cName.indexOf('MPP') === 0) {
                memo[idKey] = true
                return true
              }

              var paiId = String(
                (curr.getString
                  ? curr.getString('conta_pai')
                  : curr.get
                    ? curr.get('conta_pai')
                    : curr.conta_pai) || '',
              ).trim()

              if (!paiId) break
              curr = contaById[paiId]
            }

            memo[idKey] = false
            return false
          }

          for (var cK in contaById) {
            if (checkElegivel(cK)) {
              map[cK] = true
            }
          }
        } catch (errMap) {
          console.error(
            '[skus_recalcular_custo_endpoint] Erro ao construir contas elegiveis:',
            errMap,
          )
        }
        return map
      }

      // =========================================================================
      // MODO DRY-RUN: zero escritas, apenas contagens do universo elegível
      // =========================================================================
      if (dryRun) {
        var contasElegiveisMapDry = getContasElegiveisMap()

        // Buscar todos os candidatos sem vínculo de sku ou produto, ativo=true, qtd>0
        var lancamentosCandidatos = []
        try {
          lancamentosCandidatos = $app.findRecordsByFilter(
            'lancamentos',
            "sku = '' && produto = '' && ativo = true && qtd > 0 && conta != ''",
            'created',
            0,
            0,
          )
        } catch (errDryFilter) {
          console.error(
            '[skus_recalcular_custo_endpoint] Erro ao buscar candidatos dry-run:',
            errDryFilter,
          )
        }

        // Pré-carregar filiais válidas (IDs) para validação estrita sem comparar por rótulo
        var filiaisValidasMap = {}
        try {
          var allFiliaisRecs = $app.findRecordsByFilter('filiais', '', 'created', 0, 0)
          if (allFiliaisRecs && allFiliaisRecs.length > 0) {
            for (var fIdx = 0; fIdx < allFiliaisRecs.length; fIdx++) {
              filiaisValidasMap[String(allFiliaisRecs[fIdx].id)] = true
            }
          }
        } catch (errFiliais) {
          console.warn(
            '[skus_recalcular_custo_endpoint] Erro ao carregar filiais para validacao:',
            errFiliais,
          )
        }

        // 1. Contagem separada de jaVinculados: registros elegíveis pela conta mas que JÁ possuem sku ou produto
        var jaVinculados = 0
        try {
          var lancamentosComVinculo = $app.findRecordsByFilter(
            'lancamentos',
            "(sku != '' || produto != '') && ativo = true && qtd > 0 && conta != ''",
            'created',
            0,
            0,
          )
          if (lancamentosComVinculo && lancamentosComVinculo.length > 0) {
            for (var jvIdx = 0; jvIdx < lancamentosComVinculo.length; jvIdx++) {
              var lJv = lancamentosComVinculo[jvIdx]
              var cIdJv = String(
                (lJv.getString ? lJv.getString('conta') : lJv.get ? lJv.get('conta') : lJv.conta) ||
                  '',
              )
              if (cIdJv && contasElegiveisMapDry[cIdJv]) {
                jaVinculados++
              }
            }
          }
        } catch (errJv) {
          console.warn('[skus_recalcular_custo_endpoint] Erro ao contar jaVinculados:', errJv)
        }

        var totalElegiveis = 0
        var comEspelho = 0
        var viaFallback = 0
        var liquidados = 0
        var conciliados = 0
        var filialInvalida = 0
        var movimentosQueSeriamGerados = 0

        for (var dIdx = 0; dIdx < lancamentosCandidatos.length; dIdx++) {
          var lDry = lancamentosCandidatos[dIdx]
          var cIdDry = String(
            (lDry.getString
              ? lDry.getString('conta')
              : lDry.get
                ? lDry.get('conta')
                : lDry.conta) || '',
          )

          if (!cIdDry || !contasElegiveisMapDry[cIdDry]) {
            continue
          }

          totalElegiveis++

          var isLiq = lDry.getBool
            ? lDry.getBool('liquidado')
            : Boolean(lDry.get ? lDry.get('liquidado') : lDry.liquidado)
          if (isLiq) liquidados++

          var isConc = lDry.getBool
            ? lDry.getBool('conciliado')
            : Boolean(lDry.get ? lDry.get('conciliado') : lDry.conciliado)
          if (isConc) conciliados++

          // Checagem de filial válida (ID de relation)
          var fValDry = String(
            (lDry.getString
              ? lDry.getString('filial')
              : lDry.get
                ? lDry.get('filial')
                : lDry.filial) || '',
          ).trim()
          if (!fValDry || !filiaisValidasMap[fValDry]) {
            filialInvalida++
            console.warn(
              '[skus_recalcular_custo_endpoint] Filial invalida no lancamento id=' +
                lDry.id +
                ', valor="' +
                fValDry +
                '"',
            )
          }

          var isVal = lDry.getBool
            ? lDry.getBool('validado')
            : Boolean(lDry.get ? lDry.get('validado') : lDry.validado)

          // Tentar resolução por espelho N4 ou fallback filho
          var cRecDry = null
          try {
            cRecDry = $app.findRecordById('plano_contas_itens', cIdDry)
          } catch (_) {}

          var resolvidoTipo = '' // 'espelho' ou 'fallback'
          var resolvidoId = ''

          if (cRecDry) {
            var oTipoDry = String(
              (cRecDry.getString
                ? cRecDry.getString('origem_tipo')
                : cRecDry.get
                  ? cRecDry.get('origem_tipo')
                  : cRecDry.origem_tipo) || '',
            )
              .trim()
              .toLowerCase()
            var oIdDry = String(
              (cRecDry.getString
                ? cRecDry.getString('origem_id')
                : cRecDry.get
                  ? cRecDry.get('origem_id')
                  : cRecDry.origem_id) || '',
            ).trim()

            if ((oTipoDry === 'insumo' || oTipoDry === 'produto') && oIdDry) {
              resolvidoTipo = 'espelho'
              resolvidoId = oIdDry
            } else if (!oTipoDry || !oIdDry) {
              // Fallback filho via plano_conta_pai
              var cNomeCleanDry = String(
                (cRecDry.getString
                  ? cRecDry.getString('nome')
                  : cRecDry.get
                    ? cRecDry.get('nome')
                    : cRecDry.nome) || '',
              )
                .replace(/\s*\((Insumo|Produto)\)$/i, '')
                .trim()
                .toLowerCase()

              try {
                var skusDry = $app.findRecordsByFilter(
                  'skus',
                  'plano_conta_pai = {:cPai} && ativo = true',
                  'created',
                  0,
                  0,
                  { cPai: String(cRecDry.id) },
                )
                if (skusDry && skusDry.length > 0) {
                  var mSkuDry = null
                  for (var si = 0; si < skusDry.length; si++) {
                    var sNom = String(
                      skusDry[si].getString
                        ? skusDry[si].getString('nome')
                        : skusDry[si].get('nome') || '',
                    )
                      .trim()
                      .toLowerCase()
                    if (sNom === cNomeCleanDry) {
                      mSkuDry = skusDry[si]
                      break
                    }
                  }
                  var chSku = mSkuDry || skusDry[0]
                  if (chSku) {
                    resolvidoTipo = 'fallback'
                    resolvidoId = String(chSku.id)
                  }
                }
              } catch (_) {}

              if (!resolvidoTipo) {
                try {
                  var prodsDry = $app.findRecordsByFilter(
                    'produtos',
                    'plano_conta_pai = {:cPai} && ativo = true',
                    'created',
                    0,
                    0,
                    { cPai: String(cRecDry.id) },
                  )
                  if (prodsDry && prodsDry.length > 0) {
                    var mProdDry = null
                    for (var pi = 0; pi < prodsDry.length; pi++) {
                      var pNom = String(
                        prodsDry[pi].getString
                          ? prodsDry[pi].getString('nome')
                          : prodsDry[pi].get('nome') || '',
                      )
                        .trim()
                        .toLowerCase()
                      if (pNom === cNomeCleanDry) {
                        mProdDry = prodsDry[pi]
                        break
                      }
                    }
                    var chProd = mProdDry || prodsDry[0]
                    if (chProd) {
                      resolvidoTipo = 'fallback'
                      resolvidoId = String(chProd.id)
                    }
                  }
                } catch (_) {}
              }
            }
          }

          if (resolvidoTipo === 'espelho') {
            comEspelho++
          } else if (resolvidoTipo === 'fallback') {
            viaFallback++
          }

          // Se resolvido e validado = true, checar se geraria estoque (não geraria se já existir mov com origem nfe)
          if (resolvidoId && isVal) {
            var jaTemMov = false
            try {
              var existMovs = $app.findRecordsByFilter(
                'movimentacoes_estoque',
                'origem = "nfe" && documento = {:docId}',
                '',
                1,
                0,
                { docId: String(lDry.id) },
              )
              if (existMovs && existMovs.length > 0) {
                jaTemMov = true
              }
            } catch (_) {}

            if (!jaTemMov) {
              movimentosQueSeriamGerados++
            }
          }
        }

        return e.json(200, {
          sucesso: true,
          dryRun: true,
          totalElegiveis: totalElegiveis,
          comEspelho: comEspelho,
          viaFallback: viaFallback,
          liquidados: liquidados,
          conciliados: conciliados,
          jaVinculados: jaVinculados,
          filialInvalida: filialInvalida,
          movimentosQueSeriamGerados: movimentosQueSeriamGerados,
          mensagem: 'Simulação de backfill concluída com sucesso.',
        })
      }

      // =========================================================================
      // MODO EXECUÇÃO: lotes controlados com limit e offset
      // =========================================================================
      var ids = []
      if (body && Array.isArray(body.ids) && body.ids.length > 0) {
        for (var b = 0; b < body.ids.length; b++) {
          var idStr = String(body.ids[b] || '').trim()
          if (idStr) ids.push(idStr)
        }
      }

      var vinculacoesAuto = 0
      var movimentosGerados = 0
      var fallbackQtd = 0
      var duplicatasEvitadas = 0
      var processed = 0
      var hasMore = false

      // =========================================================================
      // FASE 1: AUTO-LINK RETROATIVO COM SUPORTE A LIMIT/OFFSET E FALLBACK FILHO
      // Lancamentos sem sku nem produto vinculados, e conta definida (independente de validado)
      // =========================================================================
      try {
        var todosParaAutoLink = $app.findRecordsByFilter(
          'lancamentos',
          "sku = '' && produto = '' && conta != '' && ativo = true",
          'created',
          0,
          0,
        )

        var totalCandidatosAutoLink = (todosParaAutoLink && todosParaAutoLink.length) || 0
        var sliceParaAutoLink = []
        if (totalCandidatosAutoLink > 0) {
          if (offset < totalCandidatosAutoLink) {
            var endIdx = Math.min(offset + limit, totalCandidatosAutoLink)
            sliceParaAutoLink = todosParaAutoLink.slice(offset, endIdx)
            hasMore = endIdx < totalCandidatosAutoLink
          } else {
            sliceParaAutoLink = []
            hasMore = false
          }
        }

        processed = sliceParaAutoLink.length

        for (var alIdx = 0; alIdx < sliceParaAutoLink.length; alIdx++) {
          var lRecAl = sliceParaAutoLink[alIdx]
          var contaIdAl =
            (lRecAl.getString
              ? lRecAl.getString('conta')
              : lRecAl.get
                ? lRecAl.get('conta')
                : lRecAl.conta) || ''

          if (contaIdAl) {
            try {
              var cRecAl = $app.findRecordById('plano_contas_itens', String(contaIdAl))
              if (cRecAl) {
                var oTipoAl =
                  (cRecAl.getString
                    ? cRecAl.getString('origem_tipo')
                    : cRecAl.get
                      ? cRecAl.get('origem_tipo')
                      : cRecAl.origem_tipo) || ''
                var oIdAl = String(
                  (cRecAl.getString
                    ? cRecAl.getString('origem_id')
                    : cRecAl.get
                      ? cRecAl.get('origem_id')
                      : cRecAl.origem_id) || '',
                ).trim()

                var campoVinc = ''
                if (oTipoAl === 'insumo' && oIdAl) {
                  campoVinc = 'sku'
                } else if (oTipoAl === 'produto' && oIdAl) {
                  campoVinc = 'produto'
                } else if (!oTipoAl || !oIdAl) {
                  // Fallback filho via plano_conta_pai
                  var cNomeCleanAl = String(
                    (cRecAl.getString
                      ? cRecAl.getString('nome')
                      : cRecAl.get
                        ? cRecAl.get('nome')
                        : cRecAl.nome) || '',
                  )
                    .replace(/\s*\((Insumo|Produto)\)$/i, '')
                    .trim()
                    .toLowerCase()

                  try {
                    var skusUnderContaAl = $app.findRecordsByFilter(
                      'skus',
                      'plano_conta_pai = {:cPai} && ativo = true',
                      'created',
                      0,
                      0,
                      { cPai: String(cRecAl.id) },
                    )
                    if (skusUnderContaAl && skusUnderContaAl.length > 0) {
                      var matchSkuAl = null
                      for (var skI = 0; skI < skusUnderContaAl.length; skI++) {
                        var skNome = String(
                          skusUnderContaAl[skI].getString
                            ? skusUnderContaAl[skI].getString('nome')
                            : skusUnderContaAl[skI].get('nome') || '',
                        )
                          .trim()
                          .toLowerCase()
                        if (skNome === cNomeCleanAl) {
                          matchSkuAl = skusUnderContaAl[skI]
                          break
                        }
                      }
                      var chosenSkuAl = matchSkuAl || skusUnderContaAl[0]
                      if (chosenSkuAl) {
                        campoVinc = 'sku'
                        oIdAl = String(chosenSkuAl.id)
                      }
                    }
                  } catch (_) {}

                  if (!campoVinc) {
                    try {
                      var prodsUnderContaAl = $app.findRecordsByFilter(
                        'produtos',
                        'plano_conta_pai = {:cPai} && ativo = true',
                        'created',
                        0,
                        0,
                        { cPai: String(cRecAl.id) },
                      )
                      if (prodsUnderContaAl && prodsUnderContaAl.length > 0) {
                        var matchProdAl = null
                        for (var prI = 0; prI < prodsUnderContaAl.length; prI++) {
                          var prNome = String(
                            prodsUnderContaAl[prI].getString
                              ? prodsUnderContaAl[prI].getString('nome')
                              : prodsUnderContaAl[prI].get('nome') || '',
                          )
                            .trim()
                            .toLowerCase()
                          if (prNome === cNomeCleanAl) {
                            matchProdAl = prodsUnderContaAl[prI]
                            break
                          }
                        }
                        var chosenProdAl = matchProdAl || prodsUnderContaAl[0]
                        if (chosenProdAl) {
                          campoVinc = 'produto'
                          oIdAl = String(chosenProdAl.id)
                        }
                      }
                    } catch (_) {}
                  }
                }

                if (campoVinc && oIdAl) {
                  // Revalida antes de persistir para não sobrescrever caso já tenha sido vinculado
                  var sAtual =
                    (lRecAl.getString
                      ? lRecAl.getString('sku')
                      : lRecAl.get
                        ? lRecAl.get('sku')
                        : lRecAl.sku) || ''
                  var pAtual =
                    (lRecAl.getString
                      ? lRecAl.getString('produto')
                      : lRecAl.get
                        ? lRecAl.get('produto')
                        : lRecAl.produto) || ''

                  if (!sAtual && !pAtual) {
                    lRecAl.set(campoVinc, oIdAl)
                    $app.save(lRecAl)
                    vinculacoesAuto++
                  }
                }
              }
            } catch (errAlItem) {
              console.warn(
                '[skus_recalcular_custo_endpoint] Aviso ao auto-vincular lancamento id=' +
                  lRecAl.id +
                  ':',
                errAlItem,
              )
            }
          }
        }
      } catch (errAutoLinkFase) {
        console.error(
          '[skus_recalcular_custo_endpoint] Erro na fase de auto-link retroativo:',
          errAutoLinkFase,
        )
      }

      // =========================================================================
      // FASE 2: RECÁLCULO DE CUSTO MÉDIO MÓVEL PONDERADO (SKUs e PRODUTOS)
      // Considerando APENAS compras validadas (validado = true)
      // =========================================================================
      var skusToProcess = []

      if (ids.length > 0) {
        skusToProcess = ids
      } else {
        // Recalcular todos os skus
        try {
          var allSkus = $app.findRecordsByFilter('skus', '', 'created', 0, 0)
          if (allSkus && allSkus.length > 0) {
            for (var s = 0; s < allSkus.length; s++) {
              skusToProcess.push(allSkus[s].id)
            }
          }
        } catch (errFindAll) {
          console.error(
            '[skus_recalcular_custo_endpoint] Erro ao listar todos os skus:',
            errFindAll,
          )
          return e.json(500, {
            sucesso: false,
            mensagem: 'Erro ao consultar a lista de insumos.',
          })
        }
      }

      var pad = function (n, z) {
        z = z || 2
        var s = String(n)
        while (s.length < z) s = '0' + s
        return s
      }
      var formatUtcIso = function (d) {
        return (
          d.getUTCFullYear() +
          '-' +
          pad(d.getUTCMonth() + 1) +
          '-' +
          pad(d.getUTCDate()) +
          ' ' +
          pad(d.getUTCHours()) +
          ':' +
          pad(d.getUTCMinutes()) +
          ':' +
          pad(d.getUTCSeconds()) +
          '.' +
          pad(d.getUTCMilliseconds(), 3) +
          'Z'
        )
      }

      var now = new Date()
      var fimDate = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999),
      )
      var inicioDate = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 4, now.getUTCDate(), 0, 0, 0, 0),
      )
      var inicioStr = formatUtcIso(inicioDate)
      var fimStr = formatUtcIso(fimDate)

      var totalProcessados = 0
      var totalErros = 0

      for (var i = 0; i < skusToProcess.length; i++) {
        var currentSkuId = skusToProcess[i]
        try {
          // Contas espelho vinculadas a este SKU
          var contaIdsDoSkuEndpoint = []
          try {
            var contasEspelhoEp = $app.findRecordsByFilter(
              'plano_contas_itens',
              'origem_tipo = "insumo" && origem_id = {:sId}',
              '',
              50,
              0,
              { sId: String(currentSkuId) },
            )
            if (contasEspelhoEp && contasEspelhoEp.length > 0) {
              for (var ceEp = 0; ceEp < contasEspelhoEp.length; ceEp++) {
                contaIdsDoSkuEndpoint.push(String(contasEspelhoEp[ceEp].id))
              }
            }
          } catch (errCeEp) {
            console.warn(
              '[skus_recalcular_custo_endpoint] erro ao buscar contas espelho do sku ' +
                currentSkuId +
                ':',
              errCeEp,
            )
          }

          var itemFilterJanelaEp = 'sku = {:skuId}'
          if (contaIdsDoSkuEndpoint.length > 0) {
            var contaCondsEp = []
            for (var ciEp = 0; ciEp < contaIdsDoSkuEndpoint.length; ciEp++) {
              contaCondsEp.push('conta = "' + contaIdsDoSkuEndpoint[ciEp] + '"')
            }
            itemFilterJanelaEp = '(sku = {:skuId} || ' + contaCondsEp.join(' || ') + ')'
          }

          // ETAPA 1: Janela de 4 meses (apenas validado = true)
          var filterJanela =
            itemFilterJanelaEp +
            ' && validado = true && data >= {:inicio} && data <= {:fim} && (valor_peso_kg > 0 || qtd > 0)'
          var paramsJanela = {
            skuId: String(currentSkuId),
            inicio: inicioStr,
            fim: fimStr,
          }

          var lancamentosJanela = []
          try {
            lancamentosJanela = $app.findRecordsByFilter(
              'lancamentos',
              filterJanela,
              '-data',
              0,
              0,
              paramsJanela,
            )
          } catch (errFilter) {
            console.error(
              '[skus_recalcular_custo_endpoint] Erro ao consultar lancamentos na janela 4m para o sku ' +
                currentSkuId +
                ':',
              errFilter,
            )
          }

          var grupoPesoValidos = 0
          var somaPesoTotal = 0
          var somaPesoValor = 0

          var grupoQtdValidos = 0
          var somaQtd = 0
          var somaQtdValor = 0

          if (lancamentosJanela && lancamentosJanela.length > 0) {
            for (var j = 0; j < lancamentosJanela.length; j++) {
              var rec = lancamentosJanela[j]
              var vPesoKg = Number(rec.get ? rec.get('valor_peso_kg') : rec.valor_peso_kg) || 0
              var pTotal = Number(rec.get ? rec.get('peso_total') : rec.peso_total) || 0
              var q = Number(rec.get ? rec.get('qtd') : rec.qtd) || 0
              var v = Number(rec.get ? rec.get('valor') : rec.valor) || 0

              if (vPesoKg > 0) {
                grupoPesoValidos++
                somaPesoTotal += pTotal
                somaPesoValor += pTotal * vPesoKg
              } else if (q > 0) {
                grupoQtdValidos++
                somaQtd += q
                somaQtdValor += v
              }
            }
          }

          var custoCalculado = 0
          var isFallback = false
          var calculou = false

          if (grupoPesoValidos > 0) {
            custoCalculado =
              somaPesoTotal > 0 ? Math.round((somaPesoValor / somaPesoTotal) * 100) / 100 : 0
            isFallback = false
            calculou = true
          } else if (grupoQtdValidos > 0) {
            custoCalculado = somaQtd > 0 ? Math.round((somaQtdValor / somaQtd) * 100) / 100 : 0
            isFallback = false
            calculou = true
          }

          if (!calculou) {
            // ETAPA 2: Fallback — único lançamento mais recente com validado = true e qtd > 0 ou valor_peso_kg > 0
            var filterFallback =
              itemFilterJanelaEp + ' && validado = true && (valor_peso_kg > 0 || qtd > 0)'
            var paramsFallback = { skuId: String(currentSkuId) }
            var lancamentosRecentes = []
            try {
              lancamentosRecentes = $app.findRecordsByFilter(
                'lancamentos',
                filterFallback,
                '-data',
                1,
                0,
                paramsFallback,
              )
            } catch (errFallback) {
              console.error(
                '[skus_recalcular_custo_endpoint] Erro ao consultar fallback mais recente para o sku ' +
                  currentSkuId +
                  ':',
                errFallback,
              )
            }

            if (lancamentosRecentes && lancamentosRecentes.length > 0) {
              var maisRecente = lancamentosRecentes[0]
              var vPesoRec =
                Number(
                  maisRecente.get ? maisRecente.get('valor_peso_kg') : maisRecente.valor_peso_kg,
                ) || 0
              var qRec = Number(maisRecente.get ? maisRecente.get('qtd') : maisRecente.qtd) || 0
              var vRec = Number(maisRecente.get ? maisRecente.get('valor') : maisRecente.valor) || 0

              if (vPesoRec > 0) {
                custoCalculado = Math.round(vPesoRec * 100) / 100
                isFallback = true
                calculou = true
              } else if (qRec > 0) {
                custoCalculado = Math.round((vRec / qRec) * 100) / 100
                isFallback = true
                calculou = true
              }
            }
          }

          if (!calculou) {
            // ETAPA 3: Nenhum registro existe
            custoCalculado = 0
            isFallback = false
          }

          var skuRecord = null
          try {
            skuRecord = $app.findRecordById('skus', String(currentSkuId))
          } catch (errFindSku) {
            console.error(
              '[skus_recalcular_custo_endpoint] SKU nao encontrado id=' + currentSkuId + ':',
              errFindSku,
            )
          }

          if (skuRecord) {
            skuRecord.set('custo', custoCalculado)
            skuRecord.set('custo_fallback', isFallback)
            $app.save(skuRecord)
            totalProcessados++
          } else {
            totalErros++
          }
        } catch (errRecalc) {
          totalErros++
          console.error(
            '[skus_recalcular_custo_endpoint] Falha ao recalcular sku ' + currentSkuId + ':',
            errRecalc,
          )
        }
      }

      // Recalcular produtos vinculados a compras
      var produtosProcessados = 0
      var produtosErros = 0

      try {
        var lancamentosComProduto = $app.findRecordsByFilter(
          'lancamentos',
          "produto != '' && produto != null",
          '-data',
          0,
          0,
        )

        var produtoIdsSet = {}
        if (lancamentosComProduto && lancamentosComProduto.length > 0) {
          for (var lp = 0; lp < lancamentosComProduto.length; lp++) {
            var lRec = lancamentosComProduto[lp]
            var pIdLinked =
              (lRec.getString
                ? lRec.getString('produto')
                : lRec.get
                  ? lRec.get('produto')
                  : lRec.produto) || ''
            if (pIdLinked) {
              produtoIdsSet[pIdLinked] = true
            }
          }
        }

        var produtosToProcess = Object.keys(produtoIdsSet)

        for (var pi = 0; pi < produtosToProcess.length; pi++) {
          var currentProdId = produtosToProcess[pi]
          try {
            // ETAPA 1: Janela de 4 meses para produto (apenas validado = true)
            var filterJanelaP =
              'produto = {:produtoId} && validado = true && data >= {:inicio} && data <= {:fim} && (valor_peso_kg > 0 || qtd > 0)'
            var paramsJanelaP = {
              produtoId: String(currentProdId),
              inicio: inicioStr,
              fim: fimStr,
            }

            var lancamentosJanelaP = []
            try {
              lancamentosJanelaP = $app.findRecordsByFilter(
                'lancamentos',
                filterJanelaP,
                '-data',
                0,
                0,
                paramsJanelaP,
              )
            } catch (errFilterP) {
              console.error(
                '[skus_recalcular_custo_endpoint] Erro ao consultar lancamentos na janela 4m para produto ' +
                  currentProdId +
                  ':',
                errFilterP,
              )
            }

            var grupoPesoValidosP = 0
            var somaPesoTotalP = 0
            var somaPesoValorP = 0

            var grupoQtdValidosP = 0
            var somaQtdP = 0
            var somaQtdValorP = 0

            if (lancamentosJanelaP && lancamentosJanelaP.length > 0) {
              for (var pj = 0; pj < lancamentosJanelaP.length; pj++) {
                var recP = lancamentosJanelaP[pj]
                var vPesoKgP =
                  Number(recP.get ? recP.get('valor_peso_kg') : recP.valor_peso_kg) || 0
                var pTotalP = Number(recP.get ? recP.get('peso_total') : recP.peso_total) || 0
                var qP = Number(recP.get ? recP.get('qtd') : recP.qtd) || 0
                var vP = Number(recP.get ? recP.get('valor') : recP.valor) || 0

                if (vPesoKgP > 0) {
                  grupoPesoValidosP++
                  somaPesoTotalP += pTotalP
                  somaPesoValorP += pTotalP * vPesoKgP
                } else if (qP > 0) {
                  grupoQtdValidosP++
                  somaQtdP += qP
                  somaQtdValorP += vP
                }
              }
            }

            var custoCalculadoP = 0
            var calculouP = false

            if (grupoPesoValidosP > 0) {
              custoCalculadoP =
                somaPesoTotalP > 0 ? Math.round((somaPesoValorP / somaPesoTotalP) * 100) / 100 : 0
              calculouP = true
            } else if (grupoQtdValidosP > 0) {
              custoCalculadoP =
                somaQtdP > 0 ? Math.round((somaQtdValorP / somaQtdP) * 100) / 100 : 0
              calculouP = true
            }

            if (!calculouP) {
              // ETAPA 2: Fallback — único lançamento mais recente com validado = true e qtd > 0 ou valor_peso_kg > 0
              var filterFallbackP =
                'produto = {:produtoId} && validado = true && (valor_peso_kg > 0 || qtd > 0)'
              var paramsFallbackP = { produtoId: String(currentProdId) }
              var lancamentosRecentesP = []
              try {
                lancamentosRecentesP = $app.findRecordsByFilter(
                  'lancamentos',
                  filterFallbackP,
                  '-data',
                  1,
                  0,
                  paramsFallbackP,
                )
              } catch (errFallbackP) {
                console.error(
                  '[skus_recalcular_custo_endpoint] Erro ao consultar fallback mais recente para produto ' +
                    currentProdId +
                    ':',
                  errFallbackP,
                )
              }

              if (lancamentosRecentesP && lancamentosRecentesP.length > 0) {
                var maisRecenteP = lancamentosRecentesP[0]
                var vPesoRecP =
                  Number(
                    maisRecenteP.get
                      ? maisRecenteP.get('valor_peso_kg')
                      : maisRecenteP.valor_peso_kg,
                  ) || 0
                var qRecP =
                  Number(maisRecenteP.get ? maisRecenteP.get('qtd') : maisRecenteP.qtd) || 0
                var vRecP =
                  Number(maisRecenteP.get ? maisRecenteP.get('valor') : maisRecenteP.valor) || 0

                if (vPesoRecP > 0) {
                  custoCalculadoP = Math.round(vPesoRecP * 100) / 100
                  calculouP = true
                } else if (qRecP > 0) {
                  custoCalculadoP = Math.round((vRecP / qRecP) * 100) / 100
                  calculouP = true
                }
              }
            }

            if (!calculouP) {
              // ETAPA 3: Nenhum registro existe
              custoCalculadoP = 0
            }

            var prodRecord = null
            try {
              prodRecord = $app.findRecordById('produtos', String(currentProdId))
            } catch (errFindProd) {
              console.error(
                '[skus_recalcular_custo_endpoint] Produto nao encontrado id=' + currentProdId + ':',
                errFindProd,
              )
            }

            if (prodRecord) {
              prodRecord.set('custo_compra', custoCalculadoP)
              $app.save(prodRecord)
              produtosProcessados++
            } else {
              produtosErros++
            }
          } catch (errProdItem) {
            produtosErros++
            console.error(
              '[skus_recalcular_custo_endpoint] Falha ao recalcular produto ' + currentProdId + ':',
              errProdItem,
            )
          }
        }
      } catch (errProdList) {
        console.error(
          '[skus_recalcular_custo_endpoint] Erro ao listar lancamentos vinculados a produtos:',
          errProdList,
        )
      }

      // =========================================================================
      // FASE 3: GERAÇÃO RETROATIVA DE MOVIMENTAÇÕES DE ESTOQUE (STEP 4)
      // Para cada lançamento com validado = true e relação sku ou produto,
      // se ainda não possuir movimentacoes_estoque com origem nfe e documento = id do lancamento
      // =========================================================================
      try {
        var lancamentosParaEstoque = $app.findRecordsByFilter(
          'lancamentos',
          "validado = true && (sku != '' || produto != '')",
          'data',
          0,
          0,
        )

        if (lancamentosParaEstoque && lancamentosParaEstoque.length > 0) {
          var movColRetro = $app.findCollectionByNameOrId('movimentacoes_estoque')

          for (var geIdx = 0; geIdx < lancamentosParaEstoque.length; geIdx++) {
            var lRecRetro = lancamentosParaEstoque[geIdx]
            var lIdRetro = String(lRecRetro.id || '')
            var skuIdRetro =
              (lRecRetro.getString
                ? lRecRetro.getString('sku')
                : lRecRetro.get
                  ? lRecRetro.get('sku')
                  : lRecRetro.sku) || ''
            var prodIdRetro =
              (lRecRetro.getString
                ? lRecRetro.getString('produto')
                : lRecRetro.get
                  ? lRecRetro.get('produto')
                  : lRecRetro.produto) || ''

            if (lIdRetro && (skuIdRetro || prodIdRetro)) {
              var jaExisteMov = false
              try {
                var checagem = $app.findRecordsByFilter(
                  'movimentacoes_estoque',
                  'origem = "nfe" && documento = {:docId}',
                  '',
                  1,
                  0,
                  { docId: lIdRetro },
                )
                if (checagem && checagem.length > 0) {
                  jaExisteMov = true
                }
              } catch (errChec) {
                console.warn(
                  '[skus_recalcular_custo_endpoint] Aviso ao checar existencia de movimento para ' +
                    lIdRetro +
                    ':',
                  errChec,
                )
              }

              if (jaExisteMov) {
                duplicatasEvitadas++
              } else {
                try {
                  // Regra de quantidade: peso_total > 0 ? peso_total : (qtd > 0 ? qtd : 1)
                  var pesoTotalRetro =
                    Number(lRecRetro.get ? lRecRetro.get('peso_total') : lRecRetro.peso_total) || 0
                  var qtdRetro = Number(lRecRetro.get ? lRecRetro.get('qtd') : lRecRetro.qtd) || 0
                  var quantidadeRetroFinal = 1

                  if (pesoTotalRetro > 0) {
                    quantidadeRetroFinal = pesoTotalRetro
                  } else if (qtdRetro > 0) {
                    quantidadeRetroFinal = qtdRetro
                    fallbackQtd++
                  } else {
                    quantidadeRetroFinal = 1
                    fallbackQtd++
                  }

                  // Unidade do movimento: unidade_contagem do sku se for sku, vazia se for produto
                  var unidadeRetroFinal = ''
                  if (skuIdRetro) {
                    try {
                      var skuRecRetroUnidade = $app.findRecordById('skus', String(skuIdRetro))
                      unidadeRetroFinal =
                        (skuRecRetroUnidade.getString
                          ? skuRecRetroUnidade.getString('unidade_contagem')
                          : skuRecRetroUnidade.get
                            ? skuRecRetroUnidade.get('unidade_contagem')
                            : skuRecRetroUnidade.unidade_contagem) || ''
                    } catch (errSkuU) {
                      console.warn(
                        '[skus_recalcular_custo_endpoint] Aviso ao buscar unidade_contagem do sku ' +
                          skuIdRetro +
                          ':',
                        errSkuU,
                      )
                    }
                  }

                  // Resolver filial ID
                  var fRelIdRetro = ''
                  var fValRetro =
                    (lRecRetro.getString
                      ? lRecRetro.getString('filial')
                      : lRecRetro.get
                        ? lRecRetro.get('filial')
                        : lRecRetro.filial) || ''
                  if (fValRetro) {
                    try {
                      var fByIdR = $app.findRecordById('filiais', String(fValRetro))
                      if (fByIdR) fRelIdRetro = fByIdR.id
                    } catch (_) {
                      try {
                        var fByNameR = $app.findFirstRecordByData(
                          'filiais',
                          'nome',
                          String(fValRetro),
                        )
                        if (fByNameR) fRelIdRetro = fByNameR.id
                      } catch (_) {}
                    }
                  }

                  if (fRelIdRetro) {
                    var dataRetro = lRecRetro.get ? lRecRetro.get('data') : lRecRetro.data
                    var nfeNumeroRetro =
                      (lRecRetro.getString
                        ? lRecRetro.getString('documento')
                        : lRecRetro.get
                          ? lRecRetro.get('documento')
                          : lRecRetro.documento) || ''

                    var novoMovRec = new Record(movColRetro)
                    if (skuIdRetro) {
                      novoMovRec.set('item_tipo', 'sku')
                      novoMovRec.set('item_sku', skuIdRetro)
                    } else {
                      novoMovRec.set('item_tipo', 'produto')
                      novoMovRec.set('item_produto', prodIdRetro)
                    }

                    novoMovRec.set('tipo', 'entrada')
                    novoMovRec.set('origem', 'nfe')
                    novoMovRec.set('quantidade', quantidadeRetroFinal)
                    novoMovRec.set('unidade', unidadeRetroFinal)
                    novoMovRec.set('filial', fRelIdRetro)
                    novoMovRec.set('data', dataRetro)
                    novoMovRec.set('documento', lIdRetro)
                    var obsRetroTexto =
                      'Entrada retroativa gerada a partir da compra validada id=' + lIdRetro
                    if (nfeNumeroRetro && nfeNumeroRetro !== lIdRetro) {
                      obsRetroTexto += ' (NF-e ' + nfeNumeroRetro + ')'
                    }
                    novoMovRec.set('observacao', obsRetroTexto)

                    $app.save(novoMovRec)
                    movimentosGerados++
                  }
                } catch (errCriaMov) {
                  console.error(
                    '[skus_recalcular_custo_endpoint] Erro ao criar movimentacao retroativa para lancamento id=' +
                      lIdRetro +
                      ':',
                    errCriaMov,
                  )
                }
              }
            }
          }
        }
      } catch (errEstoqueFase) {
        console.error(
          '[skus_recalcular_custo_endpoint] Erro na fase de geracao de estoque retroativo:',
          errEstoqueFase,
        )
      }

      var skipped = processed > 0 && processed >= vinculacoesAuto ? processed - vinculacoesAuto : 0

      console.log(
        '[skus_recalcular_custo_endpoint] Lote processado: offset=' +
          offset +
          ', limit=' +
          limit +
          ', processed=' +
          processed +
          ', skipped=' +
          skipped +
          ', hasMore=' +
          hasMore +
          ', vinculacoesAuto=' +
          vinculacoesAuto +
          ', movimentosGerados=' +
          movimentosGerados +
          ', duplicatasEvitadas=' +
          duplicatasEvitadas +
          ', totalProcessados=' +
          totalProcessados +
          ', produtosProcessados=' +
          produtosProcessados,
      )

      return e.json(200, {
        sucesso: true,
        dryRun: false,
        offset: offset,
        limit: limit,
        processed: processed,
        skipped: skipped,
        hasMore: hasMore,
        totalProcessados: totalProcessados,
        totalErros: totalErros,
        produtosProcessados: produtosProcessados,
        produtosErros: produtosErros,
        movimentosGerados: movimentosGerados,
        fallbackQtd: fallbackQtd,
        duplicatasEvitadas: duplicatasEvitadas,
        vinculacoesAuto: vinculacoesAuto,
        mensagem: 'Custo médio recalculado com sucesso.',
      })
    } catch (err) {
      console.error('[skus_recalcular_custo_endpoint] Erro inesperado no endpoint:', err)
      return e.json(500, {
        sucesso: false,
        mensagem: 'Erro interno ao recalcular o custo médio dos insumos e produtos.',
      })
    }
  },
  $apis.requireAuth(),
)
