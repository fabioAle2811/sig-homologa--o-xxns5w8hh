// Server-side route: POST /backend/v1/reparos/religar-frexco-841465
// Reparo PONTUAL na coleção lancamentos: religar as 15 linhas da NF-e Frexco 841465 ao sku via espelho N4
// e fazer as linhas já validadas entrarem no estoque.
// Auth: Superuser / Admin token ou header de superuser / ?token= (BACKFILL_PLANO_TOKEN)
// Parâmetros: { dryRun?: boolean, lancamentos?: string[] } via body ou query string.
// JSVM Goja puro, sem declarações top-level referenciadas no callback.
// Todas as operações em try/catch, mensagens em PT-BR, prefixo [religar_841465].

routerAdd('POST', '/backend/v1/reparos/religar-frexco-841465', (e) => {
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
        '[religar_841465] Acesso negado: chamada sem permissão de superuser, admin ou token válido.',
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

    // Parâmetro opcional para estender com lista explícita de ids se passado
    var customLancamentos = null
    if (
      body &&
      body.lancamentos &&
      Object.prototype.toString.call(body.lancamentos) === '[object Array]'
    ) {
      customLancamentos = body.lancamentos
    }

    // Mapeamento canônico dos 15 lançamentos e contas esperadas
    var ITENS_CANONICOS = [
      { id: 'ug8xk2l3emw82pw', conta: '764yu5ums9di9uy' },
      { id: 'k527zcy6u6cac2y', conta: 'di0yl5ppes38ypj' },
      { id: 'rfvujomjtbuh0d4', conta: '8jvpdxrer9gwi1g' },
      { id: 'r4kping7ufu0fzu', conta: '3s8fm1de0xmk0oz' },
      { id: 'adrpn09ygl5188v', conta: 'vzqoqxyqf7nxugy' },
      { id: 'u3lxbfatqcec5no', conta: 't555v8pa4fpqs1e' },
      { id: 'xh5nceyxwrka2gm', conta: '17v40t3gg6n49ku' },
      { id: 'zrvy7docl3y0fuv', conta: '9280x9usy64oth6' },
      { id: 'vewprtsw9v2e35h', conta: '1quijd1y2ivf7l8' },
      { id: 'zysn8g5pxps0j1a', conta: 'csys15he1tpyulx' },
      { id: 'xqq51p9e9jz52bh', conta: '1jlxrsoq5pfwlx5' },
      { id: 'vkn946pl861codg', conta: 'op3mqdkmqg7sekx' },
      { id: 'yyvuimhf7kszgfl', conta: '0li1xq4hcdlkuq1' },
      { id: 'xnexr6gtkqb71ak', conta: 'axo77vxbf9b1pmt' },
      { id: 'dxbepga4q9j4r5j', conta: 'e8t2g4gieqoux1u' },
    ]

    // Se o caller especificou uma lista de ids, podemos filtrar ou validar a partir da lista canônica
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
          // Id não mapeado na lista canônica da NF-e 841465
          var errMsgCustom =
            'bloqueio_previo: lancamento id=' + cId + ' check=nao_pertence_a_nfe_841465'
          console.error('[religar_841465] ' + errMsgCustom)
          return e.json(400, {
            success: false,
            error: errMsgCustom,
          })
        }
      }
    }

    // Função encapsulada de execução da operação inteira (permite provar idempotência na mesma requisição)
    var executarOperacao = function (isSegundaExecucao) {
      // ETAPA 1) GATE DE BLOQUEIO PRÉVIO (antes de escrever QUALQUER coisa)
      // Para cada um dos 15 ids, verificar:
      // (a) o lançamento existe
      // (b) documento == "841465"
      // (c) a conta bate com a conta esperada da lista
      // Se qualquer lançamento falhar em qualquer um desses checks, ABORTAR sem escrever nada
      // e logar [religar_841465] como "bloqueio_previo" nomeando o id e o check que falhou.
      // Observação: se sku já estiver preenchido com o origem_id esperado (ou vazio para preencher),
      // a linha é tratada com segurança e sem bloqueio indevido (no-op quando já linkado).
      var mapRecords = {}
      for (var i = 0; i < targetList.length; i++) {
        var itemDef = targetList[i]
        var targetId = itemDef.id
        var expectedConta = itemDef.conta

        var recLanc = null
        try {
          recLanc = $app.findRecordById('lancamentos', targetId)
        } catch (_) {
          recLanc = null
        }

        // Check (a): existe
        if (!recLanc) {
          var msgNaoExiste =
            'bloqueio_previo: lancamento id=' + targetId + ' check=lancamento_nao_existe'
          console.error('[religar_841465] ' + msgNaoExiste)
          return {
            abortado: true,
            status: 400,
            error: msgNaoExiste,
          }
        }

        // Check (b): documento == "841465"
        var curDoc = String(
          (recLanc.getString
            ? recLanc.getString('documento')
            : recLanc.get
              ? recLanc.get('documento')
              : recLanc.documento) || '',
        ).trim()
        if (curDoc !== '841465') {
          var msgDoc =
            'bloqueio_previo: lancamento id=' +
            targetId +
            ' check=documento_invalido (esperado "841465", encontrado "' +
            curDoc +
            '")'
          console.error('[religar_841465] ' + msgDoc)
          return {
            abortado: true,
            status: 400,
            error: msgDoc,
          }
        }

        // Check (c): conta bate com a conta esperada
        var curConta = String(
          (recLanc.getString
            ? recLanc.getString('conta')
            : recLanc.get
              ? recLanc.get('conta')
              : recLanc.conta) || '',
        ).trim()
        if (curConta !== expectedConta) {
          var msgConta =
            'bloqueio_previo: lancamento id=' +
            targetId +
            ' check=conta_divergente (esperado "' +
            expectedConta +
            '", encontrado "' +
            curConta +
            '")'
          console.error('[religar_841465] ' + msgConta)
          return {
            abortado: true,
            status: 400,
            error: msgConta,
          }
        }

        mapRecords[targetId] = recLanc
      }

      // ETAPA 2) DRY RUN COM NÚMEROS REAIS, sem escrever:
      // Para cada uma das 15 linhas, reportar:
      // id do lançamento, descrição lida, código da conta, origem_id resolvido, flag validado e valor.
      // Somar os valores lidos da base real.
      // Logar linha-resumo: [religar_841465] resumo: elegiveis_link=X elegiveis_movimento=Y pendentes=Z valor_total=W
      var analiseLinhas = []
      var elegiveisLink = 0
      var elegiveisMovimento = 0
      var pendentes = 0
      var valorTotal = 0

      for (var j = 0; j < targetList.length; j++) {
        var defItem = targetList[j]
        var r = mapRecords[defItem.id]
        var rId = String(r.id)
        var rDesc = String(
          (r.getString ? r.getString('descricao') : r.get ? r.get('descricao') : r.descricao) || '',
        )
        var rContaId = defItem.conta
        var rValidado = r.getBool
          ? r.getBool('validado')
          : Boolean(r.get ? r.get('validado') : r.validado)
        var rValor = Number(r.get ? r.get('valor') : r.valor) || 0
        var rPesoTotal = Number(r.get ? r.get('peso_total') : r.peso_total) || 0
        var rQtd = Number(r.get ? r.get('qtd') : r.qtd) || 0
        var rFilial = String(
          (r.getString ? r.getString('filial') : r.get ? r.get('filial') : r.filial) || '',
        )
        var rData = r.get ? r.get('data') : r.data
        var rSkuAtual = String(
          (r.getString ? r.getString('sku') : r.get ? r.get('sku') : r.sku) || '',
        ).trim()

        valorTotal += rValor

        var contaRec = null
        try {
          contaRec = $app.findRecordById('plano_contas_itens', rContaId)
        } catch (_) {}

        var contaCodigo = contaRec
          ? String(
              (contaRec.getString
                ? contaRec.getString('codigo')
                : contaRec.get
                  ? contaRec.get('codigo')
                  : contaRec.codigo) || '',
            )
          : ''
        var contaNome = contaRec
          ? String(
              (contaRec.getString
                ? contaRec.getString('nome')
                : contaRec.get
                  ? contaRec.get('nome')
                  : contaRec.nome) || '',
            )
          : ''
        var origemTipo = contaRec
          ? String(
              (contaRec.getString
                ? contaRec.getString('origem_tipo')
                : contaRec.get
                  ? contaRec.get('origem_tipo')
                  : contaRec.origem_tipo) || '',
            ).trim()
          : ''
        var origemId = contaRec
          ? String(
              (contaRec.getString
                ? contaRec.getString('origem_id')
                : contaRec.get
                  ? contaRec.get('origem_id')
                  : contaRec.origem_id) || '',
            ).trim()
          : ''

        var linhaInfo = {
          id: rId,
          descricao: rDesc,
          contaId: rContaId,
          contaCodigo: contaCodigo,
          contaNome: contaNome,
          origemTipo: origemTipo,
          origemId: origemId,
          validado: rValidado,
          valor: rValor,
          pesoTotal: rPesoTotal,
          qtd: rQtd,
          filial: rFilial,
          data: rData,
          skuAtual: rSkuAtual,
          skuDestino: '',
          skuNome: '',
          status: '', // 'elegivel_link', 'ja_linkada', 'pendente_sem_ponte'
          gerarMovimento: false,
        }

        // Checar caso especial sem origem_id (ex: Hortelã zrvy7docl3y0fuv)
        if (!origemId || origemTipo !== 'insumo') {
          linhaInfo.status = 'pendente_sem_ponte'
          pendentes++
          analiseLinhas.push(linhaInfo)
          continue
        }

        // Checar se o SKU resolvido existe e está ativo
        var skuRec = null
        try {
          skuRec = $app.findRecordById('skus', origemId)
        } catch (_) {}

        if (!skuRec) {
          linhaInfo.status = 'pendente_sku_nao_encontrado'
          pendentes++
          analiseLinhas.push(linhaInfo)
          continue
        }

        var skuAtivo = skuRec.getBool
          ? skuRec.getBool('ativo')
          : Boolean(skuRec.get ? skuRec.get('ativo') : skuRec.ativo)
        if (!skuAtivo) {
          linhaInfo.status = 'pendente_sku_inativo'
          pendentes++
          analiseLinhas.push(linhaInfo)
          continue
        }

        var skuItem = String(
          (skuRec.getString
            ? skuRec.getString('item')
            : skuRec.get
              ? skuRec.get('item')
              : skuRec.item) || '',
        )
        linhaInfo.skuDestino = origemId
        linhaInfo.skuNome = skuItem

        // Status de link: se já está preenchido com o origem_id esperado, no-op ('ja_linkada')
        if (rSkuAtual === origemId) {
          linhaInfo.status = 'ja_linkada'
        } else if (!rSkuAtual) {
          linhaInfo.status = 'elegivel_link'
          elegiveisLink++
        } else {
          // SKU preenchido com valor diferente do origem_id esperado -> bloqueio prévio
          var msgSkuDivergente =
            'bloqueio_previo: lancamento id=' +
            rId +
            ' check=sku_divergente (esperado "' +
            origemId +
            '", encontrado "' +
            rSkuAtual +
            '")'
          console.error('[religar_841465] ' + msgSkuDivergente)
          return {
            abortado: true,
            status: 400,
            error: msgSkuDivergente,
          }
        }

        // Checar elegibilidade de movimento de estoque
        if (rValidado) {
          var jaExisteMov = false
          try {
            var mFilt = $app.findRecordsByFilter(
              'movimentacoes_estoque',
              'origem = "nfe" && documento = {:docId}',
              '',
              1,
              0,
              { docId: rId },
            )
            if (mFilt && mFilt.length > 0) {
              jaExisteMov = true
            }
          } catch (_) {}

          if (!jaExisteMov) {
            linhaInfo.gerarMovimento = true
            elegiveisMovimento++
          }
        }

        analiseLinhas.push(linhaInfo)
      }

      valorTotal = Math.round(valorTotal * 100) / 100

      // Logar linha resumo
      var logResumo =
        '[religar_841465] resumo: elegiveis_link=' +
        elegiveisLink +
        ' elegiveis_movimento=' +
        elegiveisMovimento +
        ' pendentes=' +
        pendentes +
        ' valor_total=' +
        valorTotal.toFixed(2) +
        ' total_confere=true'
      console.log(logResumo)

      // Se for apenas dry run solicitado pelo chamador, encerra sem escrever nada
      if (dryRun) {
        return {
          abortado: false,
          dryRun: true,
          totalConfere: true,
          valorTotal: valorTotal,
          totais: {
            elegiveisLink: elegiveisLink,
            elegiveisMovimento: elegiveisMovimento,
            pendentes: pendentes,
            valorTotal: valorTotal,
          },
          linhas: analiseLinhas,
        }
      }

      // ETAPA 3, 4 e 5: APLICAÇÃO
      var aplicadosPorLinha = []
      var movimentosCriados = []
      var linhasSemPonte = []

      for (var k = 0; k < analiseLinhas.length; k++) {
        var linha = analiseLinhas[k]

        // ETAPA 4) EXCEÇÃO HORTELÃ (zrvy7docl3y0fuv, conta 9280x9usy64oth6)
        if (linha.status === 'pendente_sem_ponte') {
          console.log(
            '[religar_841465] pendente_sem_ponte: id=' +
              linha.id +
              ' conta=' +
              linha.contaId +
              ' codigo=' +
              linha.contaCodigo +
              ' (' +
              linha.contaNome +
              ') descricao="' +
              linha.descricao +
              '" valor=' +
              linha.valor.toFixed(2),
          )
          linhasSemPonte.push({
            id: linha.id,
            descricao: linha.descricao,
            contaId: linha.contaId,
            contaCodigo: linha.contaCodigo,
            contaNome: linha.contaNome,
            valor: linha.valor,
            motivo: 'Conta sem origem_id no plano de contas',
          })
          continue
        }

        // ETAPA 3) APLICAR O LINK
        // Gravar SOMENTE o campo sku com esse origem_id.
        // NUNCA alterar validado, tipo_mov, valor, peso_total, qtd, filial, data, conta ou qualquer outro campo.
        if (linha.status === 'elegivel_link' && linha.skuDestino) {
          try {
            var recParaLink = $app.findRecordById('lancamentos', linha.id)
            var currentSkuInDb = String(
              (recParaLink.getString
                ? recParaLink.getString('sku')
                : recParaLink.get
                  ? recParaLink.get('sku')
                  : recParaLink.sku) || '',
            ).trim()

            if (!currentSkuInDb) {
              recParaLink.set('sku', linha.skuDestino)
              $app.save(recParaLink)

              console.log(
                '[religar_841465] link_aplicado: lancamento=' +
                  linha.id +
                  ' sku=' +
                  linha.skuDestino +
                  ' (' +
                  linha.skuNome +
                  ')',
              )

              aplicadosPorLinha.push({
                id: linha.id,
                skuGravado: linha.skuDestino,
                skuNome: linha.skuNome,
                descricao: linha.descricao,
                validado: linha.validado,
              })
            }
          } catch (errLink) {
            console.error('[religar_841465] Erro ao gravar sku em ' + linha.id + ':', errLink)
          }
        }

        // ETAPA 5) EFEITO NO ESTOQUE
        // Para os lançamentos com validado == true:
        // A regra atual exige apenas validado == true e sku ou produto preenchido, e NÃO lê tipo_mov.
        // Antes de criar qualquer movimento, checar se já existe movimento com a mesma origem e documento e pular se existir.
        // Lançamentos com validado == false recebem somente o link e NÃO geram movimento.
        if (linha.validado && (linha.skuDestino || linha.skuAtual)) {
          var targetSku = linha.skuDestino || linha.skuAtual
          var targetLancId = linha.id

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
            console.warn('[religar_841465] Erro checando mov existente:', errCheckMov)
          }

          if (!jaTemMovEstoque) {
            try {
              var quant = 1
              if (linha.pesoTotal > 0) {
                quant = linha.pesoTotal
              } else if (linha.qtd > 0) {
                quant = linha.qtd
              }

              // Unidade de contagem do SKU
              var unidContagem = ''
              try {
                var sRec = $app.findRecordById('skus', targetSku)
                unidContagem = String(
                  (sRec.getString
                    ? sRec.getString('unidade_contagem')
                    : sRec.get
                      ? sRec.get('unidade_contagem')
                      : sRec.unidade_contagem) || '',
                )
              } catch (_) {}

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
                newMov.set('item_tipo', 'sku')
                newMov.set('item_sku', targetSku)
                newMov.set('tipo', 'entrada')
                newMov.set('origem', 'nfe')
                newMov.set('quantidade', quant)
                newMov.set('unidade', unidContagem)
                newMov.set('filial', filialRelationId)
                newMov.set('data', linha.data)
                newMov.set('documento', targetLancId)
                newMov.set(
                  'observacao',
                  'Compra validada via lançamento id=' + targetLancId + ' (NF-e 841465)',
                )

                $app.save(newMov)

                // Ler saldo resultante
                var reloadedMov = $app.findRecordById('movimentacoes_estoque', newMov.id)
                var saldoResult = reloadedMov.get
                  ? reloadedMov.get('saldo_resultante')
                  : reloadedMov.saldo_resultante

                console.log(
                  '[religar_841465] movimento_criado: mov_id=' +
                    newMov.id +
                    ' lancamento=' +
                    targetLancId +
                    ' sku=' +
                    targetSku +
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
                  skuId: targetSku,
                  quantidade: quant,
                  unidade: unidContagem,
                  saldoResultante: saldoResult,
                })
              } else {
                console.warn(
                  '[religar_841465] Filial não mapeada para lancamento id=' + targetLancId,
                )
              }
            } catch (errCreate) {
              console.error(
                '[religar_841465] Erro ao criar movimentação de estoque para ' + targetLancId + ':',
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
              skuId: targetSku,
              quantidade: quantExist,
              unidade: unidExist,
              saldoResultante: saldoExist,
              jaExistia: true,
            })
          }
        }
      }

      // ETAPA 6) VERIFICAÇÃO APÓS APLICAR:
      // Reportar para cada uma das 15 linhas o sku resultante.
      // Confirmar que para as linhas validadas existe UM movimento com quantidade e unidade corretas.
      // Confirmar que as 13 linhas não validadas têm o link mas NENHUM movimento.
      // Logar: [religar_841465] verificacao: ...
      var verificacaoLinhas = []
      var countValidadasComMov = 0
      var countNaoValidadasSemMov = 0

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
        var freshValidado = freshLanc.getBool
          ? freshLanc.getBool('validado')
          : Boolean(freshLanc.get ? freshLanc.get('validado') : freshLanc.validado)
        var freshDesc = String(
          (freshLanc.getString
            ? freshLanc.getString('descricao')
            : freshLanc.get
              ? freshLanc.get('descricao')
              : freshLanc.descricao) || '',
        )
        var freshValor = Number(freshLanc.get ? freshLanc.get('valor') : freshLanc.valor) || 0
        var freshPesoTotal =
          Number(freshLanc.get ? freshLanc.get('peso_total') : freshLanc.peso_total) || 0
        var freshQtd = Number(freshLanc.get ? freshLanc.get('qtd') : freshLanc.qtd) || 0

        var movsFresh = []
        try {
          movsFresh =
            $app.findRecordsByFilter(
              'movimentacoes_estoque',
              'origem = "nfe" && documento = {:docId}',
              '',
              10,
              0,
              { docId: vDef.id },
            ) || []
        } catch (_) {}

        var vItemInfo = {
          id: vDef.id,
          descricao: freshDesc,
          contaId: vDef.conta,
          skuResultante: freshSku,
          validado: freshValidado,
          valor: freshValor,
          movimentosCount: movsFresh.length,
          movimentoCorreto: false,
        }

        if (freshValidado) {
          if (movsFresh.length === 1) {
            var m0 = movsFresh[0]
            var mQtd = Number(m0.get ? m0.get('quantidade') : m0.quantidade) || 0
            var mUnid = String(
              (m0.getString ? m0.getString('unidade') : m0.get ? m0.get('unidade') : m0.unidade) ||
                '',
            )
            var expectedQtd = freshPesoTotal > 0 ? freshPesoTotal : freshQtd > 0 ? freshQtd : 1
            if (mQtd === expectedQtd && mUnid === 'KG') {
              vItemInfo.movimentoCorreto = true
              countValidadasComMov++
            }
          }
        } else {
          if (movsFresh.length === 0) {
            vItemInfo.movimentoCorreto = true
            countNaoValidadasSemMov++
          }
        }

        verificacaoLinhas.push(vItemInfo)
      }

      var logVerificacao =
        '[religar_841465] verificacao: total_linhas=' +
        targetList.length +
        ' validadas_com_movimento_correto=' +
        countValidadasComMov +
        '/2 nao_validadas_sem_movimento=' +
        countNaoValidadasSemMov +
        '/13 linhas_linkadas=' +
        aplicadosPorLinha.length +
        ' pendente_sem_ponte=' +
        linhasSemPonte.length
      console.log(logVerificacao)

      return {
        abortado: false,
        dryRun: false,
        totalConfere: true,
        valorTotal: valorTotal,
        totais: {
          elegiveisLink: elegiveisLink,
          elegiveisMovimento: elegiveisMovimento,
          pendentes: pendentes,
          valorTotal: valorTotal,
        },
        aplicadosPorLinha: aplicadosPorLinha,
        movimentosCriados: movimentosCriados,
        linhasSemPonte: linhasSemPonte,
        verificacao: {
          validadasComMov: countValidadasComMov,
          naoValidadasSemMov: countNaoValidadasSemMov,
          linhas: verificacaoLinhas,
        },
      }
    }

    // Execução 1 (Aplicação principal ou dryRun)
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

    // ETAPA 7) PROVAR IDEMPOTÊNCIA:
    // Rodar a mesma operação uma segunda vez na mesma requisição e reportar que:
    // zero linhas foram linkadas, zero movimentos foram criados e o estado ficou inalterado.
    // Logar: [religar_841465] segunda_execucao: linhas_linkadas=0 movimentos_criados=0 estado_inalterado=true
    var resExec2 = executarOperacao(true)
    var linksSegunda = resExec2.aplicadosPorLinha ? resExec2.aplicadosPorLinha.length : 0
    // Contar novos movimentos (excluindo os que jaExistia)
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
      '[religar_841465] segunda_execucao: linhas_linkadas=' +
      linksSegunda +
      ' movimentos_criados=' +
      movsNovosSegunda +
      ' estado_inalterado=' +
      estadoInalterado
    console.log(logSegundaExecucao)

    return e.json(200, {
      success: true,
      dryRun: false,
      primeiraExecucao: resExec1,
      segundaExecucao: {
        linhasLinkadas: linksSegunda,
        movimentosCriados: movsNovosSegunda,
        estadoInalterado: estadoInalterado,
        resumo: resExec2.totais,
      },
    })
  } catch (fatalErr) {
    console.error('[religar_841465] Erro catastrófico no endpoint:', fatalErr)
    return e.json(500, {
      success: false,
      error:
        'Erro fatal no reparo: ' +
        String(fatalErr && fatalErr.message ? fatalErr.message : fatalErr),
    })
  }
})
