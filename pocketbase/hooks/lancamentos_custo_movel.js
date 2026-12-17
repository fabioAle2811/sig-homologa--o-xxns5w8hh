// Hooks na coleção "lancamentos" para manter atualizado o custo médio móvel ponderado dos SKUs vinculados.
// Dispara após create, update e delete de lançamentos.
// Erros de hook nunca bloqueiam a operação original (try/catch em todos os callbacks).
//
// Regra com cadeia de prioridade inline (sem require de subdiretório para evitar "Invalid module" no JSVM PocketBase):
// 1. Consultar lançamentos com sku = {:skuId} && data dentro dos últimos 4 meses até hoje.
//    Dividir em dois grupos:
//      - Grupo por peso: registros com valor_peso_kg > 0
//      - Grupo por quantidade: registros onde valor_peso_kg <= 0 && qtd > 0
//    Se existir ao menos 1 registro válido em qualquer grupo, calcular a média ponderada usando apenas o grupo existente:
//      - Grupo por peso: custo = sum(peso_total * valor_peso_kg) / sum(peso_total)
//      - Grupo por quantidade: custo = sum(valor) / sum(qtd)
//    Arredondar a 2 casas decimais. custo_fallback = false. STOP.
// 2. Se não houver nenhum na janela de 4 meses:
//    Buscar o único lançamento mais recente por sku = {:skuId}, ordenado por data DESC,
//    com qtd > 0 || valor_peso_kg > 0, independente da data.
//    Se valor_peso_kg > 0: custo = valor_peso_kg; senão: custo = valor / qtd.
//    Arredondar a 2 casas decimais. custo_fallback = true. STOP.
// 3. Se não houver nenhum registro:
//    custo = 0. custo_fallback = false.
//
// Escrever custo e custo_fallback no registro do SKU.

