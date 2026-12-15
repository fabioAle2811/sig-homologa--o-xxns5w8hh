// Server-side route: POST /backend/v1/reparos/religar-orfaos-ponte
// Reparo PONTUAL na coleção lancamentos: religar os 3 lançamentos de compra órfãos via conta espelho N4
// e fazer as linhas já validadas entrarem no estoque (criando movimento de estoque real conforme molde).
// Auth: Superuser / Admin token ou header de superuser / ?token= (BACKFILL_PLANO_TOKEN)
// Parâmetros: { dryRun?: boolean, lancamentos?: string[] } via body ou query string.
// JSVM Goja puro, sem declarações top-level referenciadas no callback.
// Todas as operações em try/catch, mensagens em PT-BR, prefixo [religar_orfaos_ponte].

routerAdd('POST', '/backend/v1/reparos/religar-orfaos-ponte', (e) => {
  try {
    // 1. Gate de Superuser / Admin / Token de serviço
    var reqInfo = e.requestInfo()
    var authRecord = reqInfo && reqInfo.auth ? reqInfo.auth : null
    var isSuper = false
    try {
      isSuper = Boolean(
        authRecord &&
        (authRecord.collectionName === '_superusers' ||
          (typeof authRecord.isSuperuser === 'function' && authRecord.isSuperuser())),
      )
    } catch (_) {}

    var isAdminUser = false
    try {
      if (authRecord) {
        var role = String(
          (authRecord.getString
            ? authRecord.getString('role')
            : authRecord.get
              ? authRecord.get('role')
              : authRecord.role) || '',
        ).toLowerCase()
        if (role === 'admin') {
          isAdminUser = true
        }
      }
    } catch (_) {}

    function lerHeaderOuQuery(map, wantKey) {
      if (!map) return ''
      for (var k in map) {
        if (String(k).toLowerCase() === wantKey) {
          var v = map[k]
          if (v === null || v === undefined) return ''
          if (
            Array.isArray
              ? Array.isArray(v)
              : Object.prototype.toString.call(v) === '[object Array]'
          ) {
            return v.length > 0 ? String(v[0]) : ''
          }
          return String(v)
        }
      }
      return ''
    }

    var tokenParam =
      lerHeaderOuQuery(reqInfo && reqInfo.headers, 'x-reparo-token') ||
      lerHeaderOuQuery(reqInfo && reqInfo.headers, 'x-iftoken') ||
      lerHeaderOuQuery(reqInfo && reqInfo.headers, 'x-token') ||
      lerHeaderOuQuery(reqInfo && reqInfo.query, 'token')

    if (!tokenParam) {
      var authHeader = lerHeaderOuQuery(reqInfo && reqInfo.headers, 'authorization')
      if (authHeader && authHeader.toLowerCase().indexOf('bearer ') === 0) {
        tokenParam = authHeader.substring(7).trim()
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

    coletarSegredo('BACKFILL_PLANO_TOKEN')
    coletarSegredo('NFE_AUTO_RECEIVE_TOKEN')
    coletarSegredo('ESTOQUE_MOV_TOKEN')
    coletarSegredo('VENDAS_CONSOLIDAR_TOKEN')
    coletarSegredo('VENDAS_ITENS_INGEST_TOKEN')
    coletarSegredo('CLIENTES_INGEST_TOKEN')
    coletarSegredo('PB_SUPERUSER_TOKEN')

    var isTokenAuthorized = false
    if (tokenParam) {
      for (var tokIdx = 0; tokIdx < tokensValidos.length; tokIdx++) {
        if (tokensValidos[tokIdx] === tokenParam) {
          isTokenAuthorized = true
          break
        }
      }
    }

    if (!isSuper && !isAdminUser && !isTokenAuthorized) {
      console.warn(
        '[religar_orfaos_ponte] Acesso negado: chamada sem permissão de superuser, admin ou token válido.',
      )
      return e.json(403, {
        success: false,
        error: 'Acesso restrito a superusuário ou administrador.',
      })
    }

    // 2. Parâmetros da requisição
    var body = {}
    var query = {}
    try {
      body = reqInfo && reqInfo.body ? reqInfo.body : {}
      query = reqInfo && reqInfo.query ? reqInfo.query : {}
    } catch (_) {}

    var dryRunVal =
      body && body.dryRun !== undefined
        ? body.dryRun
        : query && query.dryRun !== undefined
          ? query.dryRun
          : false
    var dryRun = dryRunVal === true || dryRunVal === 'true' || dryRunVal === 1 || dryRunVal === '1'

    var customLancamentos = null
    if (
      body &&
      body.lancamentos &&
      Object.prototype.toString.call(body.lancamentos) === '[object Array]'
    ) {
      customLancamentos = body.lancamentos
    }

    // STEP 1 — LISTA EXATA DE IDS (nunca por descrição)
    var ITENS_CANONICOS = [
      {
        id: '0rjzx4ef1f0ju08',
        contaCodigo: '3013904',
        descricaoEsperada: 'Filé Mignon',
        itemEsperadoId: '653x55fqep3ldt5',
        custoEsperado: 129.99,
        fatorEsperado: 1,
        unidadeEsperada: 'KG',
      },
      {
        id: 't2a5w6mu8yqypt9',
        contaCodigo: '3004326',
        descricaoEsperada: 'Prosecco Salton',
        itemEsperadoId: 'e1aldflflxcltoq',
        custoEsperado: 36.99,
        fatorEsperado: null,
        unidadeEsperada: '',
      },
      {
        id: 'n5rmlatidsqi7bn',
        contaCodigo: '4031117',
        descricaoEsperada: 'Perflex',
        itemEsperadoId: '96z7e8hht013olc',
        custoEsperado: null,
        fatorEsperado: 1,
        unidadeEsperada: 'KG',
      },
    ]

    var targetList = ITENS_CANONICOS
    if (customLancamentos && customLancamentos.length > 0) {
      targetList = []
      for (var tIdx = 0; tIdx < customLancamentos.length; tIdx++) {
        var cId = String(customLancamentos[tIdx]).trim()
        var matchCanon = null
        for (var cIdx = 0; cIdx < ITENS_CANONICOS.length; cIdx++) {
          if (ITENS_CANONICOS[cIdx].id === cId) {
            matchCanon = ITENS_CANONICOS[cIdx]
            break
          }
        }
        if (matchCanon) {
          targetList.push(matchCanon)
        } else {
          var errMsgCustom =
            'bloqueio_previo: lancamento id=' + cId + ' check=nao_pertence_aos_orfaos_ponte'
          console.error('[religar_orfaos_ponte] ' + errMsgCustom)
          return e.json(400, {
            success: false,
            error: errMsgCustom,
          })
        }
      }
    }

    // Função de execução completa da operação
    var executarOperacao = function (isSegundaExecucao) {
      // STEP 2 — PRÉ-VALIDAÇÃO, ABORTA TUDO EM QUALQUER FALHA:
      // Para cada lançamento verificar:
      // (a) o registro existe
      // (b) sku e produto estão vazios (ou já preenchidos com o item esperado se for segunda execução)
      // (c) a conta dele tem origem_tipo='insumo' e origem_id apontando para registro ativo em skus ou produtos
      // (d) NÃO existe movimento em movimentacoes_estoque com origem='nfe' e documento = id do lançamento (na primeira execução)
      // Qualquer falha: aborta a operação inteira sem escrever nada e loga:
      // [religar_orfaos_ponte] bloqueio_previo nomeando o id do lançamento e a checagem que falhou.
      var mapRecords = {}
      var mapConta = {}
      var mapItem = {}

      for (var i = 0; i < targetList.length; i++) {
        var itemDef = targetList[i]
        var targetId = itemDef.id

        var recLanc = null
        try {
          recLanc = $app.findRecordById('lancamentos', targetId)
        } catch (_) {
          recLanc = null
        }

        // Check (a): registro existe
        if (!recLanc) {
          var msgNaoExiste =
            'bloqueio_previo: lancamento id=' + targetId + ' check=lancamento_nao_existe'
          console.error('[religar_orfaos_ponte] ' + msgNaoExiste)
          return {
            abortado: true,
            status: 400,
            error: msgNaoExiste,
          }
        }

        // Check (c): ler conta e verificar origem_tipo e origem_id
        var cId = String(
          (recLanc.getString
            ? recLanc.getString('conta')
            : recLanc.get
              ? recLanc.get('conta')
              : recLanc.conta) || '',
        ).trim()
        if (!cId) {
          var msgSemConta = 'bloqueio_previo: lancamento id=' + targetId + ' check=conta_vazia'
          console.error('[religar_orfaos_ponte] ' + msgSemConta)
          return {
            abortado: true,
            status: 400,
            error: msgSemConta,
          }
        }

        var contaRec = null
        try {
          contaRec = $app.findRecordById('plano_contas_itens', cId)
        } catch (_) {
          contaRec = null
        }

        if (!contaRec) {
          var msgContaNaoExiste =
            'bloqueio_previo: lancamento id=' + targetId + ' check=conta_nao_encontrada id=' + cId
          console.error('[religar_orfaos_ponte] ' + msgContaNaoExiste)
          return {
            abortado: true,
            status: 400,
            error: msgContaNaoExiste,
          }
        }

        var cOrigemTipo = String(
          (contaRec.getString
            ? contaRec.getString('origem_tipo')
            : contaRec.get
              ? contaRec.get('origem_tipo')
              : contaRec.origem_tipo) || '',
        ).trim()

        var cOrigemId = String(
          (contaRec.getString
            ? contaRec.getString('origem_id')
            : contaRec.get
              ? contaRec.get('origem_id')
              : contaRec.origem_id) || '',
        ).trim()

        if (cOrigemTipo !== 'insumo' || !cOrigemId) {
          var msgOrigemInvalida =
            'bloqueio_previo: lancamento id=' +
            targetId +
            ' check=conta_sem_espelho_insumo (origem_tipo="' +
            cOrigemTipo +
            '", origem_id="' +
            cOrigemId +
            '")'
          console.error('[religar_orfaos_ponte] ' + msgOrigemInvalida)
          return {
            abortado: true,
            status: 400,
            error: msgOrigemInvalida,
          }
        }

        // origem_id deve apontar para registro ativo em skus ou produtos
        var itemResolvido = null
        var itemColecao = ''
        try {
          itemResolvido = $app.findRecordById('skus', cOrigemId)
          if (itemResolvido) itemColecao = 'skus'
        } catch (_) {}

        if (!itemResolvido) {
          try {
            itemResolvido = $app.findRecordById('produtos', cOrigemId)
            if (itemResolvido) itemColecao = 'produtos'
          } catch (_) {}
        }

        if (!itemResolvido) {
          var msgItemNaoEncontrado =
            'bloqueio_previo: lancamento id=' +
            targetId +
            ' check=item_origem_nao_encontrado origem_id=' +
            cOrigemId
          console.error('[religar_orfaos_ponte] ' + msgItemNaoEncontrado)
          return {
            abortado: true,
            status: 400,
            error: msgItemNaoEncontrado,
          }
        }

        var itemAtivo = itemResolvido.getBool
          ? itemResolvido.getBool('ativo')
          : Boolean(itemResolvido.get ? itemResolvido.get('ativo') : itemResolvido.ativo)

        if (!itemAtivo) {
          var msgItemInativo =
            'bloqueio_previo: lancamento id=' +
            targetId +
            ' check=item_origem_inativo id=' +
            cOrigemId
          console.error('[religar_orfaos_ponte] ' + msgItemInativo)
          return {
            abortado: true,
            status: 400,
            error: msgItemInativo,
          }
        }

        // Check (b): sku e produto estão vazios (na primeira execução antes de aplicar).
        // Se já estiver preenchido com o item esperado, aceitar com segurança para suportar
        // idempotência e segunda execução. Se divergente, bloqueio prévio.
        var curSku = String(
          (recLanc.getString
            ? recLanc.getString('sku')
            : recLanc.get
              ? recLanc.get('sku')
              : recLanc.sku) || '',
        ).trim()
        var curProduto = String(
          (recLanc.getString
            ? recLanc.getString('produto')
            : recLanc.get
              ? recLanc.get('produto')
              : recLanc.produto) || '',
        ).trim()

        if (curSku && curProduto) {
          var msgAmbosPreenchidos =
            'bloqueio_previo: lancamento id=' + targetId + ' check=sku_e_produto_ambos_preenchidos'
          console.error('[religar_orfaos_ponte] ' + msgAmbosPreenchidos)
          return {
            abortado: true,
            status: 400,
            error: msgAmbosPreenchidos,
          }
        }

        if (itemColecao === 'skus') {
          if (curSku && curSku !== cOrigemId) {
            var msgSkuDivergente =
              'bloqueio_previo: lancamento id=' +
              targetId +
              ' check=sku_divergente (esperado "' +
              cOrigemId +
              '", encontrado "' +
              curSku +
              '")'
            console.error('[religar_orfaos_ponte] ' + msgSkuDivergente)
            return {
              abortado: true,
              status: 400,
              error: msgSkuDivergente,
            }
          }
          if (curProduto) {
            var msgProdInesperado =
              'bloqueio_previo: lancamento id=' +
              targetId +
              ' check=produto_preenchido_quando_esperado_sku'
            console.error('[religar_orfaos_ponte] ' + msgProdInesperado)
            return {
              abortado: true,
              status: 400,
              error: msgProdInesperado,
            }
          }
        } else if (itemColecao === 'produtos') {
          if (curProduto && curProduto !== cOrigemId) {
            var msgProdDivergente =
              'bloqueio_previo: lancamento id=' +
              targetId +
              ' check=produto_divergente (esperado "' +
              cOrigemId +
              '", encontrado "' +
              curProduto +
              '")'
            console.error('[religar_orfaos_ponte] ' + msgProdDivergente)
            return {
              abortado: true,
              status: 400,
              error: msgProdDivergente,
            }
          }
          if (curSku) {
            var msgSkuInesperado =
              'bloqueio_previo: lancamento id=' +
              targetId +
              ' check=sku_preenchido_quando_esperado_produto'
            console.error('[religar_orfaos_ponte] ' + msgSkuInesperado)
            return {
              abortado: true,
              status: 400,
              error: msgSkuInesperado,
            }
          }
        }

        // Check (d): na primeira execução (quando sku e produto ainda estão vazios),
        // NÃO pode existir movimento em movimentacoes_estoque com origem='nfe' e documento = targetId
        var jaExisteMov = false
        try {
          var mFilt = $app.findRecordsByFilter(
            'movimentacoes_estoque',
            'origem = "nfe" && documento = {:docId}',
            '',
            1,
            0,
            { docId: targetId },
          )
          if (mFilt && mFilt.length > 0) {
            jaExisteMov = true
          }
        } catch (_) {}

        if (!isSegundaExecucao && !curSku && !curProduto && jaExisteMov) {
          var msgMovInesperado =
            'bloqueio_previo: lancamento id=' +
            targetId +
            ' check=movimento_ja_existente_antes_do_reparo'
          console.error('[religar_orfaos_ponte] ' + msgMovInesperado)
          return {
            abortado: true,
            status: 400,
            error: msgMovInesperado,
          }
        }

        mapRecords[targetId] = recLanc
        mapConta[targetId] = contaRec
        mapItem[targetId] = {
          record: itemResolvido,
          colecao: itemColecao,
        }
      }

      // STEP 3 — DRY RUN COM VALORES LIDOS:
      // Sem escrever, reporte por lançamento:
      // id, descrição lida do registro, código da conta, origem_id resolvido,
      // código do item via espelho, flag validado, peso_total, unidade do item e valor.
      // Loga uma linha de resumo [religar_orfaos_ponte] com os três ids, o valor total e os itens resolvidos.
      var analiseLinhas = []
      var elegiveisLink = 0
      var valorTotal = 0
      var itensResolvidosResumo = []

      for (var j = 0; j < targetList.length; j++) {
        var tDef = targetList[j]
        var rLanc = mapRecords[tDef.id]
        var rConta = mapConta[tDef.id]
        var rItemObj = mapItem[tDef.id]
        var rItem = rItemObj.record
        var rItemCol = rItemObj.colecao

        var rId = String(rLanc.id)
        var rDesc = String(
          (rLanc.getString
            ? rLanc.getString('descricao')
            : rLanc.get
              ? rLanc.get('descricao')
              : rLanc.descricao) || '',
        )
        var rValidado = rLanc.getBool
          ? rLanc.getBool('validado')
          : Boolean(rLanc.get ? rLanc.get('validado') : rLanc.validado)
        var rValor = Number(rLanc.get ? rLanc.get('valor') : rLanc.valor) || 0
        var rPesoTotal = Number(rLanc.get ? rLanc.get('peso_total') : rLanc.peso_total) || 0
        var rQtd = Number(rLanc.get ? rLanc.get('qtd') : rLanc.qtd) || 0
        var rFilial = String(
          (rLanc.getString
            ? rLanc.getString('filial')
            : rLanc.get
              ? rLanc.get('filial')
              : rLanc.filial) || '',
        )
        var rData = rLanc.get ? rLanc.get('data') : rLanc.data

        valorTotal += rValor

        var contaCodigo = String(
          (rConta.getString
            ? rConta.getString('codigo')
            : rConta.get
              ? rConta.get('codigo')
              : rConta.codigo) || '',
        )
        var contaOrigemId = String(
          (rConta.getString
            ? rConta.getString('origem_id')
            : rConta.get
              ? rConta.get('origem_id')
              : rConta.origem_id) || '',
        ).trim()

        var itemCodigo = String(
          (rItem.getString
            ? rItem.getString('codigo')
            : rItem.get
              ? rItem.get('codigo')
              : rItem.codigo) || '',
        )
        var itemNome = String(
          (rItem.getString
            ? rItem.getString('item')
            : rItem.get
              ? rItem.get('item')
              : rItem.item) ||
            (rItem.getString
              ? rItem.getString('nome')
              : rItem.get
                ? rItem.get('nome')
                : rItem.nome) ||
            '',
        )
        var itemUnidade = String(
          (rItem.getString
            ? rItem.getString('unidade_contagem')
            : rItem.get
              ? rItem.get('unidade_contagem')
              : rItem.unidade_contagem) ||
            (rItem.getString
              ? rItem.getString('unidade_compra')
              : rItem.get
                ? rItem.get('unidade_compra')
                : rItem.unidade_compra) ||
            '',
        )

        var curSkuVal = String(
          (rLanc.getString ? rLanc.getString('sku') : rLanc.get ? rLanc.get('sku') : rLanc.sku) ||
            '',
        ).trim()
        var curProdVal = String(
          (rLanc.getString
            ? rLanc.getString('produto')
            : rLanc.get
              ? rLanc.get('produto')
              : rLanc.produto) || '',
        ).trim()

        var jaLinkado =
          (rItemCol === 'skus' && curSkuVal === contaOrigemId) ||
          (rItemCol === 'produtos' && curProdVal === contaOrigemId)

        if (!jaLinkado) {
          elegiveisLink++
        }

        itensResolvidosResumo.push(
          rId + '->' + rItemCol + ':' + contaOrigemId + '(' + itemCodigo + ')',
        )

        analiseLinhas.push({
          id: rId,
          descricao: rDesc,
          contaCodigo: contaCodigo,
          origemId: contaOrigemId,
          itemColecao: rItemCol,
          itemCodigo: itemCodigo,
          itemNome: itemNome,
          validado: rValidado,
          pesoTotal: rPesoTotal,
          qtd: rQtd,
          filial: rFilial,
          data: rData,
          itemUnidade: itemUnidade,
          valor: rValor,
          jaLinkado: jaLinkado,
        })
      }

      valorTotal = Math.round(valorTotal * 100) / 100

      // Log de resumo do dry run
      console.log(
        '[religar_orfaos_ponte] resumo ids=' +
          targetList.map((x) => x.id).join(',') +
          ' valor_total=' +
          valorTotal.toFixed(2) +
          ' elegiveis_link=' +
          elegiveisLink +
          ' itens=' +
          itensResolvidosResumo.join(' | '),
      )

      if (dryRun) {
        return {
          abortado: false,
          dryRun: true,
          valorTotal: valorTotal,
          elegiveisLink: elegiveisLink,
          linhas: analiseLinhas,
        }
      }

      // STEP 4 — APLICAR SÓ O LINK:
      // Para cada lançamento grave APENAS o campo sku quando o espelho aponta para skus,
      // ou o campo produto quando aponta para produtos.
      // NUNCA alterar validado, tipo_mov, valor, peso_total, qtd, filial, data, conta ou qualquer outro campo.
      var linksGravados = []
      var movimentosCriados = []

      for (var k = 0; k < analiseLinhas.length; k++) {
        var linha = analiseLinhas[k]

        if (!linha.jaLinkado) {
          try {
            var recParaLink = $app.findRecordById('lancamentos', linha.id)
            var currentSkuInDb = String(
              (recParaLink.getString
                ? recParaLink.getString('sku')
                : recParaLink.get
                  ? recParaLink.get('sku')
                  : recParaLink.sku) || '',
            ).trim()
            var currentProdInDb = String(
              (recParaLink.getString
                ? recParaLink.getString('produto')
                : recParaLink.get
                  ? recParaLink.get('produto')
                  : recParaLink.produto) || '',
            ).trim()

            if (linha.itemColecao === 'skus' && !currentSkuInDb) {
              recParaLink.set('sku', linha.origemId)
              $app.save(recParaLink)

              console.log(
                '[religar_orfaos_ponte] link_aplicado: lancamento=' +
                  linha.id +
                  ' sku=' +
                  linha.origemId +
                  ' (' +
                  linha.itemNome +
                  ')',
              )

              linksGravados.push({
                id: linha.id,
                campo: 'sku',
                valorGravado: linha.origemId,
                itemNome: linha.itemNome,
              })
            } else if (linha.itemColecao === 'produtos' && !currentProdInDb) {
              recParaLink.set('produto', linha.origemId)
              $app.save(recParaLink)

              console.log(
                '[religar_orfaos_ponte] link_aplicado: lancamento=' +
                  linha.id +
                  ' produto=' +
                  linha.origemId +
                  ' (' +
                  linha.itemNome +
                  ')',
              )

              linksGravados.push({
                id: linha.id,
                campo: 'produto',
                valorGravado: linha.origemId,
                itemNome: linha.itemNome,
              })
            }
          } catch (errLink) {
            console.error(
              '[religar_orfaos_ponte] Erro ao gravar link em ' + linha.id + ':',
              errLink,
            )
          }
        }

        // STEP 5 — MOVIMENTO DE ESTOQUE (conforme molde reparo_frexco_841465.js):
        // Para os lançamentos com validado == true:
        // Antes de criar qualquer movimento, checar se já existe movimento com a mesma origem e documento e pular se existir.
        // Lançamentos com validado == false recebem somente o link e NÃO geram movimento.
        if (linha.validado) {
          var targetLancId = linha.id
          var targetItemOrigemId = linha.origemId
          var targetItemColecao = linha.itemColecao

          var jaTemMovEstoque = false
          var movRecJaExiste = null
          try {
            var checagemMov = $app.findRecordsByFilter(
              'movimentacoes_estoque',
              'origem = "nfe" && documento = {:docId}',
              '',
              1,
              0,
              { docId: targetLancId },
            )
            if (checagemMov && checagemMov.length > 0) {
              jaTemMovEstoque = true
              movRecJaExiste = checagemMov[0]
            }
          } catch (errCheckMov) {
            console.warn('[religar_orfaos_ponte] Erro checando mov existente:', errCheckMov)
          }

          if (!jaTemMovEstoque) {
            try {
              var quant = 1
              if (linha.pesoTotal > 0) {
                quant = linha.pesoTotal
              } else if (linha.qtd > 0) {
                quant = linha.qtd
              }

              // Unidade de contagem do item
              var unidContagem = linha.itemUnidade || ''

              // Filial relation ID
              var filialRelationId = ''
              if (linha.filial) {
                try {
                  var filById = $app.findRecordById('filiais', String(linha.filial))
                  if (filById) filialRelationId = filById.id
                } catch (_) {
                  try {
                    var filByName = $app.findFirstRecordByData(
                      'filiais',
                      'nome',
                      String(linha.filial),
                    )
                    if (filByName) filialRelationId = filByName.id
                  } catch (_) {}
                }
              }

              if (filialRelationId) {
                var movCollection = $app.findCollectionByNameOrId('movimentacoes_estoque')
                var newMov = new Record(movCollection)

                if (targetItemColecao === 'skus') {
                  newMov.set('item_tipo', 'sku')
                  newMov.set('item_sku', targetItemOrigemId)
                } else {
                  newMov.set('item_tipo', 'produto')
                  newMov.set('item_produto', targetItemOrigemId)
                }

                newMov.set('tipo', 'entrada')
                newMov.set('origem', 'nfe')
                newMov.set('quantidade', quant)
                newMov.set('unidade', unidContagem)
                newMov.set('filial', filialRelationId)
                newMov.set('data', linha.data)
                newMov.set('documento', targetLancId)
                newMov.set(
                  'observacao',
                  'Compra validada via lançamento id=' + targetLancId + ' (reparo órfãos ponte)',
                )

                $app.save(newMov)

                // Ler saldo resultante
                var reloadedMov = $app.findRecordById('movimentacoes_estoque', newMov.id)
                var saldoResult = reloadedMov.get
                  ? reloadedMov.get('saldo_resultante')
                  : reloadedMov.saldo_resultante

                console.log(
                  '[religar_orfaos_ponte] movimento_criado: mov_id=' +
                    newMov.id +
                    ' lancamento=' +
                    targetLancId +
                    ' item=' +
                    targetItemOrigemId +
                    ' quantidade=' +
                    quant +
                    ' unidade=' +
                    unidContagem +
                    ' saldo_resultante=' +
                    saldoResult,
                )

                movimentosCriados.push({
                  movimentoId: newMov.id,
                  lancamentoId: targetLancId,
                  itemId: targetItemOrigemId,
                  itemColecao: targetItemColecao,
                  quantidade: quant,
                  unidade: unidContagem,
                  saldoResultante: saldoResult,
                  jaExistia: false,
                })
              } else {
                console.warn(
                  '[religar_orfaos_ponte] Filial não mapeada para lancamento id=' + targetLancId,
                )
              }
            } catch (errCreate) {
              console.error(
                '[religar_orfaos_ponte] Erro ao criar movimentação de estoque para ' +
                  targetLancId +
                  ':',
                errCreate,
              )
            }
          } else if (movRecJaExiste) {
            var quantExist = movRecJaExiste.get
              ? movRecJaExiste.get('quantidade')
              : movRecJaExiste.quantidade
            var saldoExist = movRecJaExiste.get
              ? movRecJaExiste.get('saldo_resultante')
              : movRecJaExiste.saldo_resultante
            var unidExist = movRecJaExiste.getString
              ? movRecJaExiste.getString('unidade')
              : movRecJaExiste.unidade

            movimentosCriados.push({
              movimentoId: movRecJaExiste.id,
              lancamentoId: targetLancId,
              itemId: targetItemOrigemId,
              itemColecao: targetItemColecao,
              quantidade: quantExist,
              unidade: unidExist,
              saldoResultante: saldoExist,
              jaExistia: true,
            })
          }
        } else {
          console.log(
            '[religar_orfaos_ponte] lancamento id=' +
              linha.id +
              ' nao validado: movimento aguarda validacao.',
          )
        }
      }

      // STEP 6 — VERIFICAÇÃO PÓS-APLICAÇÃO:
      // Releia cada lançamento e reporte o sku/produto resultante.
      // Para cada movimento criado confirme quantidade número real maior que zero e
      // saldo_resultante diferente de zero, reportando os dois valores.
      // Loga uma linha [religar_orfaos_ponte] verificacao por lançamento com código do item, quantidade, unidade e saldo resultante.
      var verificacaoResultados = []

      for (var v = 0; v < targetList.length; v++) {
        var vDef = targetList[v]
        var freshLanc = $app.findRecordById('lancamentos', vDef.id)
        var freshSku = String(
          (freshLanc.getString
            ? freshLanc.getString('sku')
            : freshLanc.get
              ? freshLanc.get('sku')
              : freshLanc.sku) || '',
        ).trim()
        var freshProduto = String(
          (freshLanc.getString
            ? freshLanc.getString('produto')
            : freshLanc.get
              ? freshLanc.get('produto')
              : freshLanc.produto) || '',
        ).trim()
        var freshValidado = freshLanc.getBool
          ? freshLanc.getBool('validado')
          : Boolean(freshLanc.get ? freshLanc.get('validado') : freshLanc.validado)

        var freshMovs = []
        try {
          freshMovs =
            $app.findRecordsByFilter(
              'movimentacoes_estoque',
              'origem = "nfe" && documento = {:docId}',
              '-created',
              5,
              0,
              { docId: vDef.id },
            ) || []
        } catch (_) {}

        var movValido = false
        var movInfo = null
        if (freshMovs.length > 0) {
          var m0 = freshMovs[0]
          var mQtd = Number(m0.get ? m0.get('quantidade') : m0.quantidade) || 0
          var mSaldo = Number(m0.get ? m0.get('saldo_resultante') : m0.saldo_resultante) || 0
          var mUnidade = String(
            (m0.getString ? m0.getString('unidade') : m0.get ? m0.get('unidade') : m0.unidade) ||
              '',
          )
          var mItemSku = String(
            (m0.getString ? m0.getString('item_sku') : m0.get ? m0.get('item_sku') : m0.item_sku) ||
              '',
          )
          var mItemProd = String(
            (m0.getString
              ? m0.getString('item_produto')
              : m0.get
                ? m0.get('item_produto')
                : m0.item_produto) || '',
          )

          if (mQtd > 0 && mSaldo !== 0) {
            movValido = true
          }

          movInfo = {
            id: m0.id,
            quantidade: mQtd,
            saldoResultante: mSaldo,
            unidade: mUnidade,
            itemSku: mItemSku,
            itemProduto: mItemProd,
            valido: movValido,
          }
        }

        var itemCodigoVerif = vDef.contaCodigo

        console.log(
          '[religar_orfaos_ponte] verificacao lancamento=' +
            vDef.id +
            ' codigo_item=' +
            itemCodigoVerif +
            ' sku_resultante="' +
            freshSku +
            '" produto_resultante="' +
            freshProduto +
            '" validado=' +
            freshValidado +
            ' mov_encontrado=' +
            Boolean(movInfo) +
            (movInfo
              ? ' quantidade=' +
                movInfo.quantidade +
                ' unidade=' +
                movInfo.unidade +
                ' saldo_resultante=' +
                movInfo.saldoResultante
              : ' aguarda_validacao=' + !freshValidado),
        )

        verificacaoResultados.push({
          id: vDef.id,
          skuResultante: freshSku,
          produtoResultante: freshProduto,
          validado: freshValidado,
          movimento: movInfo,
        })
      }

      return {
        abortado: false,
        dryRun: false,
        valorTotal: valorTotal,
        linksGravados: linksGravados,
        movimentosCriados: movimentosCriados,
        verificacao: verificacaoResultados,
      }
    }

    // Execução 1
    var resExec1 = executarOperacao(false)
    if (resExec1.abortado) {
      return e.json(resExec1.status || 400, {
        success: false,
        error: resExec1.error,
      })
    }

    if (dryRun) {
      return e.json(200, {
        success: true,
        dryRun: true,
        execucao1: resExec1,
      })
    }

    // STEP 7 — IDEMPOTÊNCIA:
    // Rode a mesma operação uma segunda vez no mesmo request e reporte
    // zero links gravados, zero movimentos criados, estado inalterado.
    // Loga uma linha [religar_orfaos_ponte] segunda_execucao com essa prova.
    var resExec2 = executarOperacao(true)
    var linksSegunda = resExec2.linksGravados ? resExec2.linksGravados.length : 0
    var movsNovosSegunda = 0
    if (resExec2.movimentosCriados) {
      for (var sIdx = 0; sIdx < resExec2.movimentosCriados.length; sIdx++) {
        if (!resExec2.movimentosCriados[sIdx].jaExistia) {
          movsNovosSegunda++
        }
      }
    }
    var estadoInalterado = linksSegunda === 0 && movsNovosSegunda === 0

    var logSegundaExecucao =
      '[religar_orfaos_ponte] segunda_execucao: links_gravados=' +
      linksSegunda +
      ' movimentos_novos=' +
      movsNovosSegunda +
      ' estado_inalterado=' +
      estadoInalterado
    console.log(logSegundaExecucao)

    return e.json(200, {
      success: true,
      dryRun: false,
      primeiraExecucao: resExec1,
      segundaExecucao: {
        linksGravados: linksSegunda,
        movimentosCriados: movsNovosSegunda,
        estadoInalterado: estadoInalterado,
      },
    })
  } catch (fatalErr) {
    console.error('[religar_orfaos_ponte] Erro catastrófico no endpoint:', fatalErr)
    return e.json(500, {
      success: false,
      error:
        'Erro fatal no reparo: ' +
        String(fatalErr && fatalErr.message ? fatalErr.message : fatalErr),
    })
  }
})