onRecordAfterCreateSuccess((e) => {
  try {
    const record = e.record
    if (record) {
      // ETAPA AUTO-LINK VIA CONTA ESPELHO N4:
      // Se validado for true e nem sku nem produto estiverem definidos, lê conta em plano_contas_itens
      var isValidadoCreate = record.getBool
        ? record.getBool('validado')
        : Boolean(record.get ? record.get('validado') : record.validado)

      var initialSku =
        (record.getString
          ? record.getString('sku')
          : record.get
            ? record.get('sku')
            : record.sku) || ''
      var initialProduto =
        (record.getString
          ? record.getString('produto')
          : record.get
            ? record.get('produto')
            : record.produto) || ''

      var tipoMovCreate =
        (record.getString
          ? record.getString('tipo_mov')
          : record.get
            ? record.get('tipo_mov')
            : record.tipo_mov) || ''

      if (isValidadoCreate && !initialSku && !initialProduto) {
        var lancIdCreate = String(record.id || '')
        var contaIdCreate =
          (record.getString
            ? record.getString('conta')
            : record.get
              ? record.get('conta')
              : record.conta) || ''
        var descLancCreate = String(
          (record.getString
            ? record.getString('descricao')
            : record.get
              ? record.get('descricao')
              : record.descricao) || '',
        )
        var pesoTotalCreate = Number(record.get ? record.get('peso_total') : record.peso_total) || 0

        var normalizarTexto = function (s) {
          return String(s || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/\s+/g, ' ')
            .trim()
        }

        var escapeRegex = function (s) {
          return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        }

        var contemPalavrasInteiras = function (texto, termo) {
          if (!texto || !termo) return false
          var pattern = '(?:^|[^a-z0-9])' + escapeRegex(termo) + '(?=[^a-z0-9]|$)'
          var rx = new RegExp(pattern)
          return rx.test(texto)
        }

        var isUnidadeDePeso = function (itemTipo, itemRec) {
          try {
            if (!itemRec) return false
            if (itemTipo === 'sku') {
              var sigla = String(
                (itemRec.getString
                  ? itemRec.getString('unidade_contagem')
                  : itemRec.get
                    ? itemRec.get('unidade_contagem')
                    : itemRec.unidade_contagem) ||
                  (itemRec.getString
                    ? itemRec.getString('unidade_compra')
                    : itemRec.get
                      ? itemRec.get('unidade_compra')
                      : itemRec.unidade_compra) ||
                  '',
              )
                .trim()
                .toLowerCase()
              if (
                sigla === 'kg' ||
                sigla === 'g' ||
                sigla === 'kilo' ||
                sigla === 'quilo' ||
                sigla === 'quilograma' ||
                sigla === 'grama'
              ) {
                return true
              }
              try {
                var uFound = $app.findRecordsByFilter(
                  'unidades_medida',
                  'ativo = true && (sigla = {:s} || nome = {:s})',
                  '',
                  1,
                  0,
                  { s: sigla },
                )
                if (uFound && uFound.length > 0) {
                  var tipoU = String(
                    (uFound[0].getString ? uFound[0].getString('tipo') : uFound[0].get('tipo')) ||
                      '',
                  ).toLowerCase()
                  if (tipoU === 'peso') return true
                }
              } catch (_) {}
              return false
            } else if (itemTipo === 'produto') {
              var uCompId = String(
                (itemRec.getString
                  ? itemRec.getString('unidade_compra')
                  : itemRec.get
                    ? itemRec.get('unidade_compra')
                    : itemRec.unidade_compra) || '',
              ).trim()
              if (!uCompId) return false
              try {
                var uRec = $app.findRecordById('unidades_medida', uCompId)
                if (uRec) {
                  var uTipo = String(
                    (uRec.getString ? uRec.getString('tipo') : uRec.get('tipo')) || '',
                  ).toLowerCase()
                  var uSigla = String(
                    (uRec.getString ? uRec.getString('sigla') : uRec.get('sigla')) || '',
                  ).toLowerCase()
                  var uNome = String(
                    (uRec.getString ? uRec.getString('nome') : uRec.get('nome')) || '',
                  ).toLowerCase()
                  if (
                    uTipo === 'peso' ||
                    uSigla === 'kg' ||
                    uSigla === 'g' ||
                    uNome === 'kilo' ||
                    uNome === 'quilo'
                  ) {
                    return true
                  }
                }
              } catch (_) {}
              return false
            }
          } catch (_) {}
          return false
        }

        var vincularCampo = ''
        var oIdCreate = ''
        var tipoMatch = ''
        var motivoFalha = ''
        var itemEscolhidoRec = null

        if (!contaIdCreate) {
          motivoFalha = 'Lançamento sem conta informada'
          console.log(
            '[auto_link_compra] lancamento=' +
              lancIdCreate +
              ' conta=vazia' +
              ' match=nenhum' +
              ' item=nenhum' +
              ' motivo="' +
              motivoFalha +
              '"',
          )
        } else {
          try {
            var contaRecCreate = $app.findRecordById('plano_contas_itens', String(contaIdCreate))
            if (!contaRecCreate) {
              motivoFalha = 'Conta ' + contaIdCreate + ' não encontrada em plano_contas_itens'
              console.log(
                '[auto_link_compra] lancamento=' +
                  lancIdCreate +
                  ' conta=' +
                  contaIdCreate +
                  ' match=nenhum' +
                  ' item=nenhum' +
                  ' motivo="' +
                  motivoFalha +
                  '"',
              )
            } else {
              var oTipoCreate =
                (contaRecCreate.getString
                  ? contaRecCreate.getString('origem_tipo')
                  : contaRecCreate.get
                    ? contaRecCreate.get('origem_tipo')
                    : contaRecCreate.origem_tipo) || ''
              var oIdOrig = String(
                (contaRecCreate.getString
                  ? contaRecCreate.getString('origem_id')
                  : contaRecCreate.get
                    ? contaRecCreate.get('origem_id')
                    : contaRecCreate.origem_id) || '',
              ).trim()

              // CAMINHO 1: Espelho direto
              if (oTipoCreate === 'insumo' && oIdOrig) {
                try {
                  var skuEspelho = $app.findRecordById('skus', oIdOrig)
                  if (skuEspelho) {
                    var skuAtivo = skuEspelho.getBool
                      ? skuEspelho.getBool('ativo')
                      : Boolean(skuEspelho.get ? skuEspelho.get('ativo') : skuEspelho.ativo)
                    if (skuAtivo) {
                      vincularCampo = 'sku'
                      oIdCreate = oIdOrig
                      tipoMatch = 'espelho direto'
                      itemEscolhidoRec = skuEspelho
                      console.log(
                        '[auto_link_espelho] lancamento=' +
                          lancIdCreate +
                          ' conta_codigo=' +
                          (contaRecCreate.getString
                            ? contaRecCreate.getString('codigo')
                            : (contaRecCreate.get
                                ? contaRecCreate.get('codigo')
                                : contaRecCreate.codigo) || '') +
                          ' item_resolvido=' +
                          oIdOrig +
                          ' tipo_mov=' +
                          tipoMovCreate,
                      )
                    } else {
                      motivoFalha = 'SKU do espelho direto está inativo (id=' + oIdOrig + ')'
                    }
                  } else {
                    motivoFalha = 'SKU do espelho direto não encontrado (id=' + oIdOrig + ')'
                  }
                } catch (errEspSku) {
                  motivoFalha = 'Erro ao buscar SKU do espelho direto: ' + errEspSku
                }
              } else if (oTipoCreate === 'produto' && oIdOrig) {
                try {
                  var prodEspelho = $app.findRecordById('produtos', oIdOrig)
                  if (prodEspelho) {
                    var prodAtivo = prodEspelho.getBool
                      ? prodEspelho.getBool('ativo')
                      : Boolean(prodEspelho.get ? prodEspelho.get('ativo') : prodEspelho.ativo)
                    if (prodAtivo) {
                      vincularCampo = 'produto'
                      oIdCreate = oIdOrig
                      tipoMatch = 'espelho direto'
                      itemEscolhidoRec = prodEspelho
                      console.log(
                        '[auto_link_espelho] lancamento=' +
                          lancIdCreate +
                          ' conta_codigo=' +
                          (contaRecCreate.getString
                            ? contaRecCreate.getString('codigo')
                            : (contaRecCreate.get
                                ? contaRecCreate.get('codigo')
                                : contaRecCreate.codigo) || '') +
                          ' item_resolvido=' +
                          oIdOrig +
                          ' tipo_mov=' +
                          tipoMovCreate,
                      )
                    } else {
                      motivoFalha = 'Produto do espelho direto está inativo (id=' + oIdOrig + ')'
                    }
                  } else {
                    motivoFalha = 'Produto do espelho direto não encontrado (id=' + oIdOrig + ')'
                  }
                } catch (errEspProd) {
                  motivoFalha = 'Erro ao buscar Produto do espelho direto: ' + errEspProd
                }
              }

              // CAMINHO 2: Match exato por nome nas contas N3 sem origem
              if (!vincularCampo && !oTipoCreate && !oIdOrig) {
                var cNomeClean = String(
                  (contaRecCreate.getString
                    ? contaRecCreate.getString('nome')
                    : contaRecCreate.get
                      ? contaRecCreate.get('nome')
                      : contaRecCreate.nome) || '',
                )
                  .replace(/\s*\((Insumo|Produto)\)$/i, '')
                  .trim()
                  .toLowerCase()

                try {
                  var skusUnderConta = $app.findRecordsByFilter(
                    'skus',
                    'plano_conta_pai = {:cPai} && ativo = true',
                    'created',
                    0,
                    0,
                    { cPai: String(contaRecCreate.id) },
                  )
                  if (skusUnderConta && skusUnderConta.length > 0) {
                    for (var skI = 0; skI < skusUnderConta.length; skI++) {
                      var skNome = String(
                        (skusUnderConta[skI].getString
                          ? skusUnderConta[skI].getString('item')
                          : skusUnderConta[skI].get
                            ? skusUnderConta[skI].get('item')
                            : '') ||
                          (skusUnderConta[skI].getString
                            ? skusUnderConta[skI].getString('nome')
                            : skusUnderConta[skI].get
                              ? skusUnderConta[skI].get('nome')
                              : '') ||
                          '',
                      )
                        .trim()
                        .toLowerCase()
                      if (skNome === cNomeClean) {
                        vincularCampo = 'sku'
                        oIdCreate = String(skusUnderConta[skI].id)
                        tipoMatch = 'nome exato'
                        itemEscolhidoRec = skusUnderConta[skI]
                        break
                      }
                    }
                  }
                } catch (errMatchNomeSku) {
                  console.warn(
                    '[auto_link_compra] aviso ao buscar skus sob conta para nome exato:',
                    errMatchNomeSku,
                  )
                }

                if (!vincularCampo) {
                  try {
                    var prodsUnderConta = $app.findRecordsByFilter(
                      'produtos',
                      'plano_conta_pai = {:cPai} && ativo = true',
                      'created',
                      0,
                      0,
                      { cPai: String(contaRecCreate.id) },
                    )
                    if (prodsUnderConta && prodsUnderConta.length > 0) {
                      for (var prI = 0; prI < prodsUnderConta.length; prI++) {
                        var prNome = String(
                          (prodsUnderConta[prI].getString
                            ? prodsUnderConta[prI].getString('nome')
                            : prodsUnderConta[prI].get
                              ? prodsUnderConta[prI].get('nome')
                              : '') || '',
                        )
                          .trim()
                          .toLowerCase()
                        if (prNome === cNomeClean) {
                          vincularCampo = 'produto'
                          oIdCreate = String(prodsUnderConta[prI].id)
                          tipoMatch = 'nome exato'
                          itemEscolhidoRec = prodsUnderConta[prI]
                          break
                        }
                      }
                    }
                  } catch (errMatchNomeProd) {
                    console.warn(
                      '[auto_link_compra] aviso ao buscar produtos sob conta para nome exato:',
                      errMatchNomeProd,
                    )
                  }
                }
              }

              // CAMINHO 3: Match por descrição da compra (antes de desistir)
              if (!vincularCampo && descLancCreate.trim()) {
                var descNorm = normalizarTexto(descLancCreate)
                var skuMatchesConta = []
                var prodMatchesConta = []

                try {
                  var skusDaConta = $app.findRecordsByFilter(
                    'skus',
                    'plano_conta_pai = {:cPai} && ativo = true',
                    'created',
                    0,
                    0,
                    { cPai: String(contaRecCreate.id) },
                  )
                  if (skusDaConta && skusDaConta.length > 0) {
                    for (var sdcI = 0; sdcI < skusDaConta.length; sdcI++) {
                      var recSkuConta = skusDaConta[sdcI]
                      var nomeSkuConta = String(
                        (recSkuConta.getString
                          ? recSkuConta.getString('item')
                          : recSkuConta.get
                            ? recSkuConta.get('item')
                            : '') ||
                          (recSkuConta.getString
                            ? recSkuConta.getString('nome')
                            : recSkuConta.get
                              ? recSkuConta.get('nome')
                              : '') ||
                          '',
                      )
                      var nomeNormSkuConta = normalizarTexto(nomeSkuConta)
                      if (nomeNormSkuConta && contemPalavrasInteiras(descNorm, nomeNormSkuConta)) {
                        skuMatchesConta.push(recSkuConta)
                      }
                    }
                  }
                } catch (errDescSkuConta) {
                  console.warn(
                    '[auto_link_compra] aviso ao buscar skus da conta por descricao:',
                    errDescSkuConta,
                  )
                }

                if (skuMatchesConta.length === 1) {
                  vincularCampo = 'sku'
                  oIdCreate = String(skuMatchesConta[0].id)
                  tipoMatch = 'descricao'
                  itemEscolhidoRec = skuMatchesConta[0]
                } else if (skuMatchesConta.length > 1) {
                  motivoFalha =
                    'Ambiguidade por descrição: ' +
                    skuMatchesConta.length +
                    ' SKUs da conta casaram com "' +
                    descLancCreate +
                    '"'
                } else {
                  // Nenhum SKU da conta casou por descrição. Tentar Produtos da conta
                  try {
                    var prodsDaConta = $app.findRecordsByFilter(
                      'produtos',
                      'plano_conta_pai = {:cPai} && ativo = true',
                      'created',
                      0,
                      0,
                      { cPai: String(contaRecCreate.id) },
                    )
                    if (prodsDaConta && prodsDaConta.length > 0) {
                      for (var pdcI = 0; pdcI < prodsDaConta.length; pdcI++) {
                        var recProdConta = prodsDaConta[pdcI]
                        var nomeProdConta = String(
                          (recProdConta.getString
                            ? recProdConta.getString('nome')
                            : recProdConta.get
                              ? recProdConta.get('nome')
                              : '') || '',
                        )
                        var nomeNormProdConta = normalizarTexto(nomeProdConta)
                        if (
                          nomeNormProdConta &&
                          contemPalavrasInteiras(descNorm, nomeNormProdConta)
                        ) {
                          prodMatchesConta.push(recProdConta)
                        }
                      }
                    }
                  } catch (errDescProdConta) {
                    console.warn(
                      '[auto_link_compra] aviso ao buscar produtos da conta por descricao:',
                      errDescProdConta,
                    )
                  }

                  if (prodMatchesConta.length === 1) {
                    vincularCampo = 'produto'
                    oIdCreate = String(prodMatchesConta[0].id)
                    tipoMatch = 'descricao'
                    itemEscolhidoRec = prodMatchesConta[0]
                  } else if (prodMatchesConta.length > 1) {
                    motivoFalha =
                      'Ambiguidade por descrição: ' +
                      prodMatchesConta.length +
                      ' Produtos da conta casaram com "' +
                      descLancCreate +
                      '"'
                  } else {
                    // Fallback geral entre todos os SKUs ativos do sistema
                    var skuMatchesGeral = []
                    try {
                      var allActiveSkus = $app.findRecordsByFilter(
                        'skus',
                        'ativo = true',
                        'created',
                        0,
                        0,
                      )
                      if (allActiveSkus && allActiveSkus.length > 0) {
                        for (var aSkI = 0; aSkI < allActiveSkus.length; aSkI++) {
                          var recSkGeral = allActiveSkus[aSkI]
                          var nomeSkGeral = String(
                            (recSkGeral.getString
                              ? recSkGeral.getString('item')
                              : recSkGeral.get
                                ? recSkGeral.get('item')
                                : '') ||
                              (recSkGeral.getString
                                ? recSkGeral.getString('nome')
                                : recSkGeral.get
                                  ? recSkGeral.get('nome')
                                  : '') ||
                              '',
                          )
                          var nomeNormSkGeral = normalizarTexto(nomeSkGeral)
                          if (
                            nomeNormSkGeral &&
                            contemPalavrasInteiras(descNorm, nomeNormSkGeral)
                          ) {
                            skuMatchesGeral.push(recSkGeral)
                          }
                        }
                      }
                    } catch (errAllSkus) {
                      console.warn(
                        '[auto_link_compra] aviso ao buscar skus gerais por descricao:',
                        errAllSkus,
                      )
                    }

                    if (skuMatchesGeral.length === 1) {
                      vincularCampo = 'sku'
                      oIdCreate = String(skuMatchesGeral[0].id)
                      tipoMatch = 'descricao'
                      itemEscolhidoRec = skuMatchesGeral[0]
                    } else if (skuMatchesGeral.length > 1) {
                      motivoFalha =
                        'Ambiguidade por descrição: ' +
                        skuMatchesGeral.length +
                        ' SKUs ativos casaram com "' +
                        descLancCreate +
                        '"'
                    } else {
                      // Tentar Produtos ativos gerais
                      var prodMatchesGeral = []
                      try {
                        var allActiveProds = $app.findRecordsByFilter(
                          'produtos',
                          'ativo = true',
                          'created',
                          0,
                          0,
                        )
                        if (allActiveProds && allActiveProds.length > 0) {
                          for (var aPrI = 0; aPrI < allActiveProds.length; aPrI++) {
                            var recPrGeral = allActiveProds[aPrI]
                            var nomePrGeral = String(
                              (recPrGeral.getString
                                ? recPrGeral.getString('nome')
                                : recPrGeral.get
                                  ? recPrGeral.get('nome')
                                  : '') || '',
                            )
                            var nomeNormPrGeral = normalizarTexto(nomePrGeral)
                            if (
                              nomeNormPrGeral &&
                              contemPalavrasInteiras(descNorm, nomeNormPrGeral)
                            ) {
                              prodMatchesGeral.push(recPrGeral)
                            }
                          }
                        }
                      } catch (errAllProds) {
                        console.warn(
                          '[auto_link_compra] aviso ao buscar produtos gerais por descricao:',
                          errAllProds,
                        )
                      }

                      if (prodMatchesGeral.length === 1) {
                        vincularCampo = 'produto'
                        oIdCreate = String(prodMatchesGeral[0].id)
                        tipoMatch = 'descricao'
                        itemEscolhidoRec = prodMatchesGeral[0]
                      } else if (prodMatchesGeral.length > 1) {
                        motivoFalha =
                          'Ambiguidade por descrição: ' +
                          prodMatchesGeral.length +
                          ' Produtos ativos casaram com "' +
                          descLancCreate +
                          '"'
                      }
                    }
                  }
                }
              }

              // GUARDA POR PESO:
              // Se peso_total > 0 e a unidade do item casado NÃO é de peso, NÃO vincular
              if (vincularCampo && itemEscolhidoRec && pesoTotalCreate > 0) {
                var ehPeso = isUnidadeDePeso(vincularCampo, itemEscolhidoRec)
                if (!ehPeso) {
                  motivoFalha =
                    'Divergência de unidade: lançamento possui peso_total=' +
                    pesoTotalCreate +
                    ' mas unidade do item não é de peso'
                  vincularCampo = ''
                  oIdCreate = ''
                  tipoMatch = ''
                }
              }

              if (vincularCampo && oIdCreate) {
                // Guarda contra reentrada: reler o registro fresco do banco
                var freshRec = $app.findRecordById('lancamentos', lancIdCreate)
                var curSku =
                  (freshRec.getString
                    ? freshRec.getString('sku')
                    : freshRec.get
                      ? freshRec.get('sku')
                      : freshRec.sku) || ''
                var curProd =
                  (freshRec.getString
                    ? freshRec.getString('produto')
                    : freshRec.get
                      ? freshRec.get('produto')
                      : freshRec.produto) || ''

                if (!curSku && !curProd) {
                  freshRec.set(vincularCampo, oIdCreate)
                  $app.save(freshRec)
                  console.log(
                    '[auto_link_compra] lancamento=' +
                      lancIdCreate +
                      ' conta=' +
                      contaIdCreate +
                      ' match="' +
                      tipoMatch +
                      '" item=' +
                      vincularCampo +
                      ':' +
                      oIdCreate,
                  )
                  if (vincularCampo === 'sku') {
                    initialSku = oIdCreate
                  } else if (vincularCampo === 'produto') {
                    initialProduto = oIdCreate
                  }
                } else {
                  console.log(
                    '[auto_link_compra] lancamento=' +
                      lancIdCreate +
                      ' conta=' +
                      contaIdCreate +
                      ' match=ignorado item=ja_vinculado motivo="Registro já possuía vínculo fresco"',
                  )
                }
              } else {
                if (!motivoFalha) {
                  motivoFalha = 'Nenhum item compatível encontrado para a conta ou descrição'
                }
                console.log(
                  '[auto_link_compra] lancamento=' +
                    lancIdCreate +
                    ' conta=' +
                    contaIdCreate +
                    ' match=nenhum item=nenhum motivo="' +
                    motivoFalha +
                    '"',
                )
              }
            }
          } catch (errAutoLinkCreate) {
            console.error(
              '[auto_link_compra] lancamento=' +
                lancIdCreate +
                ' conta=' +
                contaIdCreate +
                ' match=erro item=nenhum motivo="Erro no auto-link: ' +
                errAutoLinkCreate +
                '"',
            )
          }
        }
      }

      var skuId =
        initialSku ||
        (record.getString
          ? record.getString('sku')
          : record.get
            ? record.get('sku')
            : record.sku) ||
        ''

      if (!skuId) {
        try {
          var contaIdCreateCusto =
            (record.getString
              ? record.getString('conta')
              : record.get
                ? record.get('conta')
                : record.conta) || ''
          if (contaIdCreateCusto) {
            var contaRecCreateCusto = $app.findRecordById(
              'plano_contas_itens',
              String(contaIdCreateCusto),
            )
            var oTipoCreateCusto = contaRecCreateCusto
              ? contaRecCreateCusto.getString('origem_tipo')
              : ''
            var oIdCreateCusto = contaRecCreateCusto
              ? contaRecCreateCusto.getString('origem_id')
              : ''
            if (oTipoCreateCusto === 'insumo' && oIdCreateCusto) {
              skuId = oIdCreateCusto
            }
          }
        } catch (errEspCreateCusto) {
          console.warn(
            '[lancamentos_after_create] aviso ao resolver espelho para custo:',
            errEspCreateCusto,
          )
        }
      }
      // PORTÃO DO CUSTO MÉDIO (13/11/2026): o motor processava 100% dos lançamentos
      // com SKU, inclusive conta cujo apura_custo_medio = false. O toggle existia na
      // tela e não era lido por ninguém — mentia. Agora a conta manda: se ela não
      // apura, o custo do item NÃO é recalculado por este lançamento.
      // Conta ausente/inválida continua processando (não quebra o fluxo antigo).
      if (skuId) {
        var contaApuradoraCreate = null
        try {
          var contaGateCreate =
            (record.getString
              ? record.getString('conta')
              : record.get
                ? record.get('conta')
                : record.conta) || ''
          if (contaGateCreate) {
            contaApuradoraCreate = $app.findRecordById(
              'plano_contas_itens',
              String(contaGateCreate),
            )
          }
        } catch (errGateCreate) {
          contaApuradoraCreate = null
        }
        var apuraCreate = contaApuradoraCreate
          ? contaApuradoraCreate.getBool
            ? contaApuradoraCreate.getBool('apura_custo_medio')
            : Boolean(contaApuradoraCreate.get('apura_custo_medio'))
          : true
        if (!apuraCreate) {
          console.log(
            '[lancamentos_after_create] custo NAO recalculado: conta ' +
              (contaApuradoraCreate ? contaApuradoraCreate.getString('codigo') : '?') +
              ' apura_custo_medio=false sku=' +
              skuId,
          )
          skuId = ''
        }
      }
      if (skuId) {
        try {
          // fuso horário America/Sao_Paulo: UTC-3 — janela medida em "hoje de Brasília"
          var now = new Date(Date.now() - 3 * 3600 * 1000)
          var fimDate = new Date(
            Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 2, 59, 59, 999),
          )
          var inicioDate = new Date(
            Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 4, now.getUTCDate(), 3, 0, 0, 0),
          )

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

          var inicioStr = formatUtcIso(inicioDate)
          var fimStr = formatUtcIso(fimDate)

          // Contas espelho vinculadas a este SKU
          var contaIdsDoSkuCreate = []
          try {
            var contasEspelhoCreate = $app.findRecordsByFilter(
              'plano_contas_itens',
              'origem_tipo = "insumo" && origem_id = {:sId}',
              '',
              50,
              0,
              { sId: String(skuId) },
            )
            if (contasEspelhoCreate && contasEspelhoCreate.length > 0) {
              for (var cec = 0; cec < contasEspelhoCreate.length; cec++) {
                contaIdsDoSkuCreate.push(String(contasEspelhoCreate[cec].id))
              }
            }
          } catch (errCec) {
            console.warn(
              '[lancamentos_after_create] erro ao buscar contas espelho do sku ' + skuId + ':',
              errCec,
            )
          }

          var itemFilterJanelaCreate = 'sku = {:skuId}'
          if (contaIdsDoSkuCreate.length > 0) {
            var contaCondsCreate = []
            for (var cic = 0; cic < contaIdsDoSkuCreate.length; cic++) {
              contaCondsCreate.push('conta = "' + contaIdsDoSkuCreate[cic] + '"')
            }
            itemFilterJanelaCreate = '(sku = {:skuId} || ' + contaCondsCreate.join(' || ') + ')'
          }

          // ETAPA 1: Janela de 4 meses (apenas compras com validado = true)
          var filterJanela =
            itemFilterJanelaCreate +
            ' && validado = true && data >= {:inicio} && data <= {:fim} && (valor_peso_kg > 0 || qtd > 0)'
          var paramsJanela = {
            skuId: String(skuId),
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
              '[lancamentos_after_create] Erro ao consultar lancamentos na janela 4m para o sku ' +
                skuId +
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
            for (var i = 0; i < lancamentosJanela.length; i++) {
              var rec = lancamentosJanela[i]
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

          // PRECISÃO DO CUSTO MÉDIO (Fábio, 15/11/2026).
          // Antes arredondava a 2 casas: 53,80 / 5,400 = 9,9630 virava 9,96 e
          // o valor em estoque dava R$ 53,78 em vez de R$ 53,80 (2 centavos
          // perdidos por arredondamento). O custo é guardado com 4 casas e a
          // TELA arredonda na exibição.
          if (grupoPesoValidos > 0) {
            custoCalculado =
              somaPesoTotal > 0 ? Math.round((somaPesoValor / somaPesoTotal) * 10000) / 10000 : 0
            isFallback = false
            calculou = true
          } else if (grupoQtdValidos > 0) {
            custoCalculado = somaQtd > 0 ? Math.round((somaQtdValor / somaQtd) * 10000) / 10000 : 0
            isFallback = false
            calculou = true
          }

          if (!calculou) {
            // ETAPA 2: Fallback — único lançamento mais recente com validado = true e qtd > 0 ou valor_peso_kg > 0
            var filterFallback =
              itemFilterJanelaCreate + ' && validado = true && (valor_peso_kg > 0 || qtd > 0)'
            var paramsFallback = { skuId: String(skuId) }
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
                '[lancamentos_after_create] Erro ao consultar fallback mais recente para o sku ' +
                  skuId +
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
                custoCalculado = Math.round(vPesoRec * 10000) / 10000
                isFallback = true
                calculou = true
              } else if (qRec > 0) {
                custoCalculado = Math.round((vRec / qRec) * 10000) / 10000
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
            skuRecord = $app.findRecordById('skus', String(skuId))
          } catch (errFindSku) {
            console.error(
              '[lancamentos_after_create] SKU nao encontrado id=' + skuId + ':',
              errFindSku,
            )
          }

          if (skuRecord) {
            skuRecord.set('custo', custoCalculado)
            skuRecord.set('custo_fallback', isFallback)
            $app.save(skuRecord)
          }
        } catch (errInner) {
          console.error(
            '[lancamentos_after_create] Erro ao recalcular custo do SKU ' + skuId + ':',
            errInner,
          )
        }
      }

      var produtoId =
        initialProduto ||
        (record.getString
          ? record.getString('produto')
          : record.get
            ? record.get('produto')
            : record.produto) ||
        ''
      // PORTÃO DO CUSTO MÉDIO — produto (create): mesma regra do SKU.
      if (produtoId) {
        var contaApuradoraP = null
        try {
          var contaGateP =
            (record.getString
              ? record.getString('conta')
              : record.get
                ? record.get('conta')
                : record.conta) || ''
          if (contaGateP) {
            contaApuradoraP = $app.findRecordById('plano_contas_itens', String(contaGateP))
          }
        } catch (errGateP) {
          contaApuradoraP = null
        }
        var apuraP = contaApuradoraP
          ? contaApuradoraP.getBool
            ? contaApuradoraP.getBool('apura_custo_medio')
            : Boolean(contaApuradoraP.get('apura_custo_medio'))
          : true
        if (!apuraP) {
          console.log(
            '[lancamentos_after_create] custo_compra NAO recalculado: conta ' +
              (contaApuradoraP ? contaApuradoraP.getString('codigo') : '?') +
              ' apura_custo_medio=false produto=' +
              produtoId,
          )
          produtoId = ''
        }
      }
      if (produtoId) {
        try {
          // fuso horário America/Sao_Paulo: UTC-3 — janela medida em "hoje de Brasília"
          var nowP = new Date(Date.now() - 3 * 3600 * 1000)
          var fimDateP = new Date(
            Date.UTC(
              nowP.getUTCFullYear(),
              nowP.getUTCMonth(),
              nowP.getUTCDate() + 1,
              2,
              59,
              59,
              999,
            ),
          )
          var inicioDateP = new Date(
            Date.UTC(nowP.getUTCFullYear(), nowP.getUTCMonth() - 4, nowP.getUTCDate(), 3, 0, 0, 0),
          )

          var padP = function (n, z) {
            z = z || 2
            var s = String(n)
            while (s.length < z) s = '0' + s
            return s
          }
          var formatUtcIsoP = function (d) {
            return (
              d.getUTCFullYear() +
              '-' +
              padP(d.getUTCMonth() + 1) +
              '-' +
              padP(d.getUTCDate()) +
              ' ' +
              padP(d.getUTCHours()) +
              ':' +
              padP(d.getUTCMinutes()) +
              ':' +
              padP(d.getUTCSeconds()) +
              '.' +
              padP(d.getUTCMilliseconds(), 3) +
              'Z'
            )
          }

          var inicioStrP = formatUtcIsoP(inicioDateP)
          var fimStrP = formatUtcIsoP(fimDateP)

          // ETAPA 1: Janela de 4 meses para produto (apenas compras com validado = true)
          var filterJanelaP =
            'produto = {:produtoId} && validado = true && data >= {:inicio} && data <= {:fim} && (valor_peso_kg > 0 || qtd > 0)'
          var paramsJanelaP = {
            produtoId: String(produtoId),
            inicio: inicioStrP,
            fim: fimStrP,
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
              '[lancamentos_after_create] Erro ao consultar lancamentos na janela 4m para o produto ' +
                produtoId +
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
            for (var ip = 0; ip < lancamentosJanelaP.length; ip++) {
              var recP = lancamentosJanelaP[ip]
              var vPesoKgP = Number(recP.get ? recP.get('valor_peso_kg') : recP.valor_peso_kg) || 0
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
              somaPesoTotalP > 0 ? Math.round((somaPesoValorP / somaPesoTotalP) * 10000) / 10000 : 0
            calculouP = true
          } else if (grupoQtdValidosP > 0) {
            custoCalculadoP =
              somaQtdP > 0 ? Math.round((somaQtdValorP / somaQtdP) * 10000) / 10000 : 0
            calculouP = true
          }

          if (!calculouP) {
            // ETAPA 2: Fallback — único lançamento mais recente com validado = true e qtd > 0 ou valor_peso_kg > 0
            var filterFallbackP =
              'produto = {:produtoId} && validado = true && (valor_peso_kg > 0 || qtd > 0)'
            var paramsFallbackP = { produtoId: String(produtoId) }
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
                '[lancamentos_after_create] Erro ao consultar fallback mais recente para o produto ' +
                  produtoId +
                  ':',
                errFallbackP,
              )
            }

            if (lancamentosRecentesP && lancamentosRecentesP.length > 0) {
              var maisRecenteP = lancamentosRecentesP[0]
              var vPesoRecP =
                Number(
                  maisRecenteP.get ? maisRecenteP.get('valor_peso_kg') : maisRecenteP.valor_peso_kg,
                ) || 0
              var qRecP = Number(maisRecenteP.get ? maisRecenteP.get('qtd') : maisRecenteP.qtd) || 0
              var vRecP =
                Number(maisRecenteP.get ? maisRecenteP.get('valor') : maisRecenteP.valor) || 0

              if (vPesoRecP > 0) {
                custoCalculadoP = Math.round(vPesoRecP * 10000) / 10000
                calculouP = true
              } else if (qRecP > 0) {
                custoCalculadoP = Math.round((vRecP / qRecP) * 10000) / 10000
                calculouP = true
              }
            }
          }

          if (!calculouP) {
            // ETAPA 3: Nenhum registro existe
            custoCalculadoP = 0
          }

          var produtoRecord = null
          try {
            produtoRecord = $app.findRecordById('produtos', String(produtoId))
          } catch (errFindProd) {
            console.error(
              '[lancamentos_after_create] Produto nao encontrado id=' + produtoId + ':',
              errFindProd,
            )
          }

          if (produtoRecord) {
            produtoRecord.set('custo_compra', custoCalculadoP)
            $app.save(produtoRecord)
          }
        } catch (errInnerP) {
          console.error(
            '[lancamentos_after_create] Erro ao recalcular custo_compra do Produto ' +
              produtoId +
              ':',
            errInnerP,
          )
        }
      }
    }
  } catch (err) {
    console.error('[lancamentos_after_create] Erro no onRecordAfterCreateSuccess:', err)
  }

  // ETAPA ENTRADAS DE COMPRA:
  // Só gera movimentacoes_estoque de origem nfe se o lançamento já chegar validado (validado == true)
  try {
    const record = e.record
    if (record) {
      const isValidado = record.getBool
        ? record.getBool('validado')
        : Boolean(record.get ? record.get('validado') : record.validado)

      var rawSkuId =
        initialSku ||
        (record.getString
          ? record.getString('sku')
          : record.get
            ? record.get('sku')
            : record.sku) ||
        ''
      const produtoId =
        initialProduto ||
        (record.getString
          ? record.getString('produto')
          : record.get
            ? record.get('produto')
            : record.produto) ||
        ''

      // Alinhar ao espelho da conta (regra CERBERO: conta com origem_tipo='insumo' tem precedência sobre sku gravado errado)
      var skuId = rawSkuId
      try {
        var contaIdEspCreate =
          (record.getString
            ? record.getString('conta')
            : record.get
              ? record.get('conta')
              : record.conta) || ''
        if (contaIdEspCreate) {
          var contaRecEspCreate = $app.findRecordById(
            'plano_contas_itens',
            String(contaIdEspCreate),
          )
          var origemTipoEspCreate = contaRecEspCreate
            ? contaRecEspCreate.getString('origem_tipo')
            : ''
          var origemIdEspCreate = contaRecEspCreate ? contaRecEspCreate.getString('origem_id') : ''
          if (
            origemTipoEspCreate === 'insumo' &&
            origemIdEspCreate &&
            origemIdEspCreate !== rawSkuId
          ) {
            console.log(
              '[lancamentos_after_create] item realinhado ao espelho da conta: sku_bruto=' +
                rawSkuId +
                ' sku_espelho=' +
                origemIdEspCreate,
            )
            skuId = origemIdEspCreate
          }
        }
      } catch (errEspCreate) {
        console.warn('[lancamentos_after_create] aviso ao resolver espelho da conta:', errEspCreate)
      }

      if (isValidado && (skuId || produtoId)) {
        const lancamentoId = String(record.id || (record.getString ? record.getString('id') : ''))

        // Proteção unificada contra duplicidade: checar se já existe movimentacao de estoque com origem nfe e documento = lancamentoId
        let duplicado = false
        try {
          const existentes = $app.findRecordsByFilter(
            'movimentacoes_estoque',
            'origem = "nfe" && documento = {:docId}',
            '',
            1,
            0,
            { docId: lancamentoId },
          )
          if (existentes && existentes.length > 0) {
            duplicado = true
          }
        } catch (errDup) {
          console.warn('[lancamentos_after_create] aviso ao checar duplicidade de estoque:', errDup)
        }

        if (!duplicado) {
          const qtdVal = Number(record.get ? record.get('qtd') : record.qtd) || 0

          // Resolução do item (sku ou produto) e leitura de unidades e fator de conversão
          let fatorConversaoCompra = 0
          let unidadeFinal = ''
          let itemUnidadeCompra = ''
          let itemUnidadeContagem = ''

          if (skuId) {
            try {
              const skuRecordParaUnidade = $app.findRecordById('skus', String(skuId))
              if (skuRecordParaUnidade) {
                fatorConversaoCompra =
                  Number(
                    skuRecordParaUnidade.get
                      ? skuRecordParaUnidade.get('fator_conversao_compra')
                      : skuRecordParaUnidade.fator_conversao_compra,
                  ) || 0
                itemUnidadeContagem =
                  (skuRecordParaUnidade.getString
                    ? skuRecordParaUnidade.getString('unidade_contagem')
                    : skuRecordParaUnidade.get
                      ? skuRecordParaUnidade.get('unidade_contagem')
                      : skuRecordParaUnidade.unidade_contagem) || ''
                itemUnidadeCompra =
                  (skuRecordParaUnidade.getString
                    ? skuRecordParaUnidade.getString('unidade_compra')
                    : skuRecordParaUnidade.get
                      ? skuRecordParaUnidade.get('unidade_compra')
                      : skuRecordParaUnidade.unidade_compra) || ''
                unidadeFinal = itemUnidadeContagem
              }
            } catch (errSkuUnidade) {
              console.warn(
                '[lancamentos_after_create] aviso ao obter dados do sku ' + skuId + ':',
                errSkuUnidade,
              )
            }
          } else if (produtoId) {
            try {
              const prodRecordParaUnidade = $app.findRecordById('produtos', String(produtoId))
              if (prodRecordParaUnidade) {
                fatorConversaoCompra =
                  Number(
                    prodRecordParaUnidade.get
                      ? prodRecordParaUnidade.get('fator_conversao_compra')
                      : prodRecordParaUnidade.fator_conversao_compra,
                  ) || 0
                const uCompRelId =
                  (prodRecordParaUnidade.getString
                    ? prodRecordParaUnidade.getString('unidade_compra')
                    : prodRecordParaUnidade.get
                      ? prodRecordParaUnidade.get('unidade_compra')
                      : prodRecordParaUnidade.unidade_compra) || ''
                if (uCompRelId) {
                  try {
                    const uCompRec = $app.findRecordById('unidades_medida', String(uCompRelId))
                    if (uCompRec) {
                      itemUnidadeCompra =
                        (uCompRec.getString
                          ? uCompRec.getString('sigla')
                          : uCompRec.get('sigla')) ||
                        (uCompRec.getString ? uCompRec.getString('nome') : uCompRec.get('nome')) ||
                        ''
                    }
                  } catch (_) {}
                }
              }
            } catch (errProdUnidade) {
              console.warn(
                '[lancamentos_after_create] aviso ao obter dados do produto ' + produtoId + ':',
                errProdUnidade,
              )
            }
          }

          // Resolver unidade informada no lançamento
          let lancUnidadeStr = ''
          const uLancId =
            (record.getString
              ? record.getString('unidade_medida')
              : record.get
                ? record.get('unidade_medida')
                : record.unidade_medida) || ''
          if (uLancId) {
            try {
              const uLancRec = $app.findRecordById('unidades_medida', String(uLancId))
              if (uLancRec) {
                lancUnidadeStr =
                  (uLancRec.getString ? uLancRec.getString('sigla') : uLancRec.get('sigla')) ||
                  (uLancRec.getString ? uLancRec.getString('nome') : uLancRec.get('nome')) ||
                  ''
              } else {
                lancUnidadeStr = String(uLancId)
              }
            } catch (_) {
              lancUnidadeStr = String(uLancId)
            }
          }

          // NOVA REGRA DE QUANTIDADE TOTAL:
          // quantidade do movimento = peso_total do lançamento ÷ num_parcelas do mesmo lançamento
          // num_parcelas vazio ou zero -> tratar como 1. Resultado em unidades do item.
          // O campo qtd NUNCA é usado. peso_total NUNCA vira "peso bruto" — ele É a quantidade total informada na nota.
          //
          // A UNIDADE DA LINHA MANDA (Fábio, 15/11/2026) — o número de Qtd/Peso
          // é grandeza relativa: `120` com Unid=Unid são 120 OVOS; `5,400` com
          // Unid=Kg são 5,4 kg do MESMO ovo. Quem diz qual é a coluna `Unid`.
          //
          // Se a unidade declarada na linha for DIFERENTE da unidade de consumo do
          // item, converte pelo FCCE (1 unidade de compra em unidades de consumo).
          // Se for IGUAL, não toca — é o caso dos 14 outros itens da NF 147194,
          // que já vêm do XML na grandeza final.
          //
          // Sem isso: o Ovo lançado como 120 Unid virava 120 Kg de estoque.
          const pesoTotalVal =
            Number(record.get ? record.get('peso_total') : record.peso_total) || 0
          const rawNumParcelas =
            Number(record.get ? record.get('num_parcelas') : record.num_parcelas) || 0

          // SEMÂNTICA DO peso_total (Fábio, 16/11/2026).
          //
          // REGRA ANTIGA (peso_por_parcela != true): cada parcela grava o TOTAL
          //   da linha e o movimento divide por `num_parcelas`.
          // REGRA NOVA (peso_por_parcela === true): cada parcela já grava a SUA
          //   parte — dividir de novo deixaria o estoque N vezes menor.
          //
          // O campo foi criado na migração 0422 e marca o legado como false, de
          // modo que o hook nunca depende de valor vazio.
          const pesoPorParcela = record.getBool
            ? record.getBool('peso_por_parcela')
            : Boolean(record.get ? record.get('peso_por_parcela') : record.peso_por_parcela)

          const numParcelasVal = pesoPorParcela ? 1 : rawNumParcelas > 0 ? rawNumParcelas : 1
          const itemCodigoStr = skuId ? 'sku:' + skuId : 'produto:' + produtoId

          // ---- conversão pela unidade declarada na linha ----
          const normalizaUnid = function (s) {
            return String(s || '')
              .trim()
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
          }
          let fatorUnidadeLinha = 1
          try {
            // unidade de consumo do item (destino final do estoque)
            let unidConsumoStr = ''
            if (skuId) {
              const skuU = $app.findRecordById('skus', String(skuId))
              unidConsumoStr = String(
                (skuU.getString
                  ? skuU.getString('unidade_consumo')
                  : skuU.get('unidade_consumo')) || '',
              ).trim()
              const fcceU = Number(
                (skuU.get ? skuU.get('fator_conversao_compra') : skuU.fator_conversao_compra) || 0,
              )
              // FCCE É TEXTO — NÃO CONVERTE NADA (Fábio, 17/11/2026).
              //
              // Aqui ficava a "OPÇÃO A" (15/11): o Qtd/Peso era tratado como
              // unidade de COMPRA e multiplicado pelo FCCE sempre. Foi ela que
              // fez 5 Bag-In-Box virarem 25 kg no estoque — R$ 445,00 de um
              // item comprado por R$ 89,00.
              //
              // Agora o fator NÃO toca a quantidade: entra 1:1 o que o usuário
              // digitou. `fatorUnidadeLinha` permanece 1 e o FCCE é só legenda.
              void fcceU
            } else if (produtoId) {
              const prodU = $app.findRecordById('produtos', String(produtoId))
              const unidConsumoProd = String(
                (prodU.getString
                  ? prodU.getString('unidade_consumo')
                  : prodU.get('unidade_consumo')) || '',
              ).trim()
              const fcceP = Number(
                (prodU.get ? prodU.get('fator_conversao_compra') : prodU.fator_conversao_compra) ||
                  0,
              )
              // FCCE É TEXTO — NÃO CONVERTE NADA (Fábio, 17/11/2026).
              void fcceP
              void normalizaUnid(lancUnidadeStr)
              void normalizaUnid(unidConsumoProd)
            }
          } catch (errFatorUnid) {
            console.warn(
              '[regra_quantidade_total] fator de unidade nao resolvido para ' +
                itemCodigoStr +
                ' (unidade linha="' +
                lancUnidadeStr +
                '"): ' +
                String(errFatorUnid),
            )
          }

          // GUARDA: se validado, carrega item e peso_total é vazio ou zero -> NÃO criar movimento
          if (pesoTotalVal <= 0) {
            console.log(
              '[regra_quantidade_total] bloqueio lancamento=' +
                lancamentoId +
                ' item=' +
                itemCodigoStr +
                ' motivo="peso_total vazio ou zero em lançamento validado com item"',
            )
            return e.next()
          }

          // FCCE É TEXTO — NÃO CONVERTE NADA (Fábio, 17/11/2026).
          //
          // A quantidade que entra no estoque é EXATAMENTE o Qtd/Peso digitado,
          // na unidade declarada na linha. Sem fator, sem conversão, sem
          // adivinhação de unidade de compra.
          //
          // Antes: 5 (Bag-In-Box) x FCCE 5 virava 25 kg, e o estoque recebia
          // R$ 445,00 de um item comprado por R$ 89,00.
          const quantidadeFinal = Math.round((pesoTotalVal / numParcelasVal) * 1000000) / 1000000
          void fatorUnidadeLinha
          console.log(
            '[regra_quantidade_total] lancamento=' +
              lancamentoId +
              ' item=' +
              itemCodigoStr +
              ' peso_total=' +
              pesoTotalVal +
              ' num_parcelas=' +
              numParcelasVal +
              ' quantidade=' +
              quantidadeFinal,
          )

          // Resolver filial relation
          let filialRelationId = ''
          const filialValue =
            (record.getString
              ? record.getString('filial')
              : record.get
                ? record.get('filial')
                : record.filial) || ''
          // Regra da casa: filial SEMPRE pelo id do cadastro Filiais. A busca por nome
          // que existia aqui foi removida em 17/12/2026; id inválido = sem movimento + log.
          if (filialValue) {
            try {
              const fById = $app.findRecordById('filiais', String(filialValue))
              if (fById) filialRelationId = fById.id
            } catch (_) {
              console.warn(
                '[regra_quantidade_total] filial "' +
                  String(filialValue) +
                  '" não é um id do cadastro Filiais; movimento de NF não gerado para o lançamento ' +
                  lancamentoId,
              )
            }
          }

          if (filialRelationId) {
            const dataLancamento = record.get ? record.get('data') : record.data
            const nfeNumero =
              (record.getString
                ? record.getString('documento')
                : record.get
                  ? record.get('documento')
                  : record.documento) || ''

            const movCol = $app.findCollectionByNameOrId('movimentacoes_estoque')
            const movRec = new Record(movCol)

            if (skuId) {
              movRec.set('item_tipo', 'sku')
              movRec.set('item_sku', skuId)
            } else {
              movRec.set('item_tipo', 'produto')
              movRec.set('item_produto', produtoId)
            }

            movRec.set('tipo', 'entrada')
            movRec.set('origem', 'nfe')
            movRec.set('quantidade', quantidadeFinal)
            movRec.set('unidade', unidadeFinal)
            movRec.set('filial', filialRelationId)
            movRec.set('data', dataLancamento)
            movRec.set('documento', lancamentoId)
            var obsTexto = 'Compra vinculada ao lançamento id=' + lancamentoId
            if (nfeNumero && nfeNumero !== lancamentoId) {
              obsTexto += ' (NF-e ' + nfeNumero + ')'
            }
            movRec.set('observacao', obsTexto)

            $app.save(movRec)
          } else {
            console.warn(
              '[lancamentos_after_create] filial nao mapeada para lancamento id=' +
                lancamentoId +
                ' valor=' +
                filialValue,
            )
          }
        }
      }
    }
  } catch (errMov) {
    console.error('[lancamentos_after_create] erro ao gerar movimentacao de estoque:', errMov)
  }

  e.next()
}, 'lancamentos')

onRecordAfterUpdateSuccess((e) => {
  try {
    const record = e.record
    if (record) {
      // ETAPA AUTO-LINK VIA CONTA ESPELHO N4:
      // Se validado for true e nem sku nem produto estiverem definidos, lê conta em plano_contas_itens
      var isValidadoUpdate = record.getBool
        ? record.getBool('validado')
        : Boolean(record.get ? record.get('validado') : record.validado)

      var curSkuInRecord =
        (record.getString
          ? record.getString('sku')
          : record.get
            ? record.get('sku')
            : record.sku) || ''
      var curProdInRecord =
        (record.getString
          ? record.getString('produto')
          : record.get
            ? record.get('produto')
            : record.produto) || ''

      var tipoMovUpdate =
        (record.getString
          ? record.getString('tipo_mov')
          : record.get
            ? record.get('tipo_mov')
            : record.tipo_mov) || ''

      // ============================================================
      // DESVALIDAR = ESTORNO (Fábio, 15/11/2026).
      //
      // O Fábio testou: "validei = entrou no estoque, desvalidei = saiu".
      // O caminho de SAÍDA não existia — a movimentação ficava órfã e o
      // saldo continuava contando uma compra que o usuário acabou de
      // desfazer. Diferente do DELETE, aqui o lançamento CONTINUA existindo:
      // o usuário só desmarcou a validação.
      //
      // 14/12/2026: não apagamos mais — cada movimento do lançamento recebe um ESTORNO
      // com sinal contrário e a mesma data (regra Hades "Movimento de estoque não se
      // apaga"). O hook de `movimentacoes_estoque` atualiza o espelho.
      // ============================================================
      try {
        var oldValidadoDesv = false
        if (typeof record.original === 'function' && record.original()) {
          var origDesv = record.original()
          oldValidadoDesv = origDesv.getBool
            ? origDesv.getBool('validado')
            : Boolean(origDesv.get ? origDesv.get('validado') : origDesv.validado)
        }
        if (oldValidadoDesv === true && isValidadoUpdate === false) {
          var movsDesv = $app.findRecordsByFilter(
            'movimentacoes_estoque',
            'documento = {:doc} && origem = "nfe"',
            '',
            200,
            0,
            { doc: String(record.id) },
          )
          if (movsDesv && movsDesv.length > 0) {
            for (var di = 0; di < movsDesv.length; di++) {
              try {
                var movDesvE = movsDesv[di]
                // Movimento não se apaga (regra Hades 14/12/2026): estorno com sinal, mesma data.
                var eDvT = movDesvE.getString('tipo')
                if (eDvT !== 'ajuste' && eDvT !== 'estorno') {
                  var eDvDoc = 'estorno_' + movDesvE.id
                  var eDvJa = $app.findRecordsByFilter(
                    'movimentacoes_estoque',
                    'documento = {:d} && tipo = "estorno"',
                    '',
                    1,
                    0,
                    { d: eDvDoc },
                  )
                  if (!eDvJa || eDvJa.length === 0) {
                    var eDvQ = Number(movDesvE.get('quantidade')) || 0
                    var eDvRec = new Record($app.findCollectionByNameOrId('movimentacoes_estoque'))
                    eDvRec.set('item_tipo', movDesvE.getString('item_tipo'))
                    if (movDesvE.getString('item_tipo') === 'produto') {
                      eDvRec.set('item_produto', movDesvE.getString('item_produto'))
                    } else {
                      eDvRec.set('item_sku', movDesvE.getString('item_sku'))
                    }
                    eDvRec.set('tipo', 'estorno')
                    eDvRec.set('origem', movDesvE.getString('origem') || 'nfe')
                    eDvRec.set('quantidade', eDvT === 'baixa' ? eDvQ : -eDvQ)
                    eDvRec.set('filial', movDesvE.getString('filial'))
                    eDvRec.set('data', movDesvE.get('data'))
                    eDvRec.set('unidade', movDesvE.getString('unidade'))
                    eDvRec.set('documento', eDvDoc)
                    eDvRec.set(
                      'observacao',
                      'Estorno do movimento ' +
                        movDesvE.id +
                        ' (' +
                        eDvT +
                        ' ' +
                        eDvQ +
                        '): ' +
                        'lançamento ' +
                        record.id +
                        ' desvalidado.',
                    )
                    $app.save(eDvRec)
                  }
                }
              } catch (errDelDesv) {
                console.error(
                  '[lancamentos_after_update] falha ao estornar movimentacao no desvalidar ' +
                    movsDesv[di].id +
                    ': ' +
                    String(errDelDesv),
                )
              }
            }
            console.log(
              '[lancamentos_after_update] desvalidar: ' +
                movsDesv.length +
                ' movimentacao(oes) estornada(s) lancamento=' +
                record.id,
            )
          }
        }
      } catch (errDesv) {
        console.warn('[lancamentos_after_update] erro ao tratar desvalidacao: ' + String(errDesv))
      }

      if (isValidadoUpdate && !curSkuInRecord && !curProdInRecord) {
        var lancIdUpdate = String(record.id || '')
        var contaIdUpdate =
          (record.getString
            ? record.getString('conta')
            : record.get
              ? record.get('conta')
              : record.conta) || ''
        var descLancUpdate = String(
          (record.getString
            ? record.getString('descricao')
            : record.get
              ? record.get('descricao')
              : record.descricao) || '',
        )
        var pesoTotalUpdate = Number(record.get ? record.get('peso_total') : record.peso_total) || 0

        var normalizarTextoUp = function (s) {
          return String(s || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/\s+/g, ' ')
            .trim()
        }

        var escapeRegexUp = function (s) {
          return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        }

        var contemPalavrasInteirasUp = function (texto, termo) {
          if (!texto || !termo) return false
          var pattern = '(?:^|[^a-z0-9])' + escapeRegexUp(termo) + '(?=[^a-z0-9]|$)'
          var rx = new RegExp(pattern)
          return rx.test(texto)
        }

        var isUnidadeDePesoUp = function (itemTipo, itemRec) {
          try {
            if (!itemRec) return false
            if (itemTipo === 'sku') {
              var sigla = String(
                (itemRec.getString
                  ? itemRec.getString('unidade_contagem')
                  : itemRec.get
                    ? itemRec.get('unidade_contagem')
                    : itemRec.unidade_contagem) ||
                  (itemRec.getString
                    ? itemRec.getString('unidade_compra')
                    : itemRec.get
                      ? itemRec.get('unidade_compra')
                      : itemRec.unidade_compra) ||
                  '',
              )
                .trim()
                .toLowerCase()
              if (
                sigla === 'kg' ||
                sigla === 'g' ||
                sigla === 'kilo' ||
                sigla === 'quilo' ||
                sigla === 'quilograma' ||
                sigla === 'grama'
              ) {
                return true
              }
              try {
                var uFound = $app.findRecordsByFilter(
                  'unidades_medida',
                  'ativo = true && (sigla = {:s} || nome = {:s})',
                  '',
                  1,
                  0,
                  { s: sigla },
                )
                if (uFound && uFound.length > 0) {
                  var tipoU = String(
                    (uFound[0].getString ? uFound[0].getString('tipo') : uFound[0].get('tipo')) ||
                      '',
                  ).toLowerCase()
                  if (tipoU === 'peso') return true
                }
              } catch (_) {}
              return false
            } else if (itemTipo === 'produto') {
              var uCompId = String(
                (itemRec.getString
                  ? itemRec.getString('unidade_compra')
                  : itemRec.get
                    ? itemRec.get('unidade_compra')
                    : itemRec.unidade_compra) || '',
              ).trim()
              if (!uCompId) return false
              try {
                var uRec = $app.findRecordById('unidades_medida', uCompId)
                if (uRec) {
                  var uTipo = String(
                    (uRec.getString ? uRec.getString('tipo') : uRec.get('tipo')) || '',
                  ).toLowerCase()
                  var uSigla = String(
                    (uRec.getString ? uRec.getString('sigla') : uRec.get('sigla')) || '',
                  ).toLowerCase()
                  var uNome = String(
                    (uRec.getString ? uRec.getString('nome') : uRec.get('nome')) || '',
                  ).toLowerCase()
                  if (
                    uTipo === 'peso' ||
                    uSigla === 'kg' ||
                    uSigla === 'g' ||
                    uNome === 'kilo' ||
                    uNome === 'quilo'
                  ) {
                    return true
                  }
                }
              } catch (_) {}
              return false
            }
          } catch (_) {}
          return false
        }

        var vincularCampoUp = ''
        var oIdUpdate = ''
        var tipoMatchUp = ''
        var motivoFalhaUp = ''
        var itemEscolhidoRecUp = null

        if (!contaIdUpdate) {
          motivoFalhaUp = 'Lançamento sem conta informada'
          console.log(
            '[auto_link_compra] lancamento=' +
              lancIdUpdate +
              ' conta=vazia' +
              ' match=nenhum' +
              ' item=nenhum' +
              ' motivo="' +
              motivoFalhaUp +
              '"',
          )
        } else {
          try {
            var contaRecUpdate = $app.findRecordById('plano_contas_itens', String(contaIdUpdate))
            if (!contaRecUpdate) {
              motivoFalhaUp = 'Conta ' + contaIdUpdate + ' não encontrada em plano_contas_itens'
              console.log(
                '[auto_link_compra] lancamento=' +
                  lancIdUpdate +
                  ' conta=' +
                  contaIdUpdate +
                  ' match=nenhum' +
                  ' item=nenhum' +
                  ' motivo="' +
                  motivoFalhaUp +
                  '"',
              )
            } else {
              var oTipoUpdate =
                (contaRecUpdate.getString
                  ? contaRecUpdate.getString('origem_tipo')
                  : contaRecUpdate.get
                    ? contaRecUpdate.get('origem_tipo')
                    : contaRecUpdate.origem_tipo) || ''
              var oIdOrigUp = String(
                (contaRecUpdate.getString
                  ? contaRecUpdate.getString('origem_id')
                  : contaRecUpdate.get
                    ? contaRecUpdate.get('origem_id')
                    : contaRecUpdate.origem_id) || '',
              ).trim()

              // CAMINHO 1: Espelho direto
              if (oTipoUpdate === 'insumo' && oIdOrigUp) {
                try {
                  var skuEspelhoUp = $app.findRecordById('skus', oIdOrigUp)
                  if (skuEspelhoUp) {
                    var skuAtivoUp = skuEspelhoUp.getBool
                      ? skuEspelhoUp.getBool('ativo')
                      : Boolean(skuEspelhoUp.get ? skuEspelhoUp.get('ativo') : skuEspelhoUp.ativo)
                    if (skuAtivoUp) {
                      vincularCampoUp = 'sku'
                      oIdUpdate = oIdOrigUp
                      tipoMatchUp = 'espelho direto'
                      itemEscolhidoRecUp = skuEspelhoUp
                      console.log(
                        '[auto_link_espelho] lancamento=' +
                          lancIdUpdate +
                          ' conta_codigo=' +
                          (contaRecUpdate.getString
                            ? contaRecUpdate.getString('codigo')
                            : (contaRecUpdate.get
                                ? contaRecUpdate.get('codigo')
                                : contaRecUpdate.codigo) || '') +
                          ' item_resolvido=' +
                          oIdOrigUp +
                          ' tipo_mov=' +
                          tipoMovUpdate,
                      )
                    } else {
                      motivoFalhaUp = 'SKU do espelho direto está inativo (id=' + oIdOrigUp + ')'
                    }
                  } else {
                    motivoFalhaUp = 'SKU do espelho direto não encontrado (id=' + oIdOrigUp + ')'
                  }
                } catch (errEspSkuUp) {
                  motivoFalhaUp = 'Erro ao buscar SKU do espelho direto: ' + errEspSkuUp
                }
              } else if (oTipoUpdate === 'produto' && oIdOrigUp) {
                try {
                  var prodEspelhoUp = $app.findRecordById('produtos', oIdOrigUp)
                  if (prodEspelhoUp) {
                    var prodAtivoUp = prodEspelhoUp.getBool
                      ? prodEspelhoUp.getBool('ativo')
                      : Boolean(
                          prodEspelhoUp.get ? prodEspelhoUp.get('ativo') : prodEspelhoUp.ativo,
                        )
                    if (prodAtivoUp) {
                      vincularCampoUp = 'produto'
                      oIdUpdate = oIdOrigUp
                      tipoMatchUp = 'espelho direto'
                      itemEscolhidoRecUp = prodEspelhoUp
                      console.log(
                        '[auto_link_espelho] lancamento=' +
                          lancIdUpdate +
                          ' conta_codigo=' +
                          (contaRecUpdate.getString
                            ? contaRecUpdate.getString('codigo')
                            : (contaRecUpdate.get
                                ? contaRecUpdate.get('codigo')
                                : contaRecUpdate.codigo) || '') +
                          ' item_resolvido=' +
                          oIdOrigUp +
                          ' tipo_mov=' +
                          tipoMovUpdate,
                      )
                    } else {
                      motivoFalhaUp =
                        'Produto do espelho direto está inativo (id=' + oIdOrigUp + ')'
                    }
                  } else {
                    motivoFalhaUp =
                      'Produto do espelho direto não encontrado (id=' + oIdOrigUp + ')'
                  }
                } catch (errEspProdUp) {
                  motivoFalhaUp = 'Erro ao buscar Produto do espelho direto: ' + errEspProdUp
                }
              }

              // CAMINHO 2: Match exato por nome nas contas N3 sem origem
              if (!vincularCampoUp && !oTipoUpdate && !oIdOrigUp) {
                var cNomeCleanUp = String(
                  (contaRecUpdate.getString
                    ? contaRecUpdate.getString('nome')
                    : contaRecUpdate.get
                      ? contaRecUpdate.get('nome')
                      : contaRecUpdate.nome) || '',
                )
                  .replace(/\s*\((Insumo|Produto)\)$/i, '')
                  .trim()
                  .toLowerCase()

                try {
                  var skusUnderContaUp = $app.findRecordsByFilter(
                    'skus',
                    'plano_conta_pai = {:cPai} && ativo = true',
                    'created',
                    0,
                    0,
                    { cPai: String(contaRecUpdate.id) },
                  )
                  if (skusUnderContaUp && skusUnderContaUp.length > 0) {
                    for (var skIUp = 0; skIUp < skusUnderContaUp.length; skIUp++) {
                      var skNomeUp = String(
                        (skusUnderContaUp[skIUp].getString
                          ? skusUnderContaUp[skIUp].getString('item')
                          : skusUnderContaUp[skIUp].get
                            ? skusUnderContaUp[skIUp].get('item')
                            : '') ||
                          (skusUnderContaUp[skIUp].getString
                            ? skusUnderContaUp[skIUp].getString('nome')
                            : skusUnderContaUp[skIUp].get
                              ? skusUnderContaUp[skIUp].get('nome')
                              : '') ||
                          '',
                      )
                        .trim()
                        .toLowerCase()
                      if (skNomeUp === cNomeCleanUp) {
                        vincularCampoUp = 'sku'
                        oIdUpdate = String(skusUnderContaUp[skIUp].id)
                        tipoMatchUp = 'nome exato'
                        itemEscolhidoRecUp = skusUnderContaUp[skIUp]
                        break
                      }
                    }
                  }
                } catch (errMatchNomeSkuUp) {
                  console.warn(
                    '[auto_link_compra] aviso ao buscar skus sob conta para nome exato:',
                    errMatchNomeSkuUp,
                  )
                }

                if (!vincularCampoUp) {
                  try {
                    var prodsUnderContaUp = $app.findRecordsByFilter(
                      'produtos',
                      'plano_conta_pai = {:cPai} && ativo = true',
                      'created',
                      0,
                      0,
                      { cPai: String(contaRecUpdate.id) },
                    )
                    if (prodsUnderContaUp && prodsUnderContaUp.length > 0) {
                      for (var prIUp = 0; prIUp < prodsUnderContaUp.length; prIUp++) {
                        var prNomeUp = String(
                          (prodsUnderContaUp[prIUp].getString
                            ? prodsUnderContaUp[prIUp].getString('nome')
                            : prodsUnderContaUp[prIUp].get
                              ? prodsUnderContaUp[prIUp].get('nome')
                              : '') || '',
                        )
                          .trim()
                          .toLowerCase()
                        if (prNomeUp === cNomeCleanUp) {
                          vincularCampoUp = 'produto'
                          oIdUpdate = String(prodsUnderContaUp[prIUp].id)
                          tipoMatchUp = 'nome exato'
                          itemEscolhidoRecUp = prodsUnderContaUp[prIUp]
                          break
                        }
                      }
                    }
                  } catch (errMatchNomeProdUp) {
                    console.warn(
                      '[auto_link_compra] aviso ao buscar produtos sob conta para nome exato:',
                      errMatchNomeProdUp,
                    )
                  }
                }
              }

              // CAMINHO 3: Match por descrição da compra (antes de desistir)
              if (!vincularCampoUp && descLancUpdate.trim()) {
                var descNormUp = normalizarTextoUp(descLancUpdate)
                var skuMatchesContaUp = []
                var prodMatchesContaUp = []

                try {
                  var skusDaContaUp = $app.findRecordsByFilter(
                    'skus',
                    'plano_conta_pai = {:cPai} && ativo = true',
                    'created',
                    0,
                    0,
                    { cPai: String(contaRecUpdate.id) },
                  )
                  if (skusDaContaUp && skusDaContaUp.length > 0) {
                    for (var sdcIUp = 0; sdcIUp < skusDaContaUp.length; sdcIUp++) {
                      var recSkuContaUp = skusDaContaUp[sdcIUp]
                      var nomeSkuContaUp = String(
                        (recSkuContaUp.getString
                          ? recSkuContaUp.getString('item')
                          : recSkuContaUp.get
                            ? recSkuContaUp.get('item')
                            : '') ||
                          (recSkuContaUp.getString
                            ? recSkuContaUp.getString('nome')
                            : recSkuContaUp.get
                              ? recSkuContaUp.get('nome')
                              : '') ||
                          '',
                      )
                      var nomeNormSkuContaUp = normalizarTextoUp(nomeSkuContaUp)
                      if (
                        nomeNormSkuContaUp &&
                        contemPalavrasInteirasUp(descNormUp, nomeNormSkuContaUp)
                      ) {
                        skuMatchesContaUp.push(recSkuContaUp)
                      }
                    }
                  }
                } catch (errDescSkuContaUp) {
                  console.warn(
                    '[auto_link_compra] aviso ao buscar skus da conta por descricao:',
                    errDescSkuContaUp,
                  )
                }

                if (skuMatchesContaUp.length === 1) {
                  vincularCampoUp = 'sku'
                  oIdUpdate = String(skuMatchesContaUp[0].id)
                  tipoMatchUp = 'descricao'
                  itemEscolhidoRecUp = skuMatchesContaUp[0]
                } else if (skuMatchesContaUp.length > 1) {
                  motivoFalhaUp =
                    'Ambiguidade por descrição: ' +
                    skuMatchesContaUp.length +
                    ' SKUs da conta casaram com "' +
                    descLancUpdate +
                    '"'
                } else {
                  // Nenhum SKU da conta casou por descrição. Tentar Produtos da conta
                  try {
                    var prodsDaContaUp = $app.findRecordsByFilter(
                      'produtos',
                      'plano_conta_pai = {:cPai} && ativo = true',
                      'created',
                      0,
                      0,
                      { cPai: String(contaRecUpdate.id) },
                    )
                    if (prodsDaContaUp && prodsDaContaUp.length > 0) {
                      for (var pdcIUp = 0; pdcIUp < prodsDaContaUp.length; pdcIUp++) {
                        var recProdContaUp = prodsDaContaUp[pdcIUp]
                        var nomeProdContaUp = String(
                          (recProdContaUp.getString
                            ? recProdContaUp.getString('nome')
                            : recProdContaUp.get
                              ? recProdContaUp.get('nome')
                              : '') || '',
                        )
                        var nomeNormProdContaUp = normalizarTextoUp(nomeProdContaUp)
                        if (
                          nomeNormProdContaUp &&
                          contemPalavrasInteirasUp(descNormUp, nomeNormProdContaUp)
                        ) {
                          prodMatchesContaUp.push(recProdContaUp)
                        }
                      }
                    }
                  } catch (errDescProdContaUp) {
                    console.warn(
                      '[auto_link_compra] aviso ao buscar produtos da conta por descricao:',
                      errDescProdContaUp,
                    )
                  }

                  if (prodMatchesContaUp.length === 1) {
                    vincularCampoUp = 'produto'
                    oIdUpdate = String(prodMatchesContaUp[0].id)
                    tipoMatchUp = 'descricao'
                    itemEscolhidoRecUp = prodMatchesContaUp[0]
                  } else if (prodMatchesContaUp.length > 1) {
                    motivoFalhaUp =
                      'Ambiguidade por descrição: ' +
                      prodMatchesContaUp.length +
                      ' Produtos da conta casaram com "' +
                      descLancUpdate +
                      '"'
                  } else {
                    // Fallback geral entre todos os SKUs ativos do sistema
                    var skuMatchesGeralUp = []
                    try {
                      var allActiveSkusUp = $app.findRecordsByFilter(
                        'skus',
                        'ativo = true',
                        'created',
                        0,
                        0,
                      )
                      if (allActiveSkusUp && allActiveSkusUp.length > 0) {
                        for (var aSkIUp = 0; aSkIUp < allActiveSkusUp.length; aSkIUp++) {
                          var recSkGeralUp = allActiveSkusUp[aSkIUp]
                          var nomeSkGeralUp = String(
                            (recSkGeralUp.getString
                              ? recSkGeralUp.getString('item')
                              : recSkGeralUp.get
                                ? recSkGeralUp.get('item')
                                : '') ||
                              (recSkGeralUp.getString
                                ? recSkGeralUp.getString('nome')
                                : recSkGeralUp.get
                                  ? recSkGeralUp.get('nome')
                                  : '') ||
                              '',
                          )
                          var nomeNormSkGeralUp = normalizarTextoUp(nomeSkGeralUp)
                          if (
                            nomeNormSkGeralUp &&
                            contemPalavrasInteirasUp(descNormUp, nomeNormSkGeralUp)
                          ) {
                            skuMatchesGeralUp.push(recSkGeralUp)
                          }
                        }
                      }
                    } catch (errAllSkusUp) {
                      console.warn(
                        '[auto_link_compra] aviso ao buscar skus gerais por descricao:',
                        errAllSkusUp,
                      )
                    }

                    if (skuMatchesGeralUp.length === 1) {
                      vincularCampoUp = 'sku'
                      oIdUpdate = String(skuMatchesGeralUp[0].id)
                      tipoMatchUp = 'descricao'
                      itemEscolhidoRecUp = skuMatchesGeralUp[0]
                    } else if (skuMatchesGeralUp.length > 1) {
                      motivoFalhaUp =
                        'Ambiguidade por descrição: ' +
                        skuMatchesGeralUp.length +
                        ' SKUs ativos casaram com "' +
                        descLancUpdate +
                        '"'
                    } else {
                      // Tentar Produtos ativos gerais
                      var prodMatchesGeralUp = []
                      try {
                        var allActiveProdsUp = $app.findRecordsByFilter(
                          'produtos',
                          'ativo = true',
                          'created',
                          0,
                          0,
                        )
                        if (allActiveProdsUp && allActiveProdsUp.length > 0) {
                          for (var aPrIUp = 0; aPrIUp < allActiveProdsUp.length; aPrIUp++) {
                            var recPrGeralUp = allActiveProdsUp[aPrIUp]
                            var nomePrGeralUp = String(
                              (recPrGeralUp.getString
                                ? recPrGeralUp.getString('nome')
                                : recPrGeralUp.get
                                  ? recPrGeralUp.get('nome')
                                  : '') || '',
                            )
                            var nomeNormPrGeralUp = normalizarTextoUp(nomePrGeralUp)
                            if (
                              nomeNormPrGeralUp &&
                              contemPalavrasInteirasUp(descNormUp, nomeNormPrGeralUp)
                            ) {
                              prodMatchesGeralUp.push(recPrGeralUp)
                            }
                          }
                        }
                      } catch (errAllProdsUp) {
                        console.warn(
                          '[auto_link_compra] aviso ao buscar produtos gerais por descricao:',
                          errAllProdsUp,
                        )
                      }

                      if (prodMatchesGeralUp.length === 1) {
                        vincularCampoUp = 'produto'
                        oIdUpdate = String(prodMatchesGeralUp[0].id)
                        tipoMatchUp = 'descricao'
                        itemEscolhidoRecUp = prodMatchesGeralUp[0]
                      } else if (prodMatchesGeralUp.length > 1) {
                        motivoFalhaUp =
                          'Ambiguidade por descrição: ' +
                          prodMatchesGeralUp.length +
                          ' Produtos ativos casaram com "' +
                          descLancUpdate +
                          '"'
                      }
                    }
                  }
                }
              }

              // Item de unidade de contagem (não-peso) com peso_total preenchido é
              // dado normal de negócio: o vínculo é mantido e a quantidade da
              // movimentação é o número de peso_total; a interpretação da unidade
              // (peso ou contagem) pertence ao cadastro do item.
              if (vincularCampoUp && itemEscolhidoRecUp && pesoTotalUpdate > 0) {
                var ehPesoUp = isUnidadeDePesoUp(vincularCampoUp, itemEscolhidoRecUp)
                if (!ehPesoUp) {
                  console.log(
                    '[auto_link_unidade_contagem_update] lancamento=' +
                      lancIdUpdate +
                      ' item=' +
                      oIdUpdate +
                      ' peso_total=' +
                      pesoTotalUpdate +
                      ' — unidade do item não é de peso, vínculo mantido: a quantidade da movimentação é o número de peso_total e a interpretação da unidade pertence ao cadastro do item',
                  )
                }
              }

              if (vincularCampoUp && oIdUpdate) {
                // Guarda contra reentrada: reler o registro fresco do banco
                var freshRecUp = $app.findRecordById('lancamentos', lancIdUpdate)
                var freshSku =
                  (freshRecUp.getString
                    ? freshRecUp.getString('sku')
                    : freshRecUp.get
                      ? freshRecUp.get('sku')
                      : freshRecUp.sku) || ''
                var freshProd =
                  (freshRecUp.getString
                    ? freshRecUp.getString('produto')
                    : freshRecUp.get
                      ? freshRecUp.get('produto')
                      : freshRecUp.produto) || ''

                // Se já estiver vinculado, sai sem reescrever
                if (!freshSku && !freshProd) {
                  freshRecUp.set(vincularCampoUp, oIdUpdate)
                  $app.save(freshRecUp)
                  console.log(
                    '[auto_link_compra] lancamento=' +
                      lancIdUpdate +
                      ' conta=' +
                      contaIdUpdate +
                      ' match="' +
                      tipoMatchUp +
                      '" item=' +
                      vincularCampoUp +
                      ':' +
                      oIdUpdate,
                  )
                  // Ao salvar freshRecUp, o hook onRecordAfterUpdateSuccess reentrará
                  // e o freshSku/freshProd já estará preenchido, executando o recálculo e estoque.
                  return e.next()
                } else {
                  console.log(
                    '[auto_link_compra] lancamento=' +
                      lancIdUpdate +
                      ' conta=' +
                      contaIdUpdate +
                      ' match=ignorado item=ja_vinculado motivo="Registro já possuía vínculo fresco"',
                  )
                }
              } else {
                if (!motivoFalhaUp) {
                  motivoFalhaUp = 'Nenhum item compatível encontrado para a conta ou descrição'
                }
                console.log(
                  '[auto_link_compra] lancamento=' +
                    lancIdUpdate +
                    ' conta=' +
                    contaIdUpdate +
                    ' match=nenhum item=nenhum motivo="' +
                    motivoFalhaUp +
                    '"',
                )
              }
            }
          } catch (errAutoLinkUpdate) {
            console.error(
              '[auto_link_compra] lancamento=' +
                lancIdUpdate +
                ' conta=' +
                contaIdUpdate +
                ' match=erro item=nenhum motivo="Erro no auto-link: ' +
                errAutoLinkUpdate +
                '"',
            )
          }
        }
      }

      var rawNewSku =
        (record.getString
          ? record.getString('sku')
          : record.get
            ? record.get('sku')
            : record.sku) || ''

      // Alinhar ao espelho da conta se sku vier vazio ou apontar para outro item
      var newSku = rawNewSku
      try {
        var contaIdUpCusto =
          (record.getString
            ? record.getString('conta')
            : record.get
              ? record.get('conta')
              : record.conta) || ''
        if (contaIdUpCusto) {
          var contaRecUpCusto = $app.findRecordById('plano_contas_itens', String(contaIdUpCusto))
          var oTipoUpCusto = contaRecUpCusto ? contaRecUpCusto.getString('origem_tipo') : ''
          var oIdUpCusto = contaRecUpCusto ? contaRecUpCusto.getString('origem_id') : ''
          if (oTipoUpCusto === 'insumo' && oIdUpCusto) {
            newSku = oIdUpCusto
          }
        }
      } catch (errEspCusto) {
        console.warn(
          '[lancamentos_after_update] aviso ao resolver espelho para custo:',
          errEspCusto,
        )
      }

      let oldSku = ''
      let oldValidado = false
      let newValidado = isValidadoUpdate
      let validadoMudou = false
      let valorMudou = false
      let qtdMudou = false
      let dataMudou = false
      let pesoTotalMudou = false
      let valorPesoKgMudou = false

      try {
        if (typeof record.original === 'function' && record.original()) {
          const orig = record.original()
          oldSku =
            (orig.getString ? orig.getString('sku') : orig.get ? orig.get('sku') : orig.sku) || ''

          oldValidado = orig.getBool
            ? orig.getBool('validado')
            : Boolean(orig.get ? orig.get('validado') : orig.validado)
          validadoMudou = oldValidado !== newValidado

          const oldValor = Number(orig.get ? orig.get('valor') : orig.valor) || 0
          const newValor = Number(record.get ? record.get('valor') : record.valor) || 0
          valorMudou = oldValor !== newValor

          const oldQtd = Number(orig.get ? orig.get('qtd') : orig.qtd) || 0
          const newQtd = Number(record.get ? record.get('qtd') : record.qtd) || 0
          qtdMudou = oldQtd !== newQtd

          const oldPesoTotal = Number(orig.get ? orig.get('peso_total') : orig.peso_total) || 0
          const newPesoTotal =
            Number(record.get ? record.get('peso_total') : record.peso_total) || 0
          pesoTotalMudou = oldPesoTotal !== newPesoTotal

          const oldValorPesoKg =
            Number(orig.get ? orig.get('valor_peso_kg') : orig.valor_peso_kg) || 0
          const newValorPesoKg =
            Number(record.get ? record.get('valor_peso_kg') : record.valor_peso_kg) || 0
          valorPesoKgMudou = oldValorPesoKg !== newValorPesoKg

          const oldData = String(
            orig.getString ? orig.getString('data') : orig.get ? orig.get('data') : orig.data || '',
          ).trim()
          const newData = String(
            record.getString
              ? record.getString('data')
              : record.get
                ? record.get('data')
                : record.data || '',
          ).trim()
          dataMudou = oldData !== newData
        }
      } catch (origErr) {
        console.warn('[lancamentos_after_update] Falha ao ler record.original():', origErr)
      }

      const skuMudou = newSku !== oldSku
      const deveRecalcular =
        skuMudou ||
        validadoMudou ||
        valorMudou ||
        qtdMudou ||
        dataMudou ||
        pesoTotalMudou ||
        valorPesoKgMudou

      if (deveRecalcular) {
        const skusParaRecalcular = []
        if (skuMudou) {
          if (oldSku) skusParaRecalcular.push(oldSku)
          if (newSku) skusParaRecalcular.push(newSku)
        } else if (newSku) {
          skusParaRecalcular.push(newSku)
        }

        // PORTÃO DO CUSTO MÉDIO (13/11/2026) — update.
        // Mesma regra do create: conta com apura_custo_medio=false não recalcula
        // custo do item. Conta ausente/inválida segue processando.
        var apuraUpd = true
        var contaCodUpd = '?'
        try {
          var contaGateUpd =
            (record.getString
              ? record.getString('conta')
              : record.get
                ? record.get('conta')
                : record.conta) || ''
          if (contaGateUpd) {
            var contaRecGateUpd = $app.findRecordById('plano_contas_itens', String(contaGateUpd))
            if (contaRecGateUpd) {
              apuraUpd = contaRecGateUpd.getBool
                ? contaRecGateUpd.getBool('apura_custo_medio')
                : Boolean(contaRecGateUpd.get('apura_custo_medio'))
              contaCodUpd = contaRecGateUpd.getString('codigo')
            }
          }
        } catch (errGateUpd) {
          apuraUpd = true
        }
        if (!apuraUpd) {
          console.log(
            '[lancamentos_after_update] custo NAO recalculado: conta ' +
              contaCodUpd +
              ' apura_custo_medio=false',
          )
          skusParaRecalcular.length = 0
        }

        for (var sIdx = 0; sIdx < skusParaRecalcular.length; sIdx++) {
          var skuId = skusParaRecalcular[sIdx]
          try {
            // fuso horário America/Sao_Paulo: UTC-3 — janela medida em "hoje de Brasília"
            var now = new Date(Date.now() - 3 * 3600 * 1000)
            var fimDate = new Date(
              Date.UTC(
                now.getUTCFullYear(),
                now.getUTCMonth(),
                now.getUTCDate() + 1,
                2,
                59,
                59,
                999,
              ),
            )
            var inicioDate = new Date(
              Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 4, now.getUTCDate(), 3, 0, 0, 0),
            )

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

            var inicioStr = formatUtcIso(inicioDate)
            var fimStr = formatUtcIso(fimDate)

            // Contas espelho vinculadas a este SKU
            var contaIdsDoSku = []
            try {
              var contasEspelho = $app.findRecordsByFilter(
                'plano_contas_itens',
                'origem_tipo = "insumo" && origem_id = {:sId}',
                '',
                50,
                0,
                { sId: String(skuId) },
              )
              if (contasEspelho && contasEspelho.length > 0) {
                for (var ce = 0; ce < contasEspelho.length; ce++) {
                  contaIdsDoSku.push(String(contasEspelho[ce].id))
                }
              }
            } catch (errCe) {
              console.warn(
                '[lancamentos_after_update] erro ao buscar contas espelho do sku ' + skuId + ':',
                errCe,
              )
            }

            var itemFilterJanela = 'sku = {:skuId}'
            if (contaIdsDoSku.length > 0) {
              var contaConds = []
              for (var ci = 0; ci < contaIdsDoSku.length; ci++) {
                contaConds.push('conta = "' + contaIdsDoSku[ci] + '"')
              }
              itemFilterJanela = '(sku = {:skuId} || ' + contaConds.join(' || ') + ')'
            }

            // ETAPA 1: Janela de 4 meses (apenas compras com validado = true)
            var filterJanela =
              itemFilterJanela +
              ' && validado = true && data >= {:inicio} && data <= {:fim} && (valor_peso_kg > 0 || qtd > 0)'
            var paramsJanela = {
              skuId: String(skuId),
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
                '[lancamentos_after_update] Erro ao consultar lancamentos na janela 4m para o sku ' +
                  skuId +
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
              for (var i = 0; i < lancamentosJanela.length; i++) {
                var rec = lancamentosJanela[i]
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
                somaPesoTotal > 0 ? Math.round((somaPesoValor / somaPesoTotal) * 10000) / 10000 : 0
              isFallback = false
              calculou = true
            } else if (grupoQtdValidos > 0) {
              custoCalculado =
                somaQtd > 0 ? Math.round((somaQtdValor / somaQtd) * 10000) / 10000 : 0
              isFallback = false
              calculou = true
            }

            if (!calculou) {
              // ETAPA 2: Fallback — único lançamento mais recente com validado = true e qtd > 0 ou valor_peso_kg > 0
              var filterFallback =
                itemFilterJanela + ' && validado = true && (valor_peso_kg > 0 || qtd > 0)'
              var paramsFallback = { skuId: String(skuId) }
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
                  '[lancamentos_after_update] Erro ao consultar fallback mais recente para o sku ' +
                    skuId +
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
                var vRec =
                  Number(maisRecente.get ? maisRecente.get('valor') : maisRecente.valor) || 0

                if (vPesoRec > 0) {
                  custoCalculado = Math.round(vPesoRec * 10000) / 10000
                  isFallback = true
                  calculou = true
                } else if (qRec > 0) {
                  custoCalculado = Math.round((vRec / qRec) * 10000) / 10000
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
              skuRecord = $app.findRecordById('skus', String(skuId))
            } catch (errFindSku) {
              console.error(
                '[lancamentos_after_update] SKU nao encontrado id=' + skuId + ':',
                errFindSku,
              )
            }

            if (skuRecord) {
              skuRecord.set('custo', custoCalculado)
              skuRecord.set('custo_fallback', isFallback)
              $app.save(skuRecord)
            }
          } catch (errInner) {
            console.error(
              '[lancamentos_after_update] Erro ao recalcular custo do SKU ' + skuId + ':',
              errInner,
            )
          }
        }
      }

      // Recalcular produtos vinculados se produto, validado ou valores mudaram
      const newProduto =
        (record.getString
          ? record.getString('produto')
          : record.get
            ? record.get('produto')
            : record.produto) || ''

      let oldProduto = ''
      try {
        if (typeof record.original === 'function' && record.original()) {
          const origP = record.original()
          oldProduto =
            (origP.getString
              ? origP.getString('produto')
              : origP.get
                ? origP.get('produto')
                : origP.produto) || ''
        }
      } catch (origErrP) {
        console.warn(
          '[lancamentos_after_update] Falha ao ler record.original() para produto:',
          origErrP,
        )
      }

      const produtoMudou = newProduto !== oldProduto
      const deveRecalcularProduto =
        produtoMudou ||
        validadoMudou ||
        valorMudou ||
        qtdMudou ||
        dataMudou ||
        pesoTotalMudou ||
        valorPesoKgMudou

      if (deveRecalcularProduto) {
        const produtosParaRecalcular = []
        if (produtoMudou) {
          if (oldProduto) produtosParaRecalcular.push(oldProduto)
          if (newProduto) produtosParaRecalcular.push(newProduto)
        } else if (newProduto) {
          produtosParaRecalcular.push(newProduto)
        }

        // PORTÃO DO CUSTO MÉDIO — produto (update): mesma regra.
        var apuraPUpd = true
        var contaCodPUpd = '?'
        try {
          var contaGatePUpd =
            (record.getString
              ? record.getString('conta')
              : record.get
                ? record.get('conta')
                : record.conta) || ''
          if (contaGatePUpd) {
            var contaRecGatePUpd = $app.findRecordById('plano_contas_itens', String(contaGatePUpd))
            if (contaRecGatePUpd) {
              apuraPUpd = contaRecGatePUpd.getBool
                ? contaRecGatePUpd.getBool('apura_custo_medio')
                : Boolean(contaRecGatePUpd.get('apura_custo_medio'))
              contaCodPUpd = contaRecGatePUpd.getString('codigo')
            }
          }
        } catch (errGatePUpd) {
          apuraPUpd = true
        }
        if (!apuraPUpd) {
          console.log(
            '[lancamentos_after_update] custo_compra NAO recalculado: conta ' +
              contaCodPUpd +
              ' apura_custo_medio=false',
          )
          produtosParaRecalcular.length = 0
        }

        for (var pIdx = 0; pIdx < produtosParaRecalcular.length; pIdx++) {
          var prodId = produtosParaRecalcular[pIdx]
          try {
            // fuso horário America/Sao_Paulo: UTC-3 — datas de "hoje" medidas em Brasília
            var nowP2 = new Date(Date.now() - 3 * 3600 * 1000)
            var fimDateP2 = new Date(
              Date.UTC(
                nowP2.getUTCFullYear(),
                nowP2.getUTCMonth(),
                nowP2.getUTCDate(),
                23,
                59,
                59,
                999,
              ),
            )
            var inicioDateP2 = new Date(
              Date.UTC(
                nowP2.getUTCFullYear(),
                nowP2.getUTCMonth() - 4,
                nowP2.getUTCDate(),
                0,
                0,
                0,
                0,
              ),
            )

            var padP2 = function (n, z) {
              z = z || 2
              var s = String(n)
              while (s.length < z) s = '0' + s
              return s
            }
            var formatUtcIsoP2 = function (d) {
              return (
                d.getUTCFullYear() +
                '-' +
                padP2(d.getUTCMonth() + 1) +
                '-' +
                padP2(d.getUTCDate()) +
                ' ' +
                padP2(d.getUTCHours()) +
                ':' +
                padP2(d.getUTCMinutes()) +
                ':' +
                padP2(d.getUTCSeconds()) +
                '.' +
                padP2(d.getUTCMilliseconds(), 3) +
                'Z'
              )
            }

            // converte o "dia de Brasília" (meia-noite/23:59:59 BRT) de volta para UTC real (+3h)
            var inicioStrP2 = formatUtcIsoP2(new Date(inicioDateP2.getTime() + 3 * 3600 * 1000))
            var fimStrP2 = formatUtcIsoP2(new Date(fimDateP2.getTime() + 3 * 3600 * 1000))

            // ETAPA 1: Janela de 4 meses (apenas compras com validado = true)
            var filterJanelaP2 =
              'produto = {:produtoId} && validado = true && data >= {:inicio} && data <= {:fim} && (valor_peso_kg > 0 || qtd > 0)'
            var paramsJanelaP2 = {
              produtoId: String(prodId),
              inicio: inicioStrP2,
              fim: fimStrP2,
            }

            var lancamentosJanelaP2 = []
            try {
              lancamentosJanelaP2 = $app.findRecordsByFilter(
                'lancamentos',
                filterJanelaP2,
                '-data',
                0,
                0,
                paramsJanelaP2,
              )
            } catch (errFilterP2) {
              console.error(
                '[lancamentos_after_update] Erro ao consultar lancamentos na janela 4m para o produto ' +
                  prodId +
                  ':',
                errFilterP2,
              )
            }

            var grupoPesoValidosP2 = 0
            var somaPesoTotalP2 = 0
            var somaPesoValorP2 = 0

            var grupoQtdValidosP2 = 0
            var somaQtdP2 = 0
            var somaQtdValorP2 = 0

            if (lancamentosJanelaP2 && lancamentosJanelaP2.length > 0) {
              for (var jp = 0; jp < lancamentosJanelaP2.length; jp++) {
                var recP2 = lancamentosJanelaP2[jp]
                var vPesoKgP2 =
                  Number(recP2.get ? recP2.get('valor_peso_kg') : recP2.valor_peso_kg) || 0
                var pTotalP2 = Number(recP2.get ? recP2.get('peso_total') : recP2.peso_total) || 0
                var qP2 = Number(recP2.get ? recP2.get('qtd') : recP2.qtd) || 0
                var vP2 = Number(recP2.get ? recP2.get('valor') : recP2.valor) || 0

                if (vPesoKgP2 > 0) {
                  grupoPesoValidosP2++
                  somaPesoTotalP2 += pTotalP2
                  somaPesoValorP2 += pTotalP2 * vPesoKgP2
                } else if (qP2 > 0) {
                  grupoQtdValidosP2++
                  somaQtdP2 += qP2
                  somaQtdValorP2 += vP2
                }
              }
            }

            var custoCalculadoP2 = 0
            var calculouP2 = false

            if (grupoPesoValidosP2 > 0) {
              custoCalculadoP2 =
                somaPesoTotalP2 > 0
                  ? Math.round((somaPesoValorP2 / somaPesoTotalP2) * 100) / 100
                  : 0
              calculouP2 = true
            } else if (grupoQtdValidosP2 > 0) {
              custoCalculadoP2 =
                somaQtdP2 > 0 ? Math.round((somaQtdValorP2 / somaQtdP2) * 100) / 100 : 0
              calculouP2 = true
            }

            if (!calculouP2) {
              // ETAPA 2: Fallback — único lançamento mais recente com validado = true e qtd > 0 ou valor_peso_kg > 0
              var filterFallbackP2 =
                'produto = {:produtoId} && validado = true && (valor_peso_kg > 0 || qtd > 0)'
              var paramsFallbackP2 = { produtoId: String(prodId) }
              var lancamentosRecentesP2 = []
              try {
                lancamentosRecentesP2 = $app.findRecordsByFilter(
                  'lancamentos',
                  filterFallbackP2,
                  '-data',
                  1,
                  0,
                  paramsFallbackP2,
                )
              } catch (errFallbackP2) {
                console.error(
                  '[lancamentos_after_update] Erro ao consultar fallback mais recente para o produto ' +
                    prodId +
                    ':',
                  errFallbackP2,
                )
              }

              if (lancamentosRecentesP2 && lancamentosRecentesP2.length > 0) {
                var maisRecenteP2 = lancamentosRecentesP2[0]
                var vPesoRecP2 =
                  Number(
                    maisRecenteP2.get
                      ? maisRecenteP2.get('valor_peso_kg')
                      : maisRecenteP2.valor_peso_kg,
                  ) || 0
                var qRecP2 =
                  Number(maisRecenteP2.get ? maisRecenteP2.get('qtd') : maisRecenteP2.qtd) || 0
                var vRecP2 =
                  Number(maisRecenteP2.get ? maisRecenteP2.get('valor') : maisRecenteP2.valor) || 0

                if (vPesoRecP2 > 0) {
                  custoCalculadoP2 = Math.round(vPesoRecP2 * 100) / 100
                  calculouP2 = true
                } else if (qRecP2 > 0) {
                  custoCalculadoP2 = Math.round((vRecP2 / qRecP2) * 100) / 100
                  calculouP2 = true
                }
              }
            }

            if (!calculouP2) {
              // ETAPA 3: Nenhum registro existe
              custoCalculadoP2 = 0
            }

            var prodRecord = null
            try {
              prodRecord = $app.findRecordById('produtos', String(prodId))
            } catch (errFindProd2) {
              console.error(
                '[lancamentos_after_update] Produto nao encontrado id=' + prodId + ':',
                errFindProd2,
              )
            }

            if (prodRecord) {
              prodRecord.set('custo_compra', custoCalculadoP2)
              $app.save(prodRecord)
            }
          } catch (errInnerProd) {
            console.error(
              '[lancamentos_after_update] Erro ao recalcular custo_compra do Produto ' +
                prodId +
                ':',
              errInnerProd,
            )
          }
        }
      }

      // ETAPA TRANSIÇÕES DE ESTOQUE (STEP 3):
      // Quando validado transiciona de false para true e o registro tem sku ou produto set: cria entrada de estoque.
      // Quando validado transiciona de true para false: deleta movimentacoes_estoque com origem nfe e documento = lancamentoId.
      // FIX 02/11 (Fábio): edição de compra validada NÃO sincronizava o movimento de estoque —
      // o mov só nascia na transição ❌→✅ e morria em ✅→❌. Agora: mudança de item/qtd/peso/data/filial
      // com validado permanecendo true sincroniza o mov (delete + recreate — o saldo ajusta via
      // after-delete/after-create do próprio mov, reusando a mecânica existente).
      try {
        const lancamentoId = String(record.id || (record.getString ? record.getString('id') : ''))
        const skuAtual =
          (record.getString
            ? record.getString('sku')
            : record.get
              ? record.get('sku')
              : record.sku) || ''
        const produtoAtual =
          (record.getString
            ? record.getString('produto')
            : record.get
              ? record.get('produto')
              : record.produto) || ''

        // FIX 09/11: alinhar o item do movimento de estoque ao espelho da conta.
        // Quando a conta do lançamento é espelho de insumo (plano_contas_itens.origem_tipo = 'insumo'),
        // o sku do espelho tem precedência sobre o vínculo cru do lançamento — o auto-link de
        // importação pode ter vinculado o sku errado (caso NF-e 40258: conta espelho "Sêmola" com
        // sku "Tomate Pelado", creditando a entrada no estoque do item errado e deixando o
        // Kardex da Sêmola sem a entrada). A detecção de mudança (itemMudouFix) continua
        // comparando o valor BRUTO; o realinhamento só vale para a criação do movimento.
        var skuEfetivoUp = skuAtual
        try {
          var contaIdEspUp =
            (record.getString
              ? record.getString('conta')
              : record.get
                ? record.get('conta')
                : record.conta) || ''
          if (contaIdEspUp) {
            var contaRecEspUp = $app.findRecordById('plano_contas_itens', String(contaIdEspUp))
            var origemTipoEspUp = contaRecEspUp ? contaRecEspUp.getString('origem_tipo') : ''
            var origemIdEspUp = contaRecEspUp ? contaRecEspUp.getString('origem_id') : ''
            if (origemTipoEspUp === 'insumo' && origemIdEspUp && origemIdEspUp !== skuAtual) {
              console.log(
                '[lancamentos_after_update] item realinhado ao espelho da conta: lancamento=' +
                  lancamentoId +
                  ' sku_bruto=' +
                  skuAtual +
                  ' sku_espelho=' +
                  origemIdEspUp,
              )
              skuEfetivoUp = origemIdEspUp
            }
          }
        } catch (errEspelhoUp) {
          console.warn(
            '[lancamentos_after_update] aviso ao resolver espelho da conta:',
            errEspelhoUp,
          )
        }

        // FIX 02/11: item/qtd/peso/data/filial mudaram com validado permanecendo true?
        var itemMudouFix =
          skuAtual !== (oldSku || '') ||
          produtoAtual !== (oldProduto || '') ||
          (skuEfetivoUp && skuEfetivoUp !== skuAtual) ||
          qtdMudou ||
          pesoTotalMudou ||
          dataMudou
        var filialMudouFix = false
        if (itemMudouFix || filialMudouFix) {
          try {
            var movsTodosFix = $app.findRecordsByFilter(
              'movimentacoes_estoque',
              'origem = "nfe" && documento = {:docId}',
              '',
              200,
              0,
              { docId: lancamentoId },
            )
            // 14/12/2026: só os movimentos ainda ATIVOS (sem estorno) contam; o desatualizado
            // é estornado (não apagado) e a entrada nova nasce abaixo.
            var movsExistentesFix = []
            for (var aFxi = 0; movsTodosFix && aFxi < movsTodosFix.length; aFxi++) {
              var aFxm = movsTodosFix[aFxi]
              if (aFxm.getString('tipo') === 'estorno') continue
              var aFxe = $app.findRecordsByFilter(
                'movimentacoes_estoque',
                'documento = {:d} && tipo = "estorno"',
                '',
                1,
                0,
                { d: 'estorno_' + aFxm.id },
              )
              if (!aFxe || aFxe.length === 0) movsExistentesFix.push(aFxm)
            }
            if (movsExistentesFix && movsExistentesFix.length > 0) {
              for (var delIdx = 0; delIdx < movsExistentesFix.length; delIdx++) {
                try {
                  var movFixE = movsExistentesFix[delIdx]
                  // Movimento não se apaga (regra Hades 14/12/2026): estorno com sinal, mesma data.
                  var eFxT = movFixE.getString('tipo')
                  if (eFxT !== 'ajuste' && eFxT !== 'estorno') {
                    var eFxDoc = 'estorno_' + movFixE.id
                    var eFxJa = $app.findRecordsByFilter(
                      'movimentacoes_estoque',
                      'documento = {:d} && tipo = "estorno"',
                      '',
                      1,
                      0,
                      { d: eFxDoc },
                    )
                    if (!eFxJa || eFxJa.length === 0) {
                      var eFxQ = Number(movFixE.get('quantidade')) || 0
                      var eFxRec = new Record(
                        $app.findCollectionByNameOrId('movimentacoes_estoque'),
                      )
                      eFxRec.set('item_tipo', movFixE.getString('item_tipo'))
                      if (movFixE.getString('item_tipo') === 'produto') {
                        eFxRec.set('item_produto', movFixE.getString('item_produto'))
                      } else {
                        eFxRec.set('item_sku', movFixE.getString('item_sku'))
                      }
                      eFxRec.set('tipo', 'estorno')
                      eFxRec.set('origem', movFixE.getString('origem') || 'nfe')
                      eFxRec.set('quantidade', eFxT === 'baixa' ? eFxQ : -eFxQ)
                      eFxRec.set('filial', movFixE.getString('filial'))
                      eFxRec.set('data', movFixE.get('data'))
                      eFxRec.set('unidade', movFixE.getString('unidade'))
                      eFxRec.set('documento', eFxDoc)
                      eFxRec.set(
                        'observacao',
                        'Estorno do movimento ' +
                          movFixE.id +
                          ' (' +
                          eFxT +
                          ' ' +
                          eFxQ +
                          '): ' +
                          'lançamento ' +
                          lancamentoId +
                          ' editado (item, quantidade, peso ou data).',
                      )
                      $app.save(eFxRec)
                    }
                  }
                } catch (errDelFix) {
                  console.error(
                    '[lancamentos_after_update] erro ao estornar mov desatualizado (fix sincronização) id=' +
                      lancamentoId +
                      ':',
                    errDelFix,
                  )
                }
              }
              // recria abaixo pelo caminho padrão da transição ❌→✅
              validadoMudou = true
            } else if (skuEfetivoUp || produtoAtual) {
              // Cura: o mov nunca nasceu (ex.: filial não mapeada na validação original)
              // → a edição cria a entrada agora.
              validadoMudou = true
            }
          } catch (errFixSync) {
            console.error(
              '[lancamentos_after_update] erro no fix de sincronização de edição id=' +
                lancamentoId +
                ':',
              errFixSync,
            )
          }
        }

        if (
          ((validadoMudou && !oldValidado && newValidado) ||
            (validadoMudou && oldValidado && newValidado)) &&
          (skuEfetivoUp || produtoAtual)
        ) {
          // FIX 02/11: validadoMudou aqui também vem do sync de edição (delete+recreate) e da
          // cura de mov ausente — nas duas, oldValidado era true; o caminho é o mesmo da
          // transição ❌→✅ (checagem de duplicidade + criação da entrada).
          // GUARD 04/11 (restaurado): exige item no lançamento — validação de lançamento sem
          // sku/produto (ex.: 'Nao Gera XML' que o auto-link não vinculou) não pode criar mov
          // com item vazio (BadRequestError 'informe apenas item_produto' nos logs 04/11).
          // Transição FALSE -> TRUE: criar entrada se ainda não existir
          let duplicado = false
          try {
            const existentesTodos = $app.findRecordsByFilter(
              'movimentacoes_estoque',
              'origem = "nfe" && documento = {:docId}',
              '',
              200,
              0,
              { docId: lancamentoId },
            )
            // 14/12/2026: movimento estornado não é duplicidade (revalidar depois de
            // desvalidar precisa criar a entrada de novo).
            var existentes = []
            for (var aDpi = 0; existentesTodos && aDpi < existentesTodos.length; aDpi++) {
              var aDpm = existentesTodos[aDpi]
              if (aDpm.getString('tipo') === 'estorno') continue
              var aDpe = $app.findRecordsByFilter(
                'movimentacoes_estoque',
                'documento = {:d} && tipo = "estorno"',
                '',
                1,
                0,
                { d: 'estorno_' + aDpm.id },
              )
              if (!aDpe || aDpe.length === 0) existentes.push(aDpm)
            }
            if (existentes && existentes.length > 0) {
              duplicado = true
            }
          } catch (errDupUp) {
            console.warn(
              '[lancamentos_after_update] aviso ao checar duplicidade de estoque:',
              errDupUp,
            )
          }

          if (!duplicado) {
            const qtdValUp = Number(record.get ? record.get('qtd') : record.qtd) || 0

            // Resolução do item (sku ou produto) e leitura de unidades e fator de conversão
            let fatorConversaoCompraUp = 0
            let unidadeFinalUp = ''
            let itemUnidadeCompraUp = ''
            let itemUnidadeContagemUp = ''

            if (skuEfetivoUp) {
              try {
                const skuRecordParaUnidadeUp = $app.findRecordById('skus', String(skuEfetivoUp))
                if (skuRecordParaUnidadeUp) {
                  fatorConversaoCompraUp =
                    Number(
                      skuRecordParaUnidadeUp.get
                        ? skuRecordParaUnidadeUp.get('fator_conversao_compra')
                        : skuRecordParaUnidadeUp.fator_conversao_compra,
                    ) || 0
                  itemUnidadeContagemUp =
                    (skuRecordParaUnidadeUp.getString
                      ? skuRecordParaUnidadeUp.getString('unidade_contagem')
                      : skuRecordParaUnidadeUp.get
                        ? skuRecordParaUnidadeUp.get('unidade_contagem')
                        : skuRecordParaUnidadeUp.unidade_contagem) || ''
                  itemUnidadeCompraUp =
                    (skuRecordParaUnidadeUp.getString
                      ? skuRecordParaUnidadeUp.getString('unidade_compra')
                      : skuRecordParaUnidadeUp.get
                        ? skuRecordParaUnidadeUp.get('unidade_compra')
                        : skuRecordParaUnidadeUp.unidade_compra) || ''
                  unidadeFinalUp = itemUnidadeContagemUp
                }
              } catch (errSkuUnidadeUp) {
                console.warn(
                  '[lancamentos_after_update] aviso ao obter dados do sku ' + skuEfetivoUp + ':',
                  errSkuUnidadeUp,
                )
              }
            } else if (produtoAtual) {
              try {
                const prodRecordParaUnidadeUp = $app.findRecordById(
                  'produtos',
                  String(produtoAtual),
                )
                if (prodRecordParaUnidadeUp) {
                  fatorConversaoCompraUp =
                    Number(
                      prodRecordParaUnidadeUp.get
                        ? prodRecordParaUnidadeUp.get('fator_conversao_compra')
                        : prodRecordParaUnidadeUp.fator_conversao_compra,
                    ) || 0
                  const uCompRelIdUp =
                    (prodRecordParaUnidadeUp.getString
                      ? prodRecordParaUnidadeUp.getString('unidade_compra')
                      : prodRecordParaUnidadeUp.get
                        ? prodRecordParaUnidadeUp.get('unidade_compra')
                        : prodRecordParaUnidadeUp.unidade_compra) || ''
                  if (uCompRelIdUp) {
                    try {
                      const uCompRecUp = $app.findRecordById(
                        'unidades_medida',
                        String(uCompRelIdUp),
                      )
                      if (uCompRecUp) {
                        itemUnidadeCompraUp =
                          (uCompRecUp.getString
                            ? uCompRecUp.getString('sigla')
                            : uCompRecUp.get('sigla')) ||
                          (uCompRecUp.getString
                            ? uCompRecUp.getString('nome')
                            : uCompRecUp.get('nome')) ||
                          ''
                      }
                    } catch (_) {}
                  }
                }
              } catch (errProdUnidadeUp) {
                console.warn(
                  '[lancamentos_after_update] aviso ao obter dados do produto ' +
                    produtoAtual +
                    ':',
                  errProdUnidadeUp,
                )
              }
            }

            // Resolver unidade informada no lançamento
            let lancUnidadeStrUp = ''
            const uLancIdUp =
              (record.getString
                ? record.getString('unidade_medida')
                : record.get
                  ? record.get('unidade_medida')
                  : record.unidade_medida) || ''
            if (uLancIdUp) {
              try {
                const uLancRecUp = $app.findRecordById('unidades_medida', String(uLancIdUp))
                if (uLancRecUp) {
                  lancUnidadeStrUp =
                    (uLancRecUp.getString
                      ? uLancRecUp.getString('sigla')
                      : uLancRecUp.get('sigla')) ||
                    (uLancRecUp.getString
                      ? uLancRecUp.getString('nome')
                      : uLancRecUp.get('nome')) ||
                    ''
                } else {
                  lancUnidadeStrUp = String(uLancIdUp)
                }
              } catch (_) {
                lancUnidadeStrUp = String(uLancIdUp)
              }
            }

            // NOVA REGRA DE QUANTIDADE TOTAL:
            // quantidade do movimento = peso_total do lançamento ÷ num_parcelas do mesmo lançamento
            // num_parcelas vazio ou zero -> tratar como 1. Resultado em unidades do item.
            // O campo qtd NUNCA é usado. peso_total NUNCA vira "peso bruto" — ele É a quantidade total informada na nota.
            const pesoTotalValUp =
              Number(record.get ? record.get('peso_total') : record.peso_total) || 0
            const rawNumParcelasUp =
              Number(record.get ? record.get('num_parcelas') : record.num_parcelas) || 0
            // SEMÂNTICA DO peso_total NO UPDATE (Fábio, 09/12/2026 — lote Gimba).
            //
            // O handler de CREATE já respeitava `peso_por_parcela`, mas o de UPDATE
            // não — e é o UPDATE que roda quando o save em lote grava as ocorrências,
            // porque a cadeia reentra (auto_link → save → after_update). Resultado: o
            // peso da PARCELA (0,5) era dividido de novo por 4 e o estoque recebia
            // 0,125, um quarto do correto, em cada uma das 4 parcelas.
            //
            // REGRA: `peso_por_parcela === true` -> a linha JÁ traz a sua parte e o
            // divisor é 1. Sem a marca (legado) -> divide por `num_parcelas`.
            const pesoPorParcelaUp = record.getBool
              ? record.getBool('peso_por_parcela')
              : Boolean(record.get ? record.get('peso_por_parcela') : record.peso_por_parcela)
            const numParcelasValUp = pesoPorParcelaUp
              ? 1
              : rawNumParcelasUp > 0
                ? rawNumParcelasUp
                : 1
            const itemCodigoStrUp = skuEfetivoUp ? 'sku:' + skuEfetivoUp : 'produto:' + produtoAtual

            // A UNIDADE DA LINHA MANDA (Fábio, 15/11/2026) — mesmo bloco do create.
            // `120` com Unid=Unid são 120 ovos; `5,400` com Unid=Kg são 5,4 kg do
            // mesmo ovo. Quem diz é a coluna Unid. Converte pelo FCCE apenas quando
            // a unidade declarada difere da unidade de consumo do item.
            const normalizaUnidUp = function (s) {
              return String(s || '')
                .trim()
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
            }
            let fatorUnidadeLinhaUp = 1
            try {
              if (skuEfetivoUp) {
                const skuUUp = $app.findRecordById('skus', String(skuEfetivoUp))
                const unidConsUp = String(
                  (skuUUp.getString
                    ? skuUUp.getString('unidade_consumo')
                    : skuUUp.get('unidade_consumo')) || '',
                ).trim()
                const fcceUp = Number(
                  (skuUUp.get
                    ? skuUUp.get('fator_conversao_compra')
                    : skuUUp.fator_conversao_compra) || 0,
                )
                // OPÇÃO A (15/11/2026): aplica sempre que houver FCCE != 1.
                if (!isNaN(fcceUp) && fcceUp > 0 && fcceUp !== 1) {
                  fatorUnidadeLinhaUp = fcceUp
                }
              } else if (produtoAtual) {
                const prodUUp = $app.findRecordById('produtos', String(produtoAtual))
                const unidConsPUp = String(
                  (prodUUp.getString
                    ? prodUUp.getString('unidade_consumo')
                    : prodUUp.get('unidade_consumo')) || '',
                ).trim()
                const fccePUp = Number(
                  (prodUUp.get
                    ? prodUUp.get('fator_conversao_compra')
                    : prodUUp.fator_conversao_compra) || 0,
                )
                const uLinhaPUp = normalizaUnidUp(lancUnidadeStrUp)
                const uConsPUp = normalizaUnidUp(unidConsPUp)
                if (
                  uLinhaPUp &&
                  uConsPUp &&
                  uLinhaPUp !== uConsPUp &&
                  !isNaN(fccePUp) &&
                  fccePUp > 0
                ) {
                  fatorUnidadeLinhaUp = fccePUp
                }
              }
            } catch (errFatorUnidUp) {
              console.warn(
                '[regra_quantidade_total] update: fator de unidade nao resolvido para ' +
                  itemCodigoStrUp +
                  ': ' +
                  String(errFatorUnidUp),
              )
            }

            // GUARDA: se validado, carrega item e peso_total é vazio ou zero -> NÃO criar movimento
            if (pesoTotalValUp <= 0) {
              console.log(
                '[regra_quantidade_total] bloqueio lancamento=' +
                  lancamentoId +
                  ' item=' +
                  itemCodigoStrUp +
                  ' motivo="peso_total vazio ou zero em lançamento validado com item"',
              )
              return e.next()
            }

            // FCCE É TEXTO — NÃO CONVERTE NADA (Fábio, 17/11/2026).
            // A quantidade é o Qtd/Peso digitado, dividido pelas parcelas.
            const quantidadeFinalUp =
              Math.round((pesoTotalValUp / numParcelasValUp) * 1000000) / 1000000
            void fatorUnidadeLinhaUp
            console.log(
              '[regra_quantidade_total] lancamento=' +
                lancamentoId +
                ' item=' +
                itemCodigoStrUp +
                ' peso_total=' +
                pesoTotalValUp +
                ' num_parcelas=' +
                numParcelasValUp +
                ' quantidade=' +
                quantidadeFinalUp,
            )

            let filialRelationId = ''
            const filialValue =
              (record.getString
                ? record.getString('filial')
                : record.get
                  ? record.get('filial')
                  : record.filial) || ''
            if (filialValue) {
              try {
                const fById = $app.findRecordById('filiais', String(filialValue))
                if (fById) filialRelationId = fById.id
              } catch (_) {
                try {
                  const fByName = $app.findFirstRecordByData('filiais', 'nome', String(filialValue))
                  if (fByName) filialRelationId = fByName.id
                } catch (_) {}
              }
            }

            if (filialRelationId) {
              const dataLancamento = record.get ? record.get('data') : record.data
              const nfeNumeroUp =
                (record.getString
                  ? record.getString('documento')
                  : record.get
                    ? record.get('documento')
                    : record.documento) || ''

              const movCol = $app.findCollectionByNameOrId('movimentacoes_estoque')
              const movRec = new Record(movCol)

              if (skuEfetivoUp) {
                movRec.set('item_tipo', 'sku')
                movRec.set('item_sku', skuEfetivoUp)
              } else {
                movRec.set('item_tipo', 'produto')
                movRec.set('item_produto', produtoAtual)
              }

              movRec.set('tipo', 'entrada')
              movRec.set('origem', 'nfe')
              movRec.set('quantidade', quantidadeFinalUp)
              movRec.set('unidade', unidadeFinalUp)
              movRec.set('filial', filialRelationId)
              movRec.set('data', dataLancamento)
              movRec.set('documento', lancamentoId)
              var obsTextoUp = 'Compra validada via lançamento id=' + lancamentoId
              if (nfeNumeroUp && nfeNumeroUp !== lancamentoId) {
                obsTextoUp += ' (NF-e ' + nfeNumeroUp + ')'
              }
              movRec.set('observacao', obsTextoUp)

              $app.save(movRec)
            } else {
              console.warn(
                '[lancamentos_after_update] filial nao mapeada para lancamento id=' +
                  lancamentoId +
                  ' valor=' +
                  filialValue,
              )
            }
          }
        } else if (validadoMudou && oldValidado && !newValidado) {
          // Transição TRUE -> FALSE: ESTORNAR (não apagar, 14/12/2026) os movimentos nfe do lançamento
          try {
            const movsParaDeletar = $app.findRecordsByFilter(
              'movimentacoes_estoque',
              'origem = "nfe" && documento = {:docId}',
              '',
              200,
              0,
              { docId: lancamentoId },
            )
            if (movsParaDeletar && movsParaDeletar.length > 0) {
              for (var mIdx = 0; mIdx < movsParaDeletar.length; mIdx++) {
                var movTrE = movsParaDeletar[mIdx]
                // Movimento não se apaga (regra Hades 14/12/2026): estorno com sinal, mesma data.
                var eTrT = movTrE.getString('tipo')
                if (eTrT !== 'ajuste' && eTrT !== 'estorno') {
                  var eTrDoc = 'estorno_' + movTrE.id
                  var eTrJa = $app.findRecordsByFilter(
                    'movimentacoes_estoque',
                    'documento = {:d} && tipo = "estorno"',
                    '',
                    1,
                    0,
                    { d: eTrDoc },
                  )
                  if (!eTrJa || eTrJa.length === 0) {
                    var eTrQ = Number(movTrE.get('quantidade')) || 0
                    var eTrRec = new Record($app.findCollectionByNameOrId('movimentacoes_estoque'))
                    eTrRec.set('item_tipo', movTrE.getString('item_tipo'))
                    if (movTrE.getString('item_tipo') === 'produto') {
                      eTrRec.set('item_produto', movTrE.getString('item_produto'))
                    } else {
                      eTrRec.set('item_sku', movTrE.getString('item_sku'))
                    }
                    eTrRec.set('tipo', 'estorno')
                    eTrRec.set('origem', movTrE.getString('origem') || 'nfe')
                    eTrRec.set('quantidade', eTrT === 'baixa' ? eTrQ : -eTrQ)
                    eTrRec.set('filial', movTrE.getString('filial'))
                    eTrRec.set('data', movTrE.get('data'))
                    eTrRec.set('unidade', movTrE.getString('unidade'))
                    eTrRec.set('documento', eTrDoc)
                    eTrRec.set(
                      'observacao',
                      'Estorno do movimento ' +
                        movTrE.id +
                        ' (' +
                        eTrT +
                        ' ' +
                        eTrQ +
                        '): ' +
                        'lançamento ' +
                        lancamentoId +
                        ' desvalidado.',
                    )
                    $app.save(eTrRec)
                  }
                }
              }
            }
          } catch (errDelMov) {
            console.error(
              '[lancamentos_after_update] Erro ao deletar movimentacao de estoque no desvalidação:',
              errDelMov,
            )
          }
        }
      } catch (errTransEstoque) {
        console.error(
          '[lancamentos_after_update] Erro ao processar transicao de estoque:',
          errTransEstoque,
        )
      }
    }
  } catch (err) {
    console.error('[lancamentos_after_update] Erro no onRecordAfterUpdateSuccess:', err)
  }

  e.next()
}, 'lancamentos')

// -----------------------------------------------------------------------------
// LOGS DE FECHAMENTO (LEITURA E SIMULAÇÃO PURA SEM ESCRITA EM REGISTROS):
// 1. [regra_quantidade_total] simulacao: Guardanapo Sachê, Caixa Pequena, Lacre e lançamento sem num_parcelas
// 2. [movimento_divergente]: contagem de movimentos com quantidade != peso_total ÷ num_parcelas
// -----------------------------------------------------------------------------
// 13/11/2026 — DEFEITO CORRIGIDO (delete nao recalculava o custo):
// Este bloco de LOGS DE FECHAMENTO rodava no carregamento do arquivo e varria
// TODAS as movimentacoes_estoque com origem "nfe" (~8 mil), chamando
// findRecordById para cada uma. O custo desse carregamento consumia o tempo do
// JSVM antes de chegar ao fim do arquivo: os handlers registrados ACIMA dele
// (create, update) funcionavam e o onRecordAfterDeleteSuccess, registrado
// DEPOIS dele (fim do arquivo), nunca era registrado — dai o delete nao
// disparar nenhum log, nem o probe da primeira linha.
// Provado com probe isolado em arquivo proprio: onRecordAfterDeleteSuccess
// dispara normalmente em 'lancamentos'. O evento funciona; o registro e que
// nao chegava. Bloco desativado (era diagnostico, nao regra de negocio).
if (false) {
  try {
    var simularRegraPorLancamento = function (lIdTarget, rotuloNome) {
      try {
        var lRecSim = $app.findRecordById('lancamentos', String(lIdTarget))
        if (!lRecSim) {
          console.log(
            '[regra_quantidade_total] simulacao ' +
              rotuloNome +
              ' lancamento=' +
              lIdTarget +
              ' nao_encontrado',
          )
          return
        }
        var pTotalSim = Number(lRecSim.get ? lRecSim.get('peso_total') : lRecSim.peso_total) || 0
        var rawParcelasSim =
          Number(lRecSim.get ? lRecSim.get('num_parcelas') : lRecSim.num_parcelas) || 0
        var parcelasSim = rawParcelasSim > 0 ? rawParcelasSim : 1
        var qtdSimEsperada = Math.round((pTotalSim / parcelasSim) * 1000000) / 1000000
        var itemRefSim =
          (lRecSim.getString
            ? lRecSim.getString('sku')
            : lRecSim.get
              ? lRecSim.get('sku')
              : lRecSim.sku) ||
          (lRecSim.getString
            ? lRecSim.getString('produto')
            : lRecSim.get
              ? lRecSim.get('produto')
              : lRecSim.produto) ||
          ''
        console.log(
          '[regra_quantidade_total] simulacao ' +
            rotuloNome +
            ' lancamento=' +
            lIdTarget +
            ' item=' +
            itemRefSim +
            ' peso_total=' +
            pTotalSim +
            ' num_parcelas=' +
            parcelasSim +
            ' quantidade_esperada=' +
            qtdSimEsperada +
            ' (' +
            pTotalSim +
            '÷' +
            parcelasSim +
            '=' +
            qtdSimEsperada +
            ')',
        )
      } catch (errSimSingle) {
        console.error(
          '[regra_quantidade_total] simulacao erro ao simular lancamento ' + lIdTarget + ':',
          errSimSingle,
        )
      }
    }

    // Simulação dos 4 casos reais da base:
    // Guardanapo Sachê (iwwqw6j5tdcxnaa ou zwg17tn9345bgfs)
    simularRegraPorLancamento('iwwqw6j5tdcxnaa', 'Guardanapo Sachê')
    // Caixa Pequena (6xj1dppid0yimz5 ou blx6oi86cwimoxk)
    simularRegraPorLancamento('6xj1dppid0yimz5', 'Caixa Pequena')
    // Lacre (xm82cxwfgx79uib ou qjj50z4b3roa12n)
    simularRegraPorLancamento('xm82cxwfgx79uib', 'Lacre')
    // Lançamento real com num_parcelas vazio/zero (9uv1aul5dkttosx, peso_total 36, num_parcelas 0 -> cheio 36)
    simularRegraPorLancamento('9uv1aul5dkttosx', 'Lançamento sem parcelas (peso cheio)')

    // 2. Contagem de [movimento_divergente]
    var totalMovimentosNfe = 0
    var totalMovimentosDivergentes = 0
    try {
      var movsOrigemNfe = $app.findRecordsByFilter(
        'movimentacoes_estoque',
        'origem = "nfe"',
        'created',
        0,
        0,
      )
      if (movsOrigemNfe && movsOrigemNfe.length > 0) {
        totalMovimentosNfe = movsOrigemNfe.length
        for (var idxMDiv = 0; idxMDiv < movsOrigemNfe.length; idxMDiv++) {
          var mRecDiv = movsOrigemNfe[idxMDiv]
          var docIdDiv = String(
            (mRecDiv.getString
              ? mRecDiv.getString('documento')
              : mRecDiv.get
                ? mRecDiv.get('documento')
                : mRecDiv.documento) || '',
          )
          var movQtdDiv = Number(mRecDiv.get ? mRecDiv.get('quantidade') : mRecDiv.quantidade) || 0
          if (docIdDiv) {
            try {
              var lRecDiv = $app.findRecordById('lancamentos', docIdDiv)
              if (lRecDiv) {
                var pTotDiv =
                  Number(lRecDiv.get ? lRecDiv.get('peso_total') : lRecDiv.peso_total) || 0
                var rawParcDiv =
                  Number(lRecDiv.get ? lRecDiv.get('num_parcelas') : lRecDiv.num_parcelas) || 0
                var parcDiv = rawParcDiv > 0 ? rawParcDiv : 1
                var qtdEsperadaDiv = Math.round((pTotDiv / parcDiv) * 1000000) / 1000000
                if (Math.abs(movQtdDiv - qtdEsperadaDiv) > 0.000001) {
                  totalMovimentosDivergentes++
                }
              }
            } catch (_) {}
          }
        }
      }
    } catch (errCountDiv) {
      console.error('[movimento_divergente] erro ao consultar divergencias:', errCountDiv)
    }

    console.log(
      '[movimento_divergente] total_divergentes=' +
        totalMovimentosDivergentes +
        ' total_movimentos_nfe=' +
        totalMovimentosNfe,
    )
  } catch (errFechamentoCustoMovel) {
    console.error(
      '[regra_quantidade_total] erro no bloco de logs de fechamento:',
      errFechamentoCustoMovel,
    )
  }
}

// 13/11/2026 — DEFEITO CORRIGIDO: o recálculo após DELETE ainda ENXERGAVA o
// registro excluído. Provado no SKU 3013401 (Massa de Lasanha): existia 1 compra
// a R$ 19,90; criei outra a R$ 88,88 (custo virou 53,88); deletei; o custo FICOU
// 53,88 em vez de voltar a 19,90. E 53,88 é exatamente a média ponderada COM o
// registro deletado: (10,3×19,90 + 10×88,88) / 20,3 = 53,88.
// Causa: onRecordAfterDeleteSuccess roda na mesma transação do delete e
// findRecordsByFilter ainda devolve a linha removida. Não dá para esperar a
// transação comitar (o JSVM do PocketBase não tem setTimeout).
// Correção: excluir o próprio registro por id no filtro das duas etapas
// (janela de 4 meses e fallback). Assim a média é calculada sem ele,
// independente do que a transação ainda exponha.
onRecordAfterDeleteSuccess((e) => {
  try {
    const record = e.record

    // ============================================================
    // ESTORNO BAIXA O ESTOQUE (Fábio, 15/11/2026) — BUG 1.
    //
    // O CREATE gera a movimentação de estoque; o DELETE **não a apagava**.
    // Resultado: excluir o lançamento deixava a compra viva em
    // `movimentacoes_estoque` e o saldo do SKU seguia somando uma nota que
    // não existia mais (caso NF 147194: lançamento deletado, mov de 120
    // continuava ativa e o Ovo ficou com 125,4 em vez de 5,4).
    //
    // 14/12/2026 — FASE 3 da frente Lista de Compras, regra Hades "Vocabulário de
    // movimentos de estoque": MOVIMENTO NÃO SE APAGA; o único jeito de desfazer é o
    // ESTORNO. Antes, este bloco APAGAVA as movimentações (em 14/12 sumiram ~20 do
    // histórico assim). Agora, para cada movimento do lançamento excluído, nasce um
    // estorno COM SINAL CONTRÁRIO e a MESMA DATA do original — se o original foi
    // absorvido por um inventário, o estorno também é, e o efeito líquido é zero.
    //   tipo estorno, origem do original, documento "estorno_<id do movimento>",
    //   mesma filial, item e unidade. Idempotente por documento.
    // O hook de `movimentacoes_estoque` atualiza o espelho (estorno soma a quantidade
    // com sinal). O movimento original fica no Kardex; seu documento aponta para um
    // lançamento que não existe mais e o Kardex o sinaliza como "sem origem".
    // Desde 14/12/2026 a desvalidação e a regeneração na edição também estornam (não
    // apagam). Nenhum caminho deste arquivo apaga movimento.
    // ============================================================
    if (record && record.id) {
      try {
        var movsDoLancamento = $app.findRecordsByFilter(
          'movimentacoes_estoque',
          'documento = {:doc} && origem = "nfe"',
          '',
          200,
          0,
          { doc: String(record.id) },
        )
        var estornados = 0
        var jaEstornados = 0
        if (movsDoLancamento && movsDoLancamento.length > 0) {
          var colMovEst = $app.findCollectionByNameOrId('movimentacoes_estoque')
          for (var mi = 0; mi < movsDoLancamento.length; mi++) {
            var mOrig = movsDoLancamento[mi]
            try {
              var tOrig = mOrig.getString('tipo')
              if (tOrig === 'ajuste') continue
              var docEst = 'estorno_' + mOrig.id
              var jaTem = $app.findRecordsByFilter(
                'movimentacoes_estoque',
                'documento = {:d} && tipo = "estorno"',
                '',
                1,
                0,
                { d: docEst },
              )
              if (jaTem && jaTem.length > 0) {
                jaEstornados++
                continue
              }
              var qOrig = Number(mOrig.get('quantidade')) || 0
              var qEst = tOrig === 'baixa' ? qOrig : -qOrig
              var est = new Record(colMovEst)
              est.set('item_tipo', mOrig.getString('item_tipo'))
              if (mOrig.getString('item_tipo') === 'produto') {
                est.set('item_produto', mOrig.getString('item_produto'))
              } else {
                est.set('item_sku', mOrig.getString('item_sku'))
              }
              est.set('tipo', 'estorno')
              est.set('origem', mOrig.getString('origem') || 'nfe')
              est.set('quantidade', qEst)
              est.set('filial', mOrig.getString('filial'))
              est.set('data', mOrig.get('data'))
              est.set('unidade', mOrig.getString('unidade'))
              est.set('documento', docEst)
              est.set(
                'observacao',
                'Estorno do movimento ' +
                  mOrig.id +
                  ' (' +
                  tOrig +
                  ' ' +
                  qOrig +
                  '): lançamento ' +
                  record.id +
                  ' excluído.',
              )
              $app.save(est)
              estornados++
            } catch (errEst) {
              console.error(
                '[lancamentos_after_delete] falha ao estornar movimentacao ' +
                  mOrig.id +
                  ': ' +
                  String(errEst),
              )
            }
          }
          console.log(
            '[lancamentos_after_delete] lancamento=' +
              record.id +
              ' movimentos=' +
              movsDoLancamento.length +
              ' estornados=' +
              estornados +
              ' ja_estornados=' +
              jaEstornados,
          )
        }
      } catch (errMovDel) {
        console.warn(
          '[lancamentos_after_delete] erro ao estornar movimentacoes de estoque: ' +
            String(errMovDel),
        )
      }
    }

    if (record) {
      var skuId =
        (record.getString
          ? record.getString('sku')
          : record.get
            ? record.get('sku')
            : record.sku) || ''
      // PORTÃO DO CUSTO MÉDIO — delete (13/11/2026): conta que não apura
      // não dispara recálculo de custo ao excluir o lançamento.
      if (skuId) {
        var apuraDel = true
        try {
          var contaGateDel =
            (record.getString
              ? record.getString('conta')
              : record.get
                ? record.get('conta')
                : record.conta) || ''
          if (contaGateDel) {
            var contaRecGateDel = $app.findRecordById('plano_contas_itens', String(contaGateDel))
            if (contaRecGateDel) {
              apuraDel = contaRecGateDel.getBool
                ? contaRecGateDel.getBool('apura_custo_medio')
                : Boolean(contaRecGateDel.get('apura_custo_medio'))
            }
          }
        } catch (errGateDel) {
          apuraDel = true
        }
        if (!apuraDel) {
          console.log(
            '[lancamentos_after_delete] custo NAO recalculado: conta sem apura_custo_medio sku=' +
              skuId,
          )
          skuId = ''
        }
      }
      if (skuId) {
        try {
          // fuso horário America/Sao_Paulo: UTC-3 — janela medida em "hoje de Brasília"
          var now = new Date(Date.now() - 3 * 3600 * 1000)
          var fimDate = new Date(
            Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 2, 59, 59, 999),
          )
          var inicioDate = new Date(
            Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 4, now.getUTCDate(), 3, 0, 0, 0),
          )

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

          var inicioStr = formatUtcIso(inicioDate)
          var fimStr = formatUtcIso(fimDate)

          // ⚠️ O registro que disparou este hook AINDA PODE ser devolvido pela
          // consulta (transação do delete não comitou). Excluir por id é o que
          // garante a média sem ele.
          var idExcluido = String(record.id || '')

          // ETAPA 1: Janela de 4 meses (apenas compras com validado = true)
          var filterJanela =
            'sku = {:skuId} && validado = true && data >= {:inicio} && data <= {:fim} && (valor_peso_kg > 0 || qtd > 0)'
          if (idExcluido) filterJanela += ' && id != {:idExcluido}'
          var paramsJanela = {
            skuId: String(skuId),
            inicio: inicioStr,
            fim: fimStr,
          }
          if (idExcluido) paramsJanela.idExcluido = idExcluido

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
              '[lancamentos_after_delete] Erro ao consultar lancamentos na janela 4m para o sku ' +
                skuId +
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
            for (var i = 0; i < lancamentosJanela.length; i++) {
              var rec = lancamentosJanela[i]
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
              'sku = {:skuId} && validado = true && (valor_peso_kg > 0 || qtd > 0)'
            // mesma guarda da ETAPA 1: o registro excluído não pode entrar no fallback
            if (idExcluido) filterFallback += ' && id != {:idExcluido}'
            var paramsFallback = { skuId: String(skuId) }
            if (idExcluido) paramsFallback.idExcluido = idExcluido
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
                '[lancamentos_after_delete] Erro ao consultar fallback mais recente para o sku ' +
                  skuId +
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
            skuRecord = $app.findRecordById('skus', String(skuId))
          } catch (errFindSku) {
            console.error(
              '[lancamentos_after_delete] SKU nao encontrado id=' + skuId + ':',
              errFindSku,
            )
          }

          if (skuRecord) {
            skuRecord.set('custo', custoCalculado)
            skuRecord.set('custo_fallback', isFallback)
            $app.save(skuRecord)
          }
        } catch (errInner) {
          console.error(
            '[lancamentos_after_delete] Erro ao recalcular custo do SKU ' + skuId + ':',
            errInner,
          )
        }
      }

      const produtoId =
        (record.getString
          ? record.getString('produto')
          : record.get
            ? record.get('produto')
            : record.produto) || ''
      if (produtoId) {
        try {
          // fuso horário America/Sao_Paulo: UTC-3 — datas de "hoje" medidas em Brasília
          var nowP3 = new Date(Date.now() - 3 * 3600 * 1000)
          var fimDateP3 = new Date(
            Date.UTC(
              nowP3.getUTCFullYear(),
              nowP3.getUTCMonth(),
              nowP3.getUTCDate(),
              23,
              59,
              59,
              999,
            ),
          )
          var inicioDateP3 = new Date(
            Date.UTC(
              nowP3.getUTCFullYear(),
              nowP3.getUTCMonth() - 4,
              nowP3.getUTCDate(),
              0,
              0,
              0,
              0,
            ),
          )

          var padP3 = function (n, z) {
            z = z || 2
            var s = String(n)
            while (s.length < z) s = '0' + s
            return s
          }
          var formatUtcIsoP3 = function (d) {
            return (
              d.getUTCFullYear() +
              '-' +
              padP3(d.getUTCMonth() + 1) +
              '-' +
              padP3(d.getUTCDate()) +
              ' ' +
              padP3(d.getUTCHours()) +
              ':' +
              padP3(d.getUTCMinutes()) +
              ':' +
              padP3(d.getUTCSeconds()) +
              '.' +
              padP3(d.getUTCMilliseconds(), 3) +
              'Z'
            )
          }

          // converte o "dia de Brasília" (meia-noite/23:59:59 BRT) de volta para UTC real (+3h)
          var inicioStrP3 = formatUtcIsoP3(new Date(inicioDateP3.getTime() + 3 * 3600 * 1000))
          var fimStrP3 = formatUtcIsoP3(new Date(fimDateP3.getTime() + 3 * 3600 * 1000))

          // ETAPA 1: Janela de 4 meses para produto (apenas compras com validado = true)
          // mesma guarda do SKU: o registro excluído não pode entrar na média
          var idExcluidoP3 = String(record.id || '')
          var filterJanelaP3 =
            'produto = {:produtoId} && validado = true && data >= {:inicio} && data <= {:fim} && (valor_peso_kg > 0 || qtd > 0)'
          if (idExcluidoP3) filterJanelaP3 += ' && id != {:idExcluido}'
          var paramsJanelaP3 = {
            produtoId: String(produtoId),
            inicio: inicioStrP3,
            fim: fimStrP3,
          }
          if (idExcluidoP3) paramsJanelaP3.idExcluido = idExcluidoP3

          var lancamentosJanelaP3 = []
          try {
            lancamentosJanelaP3 = $app.findRecordsByFilter(
              'lancamentos',
              filterJanelaP3,
              '-data',
              0,
              0,
              paramsJanelaP3,
            )
          } catch (errFilterP3) {
            console.error(
              '[lancamentos_after_delete] Erro ao consultar lancamentos na janela 4m para o produto ' +
                produtoId +
                ':',
              errFilterP3,
            )
          }

          var grupoPesoValidosP3 = 0
          var somaPesoTotalP3 = 0
          var somaPesoValorP3 = 0

          var grupoQtdValidosP3 = 0
          var somaQtdP3 = 0
          var somaQtdValorP3 = 0

          if (lancamentosJanelaP3 && lancamentosJanelaP3.length > 0) {
            for (var ip3 = 0; ip3 < lancamentosJanelaP3.length; ip3++) {
              var recP3 = lancamentosJanelaP3[ip3]
              var vPesoKgP3 =
                Number(recP3.get ? recP3.get('valor_peso_kg') : recP3.valor_peso_kg) || 0
              var pTotalP3 = Number(recP3.get ? recP3.get('peso_total') : recP3.peso_total) || 0
              var qP3 = Number(recP3.get ? recP3.get('qtd') : recP3.qtd) || 0
              var vP3 = Number(recP3.get ? recP3.get('valor') : recP3.valor) || 0

              if (vPesoKgP3 > 0) {
                grupoPesoValidosP3++
                somaPesoTotalP3 += pTotalP3
                somaPesoValorP3 += pTotalP3 * vPesoKgP3
              } else if (qP3 > 0) {
                grupoQtdValidosP3++
                somaQtdP3 += qP3
                somaQtdValorP3 += vP3
              }
            }
          }

          var custoCalculadoP3 = 0
          var calculouP3 = false

          if (grupoPesoValidosP3 > 0) {
            custoCalculadoP3 =
              somaPesoTotalP3 > 0 ? Math.round((somaPesoValorP3 / somaPesoTotalP3) * 100) / 100 : 0
            calculouP3 = true
          } else if (grupoQtdValidosP3 > 0) {
            custoCalculadoP3 =
              somaQtdP3 > 0 ? Math.round((somaQtdValorP3 / somaQtdP3) * 100) / 100 : 0
            calculouP3 = true
          }

          if (!calculouP3) {
            // ETAPA 2: Fallback — único lançamento mais recente com validado = true e qtd > 0 ou valor_peso_kg > 0
            var filterFallbackP3 =
              'produto = {:produtoId} && validado = true && (valor_peso_kg > 0 || qtd > 0)'
            if (idExcluidoP3) filterFallbackP3 += ' && id != {:idExcluido}'
            var paramsFallbackP3 = { produtoId: String(produtoId) }
            if (idExcluidoP3) paramsFallbackP3.idExcluido = idExcluidoP3
            var lancamentosRecentesP3 = []
            try {
              lancamentosRecentesP3 = $app.findRecordsByFilter(
                'lancamentos',
                filterFallbackP3,
                '-data',
                1,
                0,
                paramsFallbackP3,
              )
            } catch (errFallbackP3) {
              console.error(
                '[lancamentos_after_delete] Erro ao consultar fallback mais recente para o produto ' +
                  produtoId +
                  ':',
                errFallbackP3,
              )
            }

            if (lancamentosRecentesP3 && lancamentosRecentesP3.length > 0) {
              var maisRecenteP3 = lancamentosRecentesP3[0]
              var vPesoRecP3 =
                Number(
                  maisRecenteP3.get
                    ? maisRecenteP3.get('valor_peso_kg')
                    : maisRecenteP3.valor_peso_kg,
                ) || 0
              var qRecP3 =
                Number(maisRecenteP3.get ? maisRecenteP3.get('qtd') : maisRecenteP3.qtd) || 0
              var vRecP3 =
                Number(maisRecenteP3.get ? maisRecenteP3.get('valor') : maisRecenteP3.valor) || 0

              if (vPesoRecP3 > 0) {
                custoCalculadoP3 = Math.round(vPesoRecP3 * 100) / 100
                calculouP3 = true
              } else if (qRecP3 > 0) {
                custoCalculadoP3 = Math.round((vRecP3 / qRecP3) * 100) / 100
                calculouP3 = true
              }
            }
          }

          if (!calculouP3) {
            // ETAPA 3: Nenhum registro existe
            custoCalculadoP3 = 0
          }

          var produtoRecordDel = null
          try {
            produtoRecordDel = $app.findRecordById('produtos', String(produtoId))
          } catch (errFindProdDel) {
            console.error(
              '[lancamentos_after_delete] Produto nao encontrado id=' + produtoId + ':',
              errFindProdDel,
            )
          }

          if (produtoRecordDel) {
            produtoRecordDel.set('custo_compra', custoCalculadoP3)
            $app.save(produtoRecordDel)
          }
        } catch (errInnerP3) {
          console.error(
            '[lancamentos_after_delete] Erro ao recalcular custo_compra do Produto ' +
              produtoId +
              ':',
            errInnerP3,
          )
        }
      }
    }
  } catch (err) {
    console.error('[lancamentos_after_delete] Erro no onRecordAfterDeleteSuccess:', err)
  }

  e.next()
}, 'lancamentos')
