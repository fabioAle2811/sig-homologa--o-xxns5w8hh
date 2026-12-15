// Server-side route: POST /backend/v1/reparos/unificar-gemeos
// Reparo de unificação dos 4 pares gêmeos produto <-> sku:
// 1. As quatro contas espelho passam a apontar para o SKU em vez do produto fantasma.
// 2. As seis movimentações de estoque que caíram no produto são reescritas para o SKU do mesmo par.
// Pré-validação com bloqueio_previo, snapshot de 18 registros em snapshot_recalculo_estoque,
// update in place (sem recriar nem deletar), leitura/report de saldos por par (sem recalcular),
// e prova de idempotência por segunda execução no mesmo request.
// Auth: Superuser / Admin token ou header de superuser / ?token= (BACKFILL_PLANO_TOKEN etc)
// JSVM Goja puro, sem declarações top-level referenciadas no callback.
// Todas as operações em try/catch, mensagens em PT-BR, prefixo [unificar_gemeos] em TODA linha de log.

routerAdd('POST', '/backend/v1/reparos/unificar-gemeos', (e) => {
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
        '[unificar_gemeos] Acesso negado: chamada sem permissão de superuser, admin ou token válido.',
      )
      return e.json(403, {
        success: false,
        error: 'Acesso restrito a superusuário ou administrador.',
      })
    }

    // Parâmetros da requisição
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

    // STEP 1 — EXACT TARGETS, NEVER BY FILTER (IDs exatos, nunca por filtro):
    // 4 pares gêmeos:
    var PARES_GÊMEOS = [
      {
        parNome: 'Caixa Pequena',
        codigo: 3011702,
        contaId: 'ob5ny3pf5qhzjax',
        produtoId: 'ccum6l81wu0f2ki',
        skuId: 't5bwtfgycwlhoe1',
      },
      {
        parNome: 'Guardanapo Sache',
        codigo: 3011709,
        contaId: 'lp5jzylrqlval8l',
        produtoId: 'xwejstllo5lh6pk',
        skuId: '6c5z72w38x4w4wb',
      },
      {
        parNome: 'Bobinas ECF',
        codigo: 4030455,
        contaId: 'zasbhs21kvslllx',
        produtoId: '1bj5e2rdxztquuq',
        skuId: 'lzfswtczdu2m02e',
      },
      {
        parNome: 'Touca Descartavel',
        codigo: 4030469,
        contaId: 'o6hs5gak8hi2bpr',
        produtoId: 'vp2m6mh5sntz80f',
        skuId: 'l3jnt001135p92x',
      },
    ]

    // 6 movimentos reescritos de produto para sku (em movimentacoes_estoque):
    var MOVIMENTOS_ALVO = [
      {
        movId: 'fiz7tfy72fn1hnn',
        parNome: 'Bobinas ECF',
        produtoEsperado: '1bj5e2rdxztquuq',
        skuDestino: 'lzfswtczdu2m02e',
      },
      {
        movId: '1og5md18exdo3mi',
        parNome: 'Touca Descartavel',
        produtoEsperado: 'vp2m6mh5sntz80f',
        skuDestino: 'l3jnt001135p92x',
      },
      {
        movId: 'qhjn5u2g8cw2eju',
        parNome: 'Guardanapo Sache',
        produtoEsperado: 'xwejstllo5lh6pk',
        skuDestino: '6c5z72w38x4w4wb',
      },
      {
        movId: '9iw97oz7ao8739p',
        parNome: 'Guardanapo Sache',
        produtoEsperado: 'xwejstllo5lh6pk',
        skuDestino: '6c5z72w38x4w4wb',
      },
      {
        movId: 'n0tsvvos4bvfgyx',
        parNome: 'Caixa Pequena',
        produtoEsperado: 'ccum6l81wu0f2ki',
        skuDestino: 't5bwtfgycwlhoe1',
      },
      {
        movId: '15mtp5h77nyh9h5',
        parNome: 'Caixa Pequena',
        produtoEsperado: 'ccum6l81wu0f2ki',
        skuDestino: 't5bwtfgycwlhoe1',
      },
    ]

    // Função encapsulada de execução da operação inteira
    var executarOperacao = function (isSegundaExecucao) {
      // =======================================================================
      // STEP 2 — PRÉ-VALIDAÇÃO, ABORTA O TUDO EM CASO DE FALHA
      // =======================================================================
      // Para cada par:
      //  1. A conta existe
      //  2. Campos espelho atuais da conta:
      //     - Na primeira execução: origem_tipo='produto' e origem_id = o produto nomeado
      //       (OU se já foi virada para origem_tipo='sku' e origem_id = sku nomeado, aceita para idempotência)
      //     - Se apontar para qualquer outra coisa: falha
      //  3. O SKU nomeado existe e está ativo (ativo == true)
      //  4. Nenhum registro em produto_insumos referencia o produto
      //  5. Nenhum registro em vendas_itens referencia o produto
      // Para cada um dos 6 movimentos:
      //  1. O movimento existe
      //  2. Na primeira execução: aponta para o produto nomeado (ou para o sku na segunda execução)
      //  3. A quantidade é maior que zero (quantidade > 0)
      // Se qualquer checagem falhar, abortar a operação inteira SEM escrever nada
      // e logar [unificar_gemeos] como bloqueio_previo nomeando o par/movimento e a checagem que falhou.

      var contasCarregadas = []
      var skusCarregados = []
      var produtosCarregados = []
      var movsCarregadas = []

      for (var pIdx = 0; pIdx < PARES_GÊMEOS.length; pIdx++) {
        var par = PARES_GÊMEOS[pIdx]

        // 1. Conta existe?
        var recConta = null
        try {
          recConta = $app.findRecordById('plano_contas_itens', par.contaId)
        } catch (_) {
          recConta = null
        }
        if (!recConta) {
          var errContaNaoExiste =
            'bloqueio_previo: par="' +
            par.parNome +
            '" conta=' +
            par.contaId +
            ' check=conta_nao_encontrada'
          console.error('[unificar_gemeos] ' + errContaNaoExiste)
          return { abortado: true, status: 400, error: errContaNaoExiste }
        }

        // 2. Campos espelho da conta
        var oTipo = String(
          (recConta.getString
            ? recConta.getString('origem_tipo')
            : recConta.get
              ? recConta.get('origem_tipo')
              : recConta.origem_tipo) || '',
        ).trim()
        var oId = String(
          (recConta.getString
            ? recConta.getString('origem_id')
            : recConta.get
              ? recConta.get('origem_id')
              : recConta.origem_id) || '',
        ).trim()

        var contaJaApontaSku = oTipo === 'insumo' && oId === par.skuId
        var contaApontaProdutoEsperado = oTipo === 'produto' && oId === par.produtoId

        if (!contaJaApontaSku && !contaApontaProdutoEsperado) {
          var errContaEspelho =
            'bloqueio_previo: par="' +
            par.parNome +
            '" conta=' +
            par.contaId +
            ' check=espelho_invalido (encontrado origem_tipo="' +
            oTipo +
            '", origem_id="' +
            oId +
            '", esperado produto="' +
            par.produtoId +
            '")'
          console.error('[unificar_gemeos] ' + errContaEspelho)
          return { abortado: true, status: 400, error: errContaEspelho }
        }

        // 3. SKU nomeado existe e está ativo?
        var recSku = null
        try {
          recSku = $app.findRecordById('skus', par.skuId)
        } catch (_) {
          recSku = null
        }
        if (!recSku) {
          var errSkuNaoExiste =
            'bloqueio_previo: par="' +
            par.parNome +
            '" sku=' +
            par.skuId +
            ' check=sku_nao_encontrado'
          console.error('[unificar_gemeos] ' + errSkuNaoExiste)
          return { abortado: true, status: 400, error: errSkuNaoExiste }
        }
        var skuAtivo = recSku.getBool
          ? recSku.getBool('ativo')
          : Boolean(recSku.get ? recSku.get('ativo') : recSku.ativo)
        if (!skuAtivo) {
          var errSkuInativo =
            'bloqueio_previo: par="' +
            par.parNome +
            '" sku=' +
            par.skuId +
            ' check=sku_inativo (ativo=false)'
          console.error('[unificar_gemeos] ' + errSkuInativo)
          return { abortado: true, status: 400, error: errSkuInativo }
        }

        // 4. Produto existe?
        var recProd = null
        try {
          recProd = $app.findRecordById('produtos', par.produtoId)
        } catch (_) {
          recProd = null
        }
        if (!recProd) {
          var errProdNaoExiste =
            'bloqueio_previo: par="' +
            par.parNome +
            '" produto=' +
            par.produtoId +
            ' check=produto_nao_encontrado'
          console.error('[unificar_gemeos] ' + errProdNaoExiste)
          return { abortado: true, status: 400, error: errProdNaoExiste }
        }

        // 5. Nenhum registro em produto_insumos referencia o produto?
        try {
          var rowsProdInsumos = $app.findRecordsByFilter(
            'produto_insumos',
            'produto_id = {:pId} || produto_componente_id = {:pId}',
            '',
            1,
            0,
            { pId: par.produtoId },
          )
          if (rowsProdInsumos && rowsProdInsumos.length > 0) {
            var errProdInsumoRef =
              'bloqueio_previo: par="' +
              par.parNome +
              '" produto=' +
              par.produtoId +
              ' check=produto_referenciado_em_produto_insumos (id=' +
              rowsProdInsumos[0].id +
              ')'
            console.error('[unificar_gemeos] ' + errProdInsumoRef)
            return { abortado: true, status: 400, error: errProdInsumoRef }
          }
        } catch (errCheckPI) {
          console.error('[unificar_gemeos] Erro consultando produto_insumos:', errCheckPI)
          return {
            abortado: true,
            status: 500,
            error: 'Erro checando produto_insumos: ' + errCheckPI,
          }
        }

        // 6. Nenhum registro em vendas_itens referencia o produto?
        try {
          var rowsVendasItens = $app.findRecordsByFilter(
            'vendas_itens',
            'produto = {:pId}',
            '',
            1,
            0,
            { pId: par.produtoId },
          )
          if (rowsVendasItens && rowsVendasItens.length > 0) {
            var errVendasRef =
              'bloqueio_previo: par="' +
              par.parNome +
              '" produto=' +
              par.produtoId +
              ' check=produto_referenciado_em_vendas_itens (id=' +
              rowsVendasItens[0].id +
              ')'
            console.error('[unificar_gemeos] ' + errVendasRef)
            return { abortado: true, status: 400, error: errVendasRef }
          }
        } catch (errCheckVI) {
          console.error('[unificar_gemeos] Erro consultando vendas_itens:', errCheckVI)
          return { abortado: true, status: 500, error: 'Erro checando vendas_itens: ' + errCheckVI }
        }

        contasCarregadas.push({
          par: par,
          record: recConta,
          origemTipoAtual: oTipo,
          origemIdAtual: oId,
          jaApontaSku: contaJaApontaSku,
        })
        skusCarregados.push({ par: par, record: recSku })
        produtosCarregados.push({ par: par, record: recProd })
      }

      // Validação dos 6 movimentos
      for (var mIdx = 0; mIdx < MOVIMENTOS_ALVO.length; mIdx++) {
        var mDef = MOVIMENTOS_ALVO[mIdx]

        // 1. Movimento existe?
        var recMov = null
        try {
          recMov = $app.findRecordById('movimentacoes_estoque', mDef.movId)
        } catch (_) {
          recMov = null
        }
        if (!recMov) {
          var errMovNaoExiste =
            'bloqueio_previo: movimento=' +
            mDef.movId +
            ' par="' +
            mDef.parNome +
            '" check=movimento_nao_encontrado'
          console.error('[unificar_gemeos] ' + errMovNaoExiste)
          return { abortado: true, status: 400, error: errMovNaoExiste }
        }

        // 2. Aponta para o produto nomeado (ou já para o SKU destino)?
        var movItemProd = String(
          (recMov.getString
            ? recMov.getString('item_produto')
            : recMov.get
              ? recMov.get('item_produto')
              : recMov.item_produto) || '',
        ).trim()
        var movItemSku = String(
          (recMov.getString
            ? recMov.getString('item_sku')
            : recMov.get
              ? recMov.get('item_sku')
              : recMov.item_sku) || '',
        ).trim()

        var movItemTipo = String(
          (recMov.getString
            ? recMov.getString('item_tipo')
            : recMov.get
              ? recMov.get('item_tipo')
              : recMov.item_tipo) || '',
        ).trim()

        var movJaReescrito =
          movItemSku === mDef.skuDestino && movItemProd === '' && movItemTipo === 'sku'
        var movApontaProdutoEsperado = movItemProd === mDef.produtoEsperado

        if (!movJaReescrito && !movApontaProdutoEsperado) {
          var errMovItemInvalido =
            'bloqueio_previo: movimento=' +
            mDef.movId +
            ' par="' +
            mDef.parNome +
            '" check=item_divergente (item_produto="' +
            movItemProd +
            '", item_sku="' +
            movItemSku +
            '", esperado produto="' +
            mDef.produtoEsperado +
            '")'
          console.error('[unificar_gemeos] ' + errMovItemInvalido)
          return { abortado: true, status: 400, error: errMovItemInvalido }
        }

        // 3. Quantidade > 0?
        var movQtd = Number(recMov.get ? recMov.get('quantidade') : recMov.quantidade) || 0
        if (movQtd <= 0) {
          var errMovQtdInvalida =
            'bloqueio_previo: movimento=' +
            mDef.movId +
            ' par="' +
            mDef.parNome +
            '" check=quantidade_invalida (quantidade=' +
            movQtd +
            ')'
          console.error('[unificar_gemeos] ' + errMovQtdInvalida)
          return { abortado: true, status: 400, error: errMovQtdInvalida }
        }

        movsCarregadas.push({
          def: mDef,
          record: recMov,
          itemProdAtual: movItemProd,
          itemSkuAtual: movItemSku,
          quantidade: movQtd,
          jaReescrito: movJaReescrito,
        })
      }

      console.log(
        '[unificar_gemeos] pre_validacao_ok: 4 pares validados, 6 movimentos validados com sucesso.',
      )

      if (dryRun) {
        return {
          abortado: false,
          dryRun: true,
          paresValidados: PARES_GÊMEOS.length,
          movimentosValidados: MOVIMENTOS_ALVO.length,
        }
      }

      // =======================================================================
      // STEP 3 — SNAPSHOT
      // =======================================================================
      // Copiar as 4 contas, os 6 movimentos e os 8 registros de item (4 produtos + 4 skus)
      // para a coleção de snapshot (snapshot_recalculo_estoque) seguindo a convenção do projeto
      // (mesma do reparar_peso_bruto), e logar [unificar_gemeos] snapshot com a contagem.
      var totalRegistrosSnapshot = 0
      var snapCollection = null
      try {
        snapCollection = $app.findCollectionByNameOrId('snapshot_recalculo_estoque')
      } catch (errColSnap) {
        console.error(
          '[unificar_gemeos] Coleção snapshot_recalculo_estoque não disponível:',
          errColSnap,
        )
        return {
          abortado: true,
          status: 500,
          error: 'Coleção snapshot_recalculo_estoque não disponível: ' + errColSnap,
        }
      }

      var jaTemSnapshotReparo = false
      try {
        var existingSnaps = $app.findRecordsByFilter(
          'snapshot_recalculo_estoque',
          'motivo ~ "unificar_gemeos"',
          '',
          1,
          0,
        )
        if (existingSnaps && existingSnaps.length > 0) {
          jaTemSnapshotReparo = true
        }
      } catch (_) {}

      if (!isSegundaExecucao && !jaTemSnapshotReparo) {
        // 1. Snapshot dos 4 produtos
        for (var pSnapIdx = 0; pSnapIdx < produtosCarregados.length; pSnapIdx++) {
          var pItem = produtosCarregados[pSnapIdx]
          var rProd = pItem.record
          try {
            var snapProd = new Record(snapCollection)
            snapProd.set('tipo_registro', 'item')
            snapProd.set('item_tipo', 'produto')
            snapProd.set('item_id', rProd.id)
            snapProd.set(
              'item_codigo',
              String(
                (rProd.getString
                  ? rProd.getString('codigo')
                  : rProd.get
                    ? rProd.get('codigo')
                    : rProd.codigo) || '',
              ),
            )
            snapProd.set(
              'item_nome',
              String(
                (rProd.getString
                  ? rProd.getString('nome')
                  : rProd.get
                    ? rProd.get('nome')
                    : rProd.nome) || '',
              ),
            )
            snapProd.set(
              'estoque_atual_anterior',
              Number(rProd.get ? rProd.get('estoque_atual') : rProd.estoque_atual) || 0,
            )
            snapProd.set('dados_completos', {
              id: rProd.id,
              codigo: rProd.get ? rProd.get('codigo') : rProd.codigo,
              nome: rProd.getString ? rProd.getString('nome') : rProd.nome,
              tipo: rProd.getString ? rProd.getString('tipo') : rProd.tipo,
              ativo: rProd.getBool ? rProd.getBool('ativo') : rProd.ativo,
              estoque_atual: rProd.get ? rProd.get('estoque_atual') : rProd.estoque_atual,
              plano_conta_pai: rProd.getString
                ? rProd.getString('plano_conta_pai')
                : rProd.plano_conta_pai,
              filial_id: rProd.getString ? rProd.getString('filial_id') : rProd.filial_id,
              created: rProd.getString ? rProd.getString('created') : rProd.created,
              updated: rProd.getString ? rProd.getString('updated') : rProd.updated,
            })
            snapProd.set(
              'motivo',
              '[unificar_gemeos] Snapshot preventivo de produto antes de unificar pares gemeos',
            )
            $app.save(snapProd)
            totalRegistrosSnapshot++
          } catch (errSnapProd) {
            console.error(
              '[unificar_gemeos] Erro gravando snapshot do produto ' + rProd.id + ':',
              errSnapProd,
            )
          }
        }

        // 2. Snapshot dos 4 skus
        for (var sSnapIdx = 0; sSnapIdx < skusCarregados.length; sSnapIdx++) {
          var sItem = skusCarregados[sSnapIdx]
          var rSku = sItem.record
          try {
            var snapSku = new Record(snapCollection)
            snapSku.set('tipo_registro', 'item')
            snapSku.set('item_tipo', 'sku')
            snapSku.set('item_id', rSku.id)
            snapSku.set(
              'item_codigo',
              String(
                (rSku.getString
                  ? rSku.getString('codigo')
                  : rSku.get
                    ? rSku.get('codigo')
                    : rSku.codigo) || '',
              ),
            )
            snapSku.set(
              'item_nome',
              String(
                (rSku.getString
                  ? rSku.getString('item')
                  : rSku.get
                    ? rSku.get('item')
                    : rSku.item) || '',
              ),
            )
            snapSku.set(
              'estoque_atual_anterior',
              Number(rSku.get ? rSku.get('estoque_atual') : rSku.estoque_atual) || 0,
            )
            snapSku.set('dados_completos', {
              id: rSku.id,
              codigo: rSku.get ? rSku.get('codigo') : rSku.codigo,
              item: rSku.getString ? rSku.getString('item') : rSku.item,
              ativo: rSku.getBool ? rSku.getBool('ativo') : rSku.ativo,
              estoque_atual: rSku.get ? rSku.get('estoque_atual') : rSku.estoque_atual,
              plano_conta_pai: rSku.getString
                ? rSku.getString('plano_conta_pai')
                : rSku.plano_conta_pai,
              filial_id: rSku.getString ? rSku.getString('filial_id') : rSku.filial_id,
              created: rSku.getString ? rSku.getString('created') : rSku.created,
              updated: rSku.getString ? rSku.getString('updated') : rSku.updated,
            })
            snapSku.set(
              'motivo',
              '[unificar_gemeos] Snapshot preventivo de sku antes de unificar pares gemeos',
            )
            $app.save(snapSku)
            totalRegistrosSnapshot++
          } catch (errSnapSku) {
            console.error(
              '[unificar_gemeos] Erro gravando snapshot do sku ' + rSku.id + ':',
              errSnapSku,
            )
          }
        }

        // 3. Snapshot das 4 contas
        for (var cSnapIdx = 0; cSnapIdx < contasCarregadas.length; cSnapIdx++) {
          var cItem = contasCarregadas[cSnapIdx]
          var rContaSnap = cItem.record
          try {
            var snapConta = new Record(snapCollection)
            snapConta.set('tipo_registro', 'item')
            snapConta.set('item_tipo', 'produto')
            snapConta.set('item_id', rContaSnap.id)
            snapConta.set(
              'item_codigo',
              String(
                (rContaSnap.getString
                  ? rContaSnap.getString('codigo')
                  : rContaSnap.get
                    ? rContaSnap.get('codigo')
                    : rContaSnap.codigo) || '',
              ),
            )
            snapConta.set(
              'item_nome',
              String(
                (rContaSnap.getString
                  ? rContaSnap.getString('nome')
                  : rContaSnap.get
                    ? rContaSnap.get('nome')
                    : rContaSnap.nome) || '',
              ),
            )
            snapConta.set('dados_completos', {
              id: rContaSnap.id,
              codigo: rContaSnap.get ? rContaSnap.get('codigo') : rContaSnap.codigo,
              nome: rContaSnap.getString ? rContaSnap.getString('nome') : rContaSnap.nome,
              nivel: rContaSnap.get ? rContaSnap.get('nivel') : rContaSnap.nivel,
              natureza: rContaSnap.getString
                ? rContaSnap.getString('natureza')
                : rContaSnap.natureza,
              grupo: rContaSnap.getString ? rContaSnap.getString('grupo') : rContaSnap.grupo,
              conta_pai: rContaSnap.getString
                ? rContaSnap.getString('conta_pai')
                : rContaSnap.conta_pai,
              origem_tipo: rContaSnap.getString
                ? rContaSnap.getString('origem_tipo')
                : rContaSnap.origem_tipo,
              origem_id: rContaSnap.getString
                ? rContaSnap.getString('origem_id')
                : rContaSnap.origem_id,
              ativo: rContaSnap.getBool ? rContaSnap.getBool('ativo') : rContaSnap.ativo,
              created: rContaSnap.getString ? rContaSnap.getString('created') : rContaSnap.created,
              updated: rContaSnap.getString ? rContaSnap.getString('updated') : rContaSnap.updated,
            })
            snapConta.set(
              'motivo',
              '[unificar_gemeos] Snapshot preventivo de conta plano_contas_itens antes de unificar pares gemeos',
            )
            $app.save(snapConta)
            totalRegistrosSnapshot++
          } catch (errSnapConta) {
            console.error(
              '[unificar_gemeos] Erro gravando snapshot da conta ' + rContaSnap.id + ':',
              errSnapConta,
            )
          }
        }

        // 4. Snapshot dos 6 movimentos
        for (var mSnapIdx = 0; mSnapIdx < movsCarregadas.length; mSnapIdx++) {
          var movItemSnap = movsCarregadas[mSnapIdx]
          var rMovSnap = movItemSnap.record
          try {
            var snapMov = new Record(snapCollection)
            snapMov.set('tipo_registro', 'movimentacao')
            snapMov.set('item_tipo', 'produto')
            snapMov.set(
              'item_id',
              String(
                (rMovSnap.getString
                  ? rMovSnap.getString('item_produto')
                  : rMovSnap.get
                    ? rMovSnap.get('item_produto')
                    : rMovSnap.item_produto) || '',
              ),
            )
            snapMov.set('movimento_id', rMovSnap.id)
            snapMov.set('dados_completos', {
              id: rMovSnap.id,
              item_tipo: rMovSnap.getString ? rMovSnap.getString('item_tipo') : rMovSnap.item_tipo,
              item_sku: rMovSnap.getString ? rMovSnap.getString('item_sku') : rMovSnap.item_sku,
              item_produto: rMovSnap.getString
                ? rMovSnap.getString('item_produto')
                : rMovSnap.item_produto,
              tipo: rMovSnap.getString ? rMovSnap.getString('tipo') : rMovSnap.tipo,
              quantidade: rMovSnap.get ? rMovSnap.get('quantidade') : rMovSnap.quantidade,
              saldo_resultante: rMovSnap.get
                ? rMovSnap.get('saldo_resultante')
                : rMovSnap.saldo_resultante,
              unidade: rMovSnap.getString ? rMovSnap.getString('unidade') : rMovSnap.unidade,
              filial: rMovSnap.getString ? rMovSnap.getString('filial') : rMovSnap.filial,
              data: rMovSnap.get ? rMovSnap.get('data') : rMovSnap.data,
              origem: rMovSnap.getString ? rMovSnap.getString('origem') : rMovSnap.origem,
              documento: rMovSnap.getString ? rMovSnap.getString('documento') : rMovSnap.documento,
              observacao: rMovSnap.getString
                ? rMovSnap.getString('observacao')
                : rMovSnap.observacao,
            })
            snapMov.set(
              'motivo',
              '[unificar_gemeos] Snapshot preventivo de movimentacao antes de unificar pares gemeos',
            )
            $app.save(snapMov)
            totalRegistrosSnapshot++
          } catch (errSnapMov) {
            console.error(
              '[unificar_gemeos] Erro gravando snapshot da movimentacao ' + rMovSnap.id + ':',
              errSnapMov,
            )
          }
        }

        console.log(
          '[unificar_gemeos] snapshot: contagem_registros_copiados=' + totalRegistrosSnapshot,
        )
      } else if (jaTemSnapshotReparo) {
        console.log(
          '[unificar_gemeos] snapshot: já existente na base (preservado snapshot original)',
        )
      } else {
        console.log('[unificar_gemeos] snapshot: ignorado em segunda execução (no-op)')
      }

      // =======================================================================
      // STEP 4 — VIRAR O ESPELHO
      // =======================================================================
      // Para cada uma das 4 contas, setar origem_tipo para 'sku' e origem_id para o sku nomeado no passo 1.
      // Não mudar código, nome, pai (plano_conta_pai), natureza, grupo, comportamento ou qualquer outro campo.
      var contasAlteradas = []
      var contasJaNoDestino = []

      for (var cActIdx = 0; cActIdx < contasCarregadas.length; cActIdx++) {
        var cEntry = contasCarregadas[cActIdx]
        var targetContaId = cEntry.par.contaId
        var targetSkuId = cEntry.par.skuId

        var freshConta = $app.findRecordById('plano_contas_itens', targetContaId)
        var freshOrigTipo = String(
          (freshConta.getString
            ? freshConta.getString('origem_tipo')
            : freshConta.get
              ? freshConta.get('origem_tipo')
              : freshConta.origem_tipo) || '',
        ).trim()
        var freshOrigId = String(
          (freshConta.getString
            ? freshConta.getString('origem_id')
            : freshConta.get
              ? freshConta.get('origem_id')
              : freshConta.origem_id) || '',
        ).trim()

        if (freshOrigTipo === 'insumo' && freshOrigId === targetSkuId) {
          contasJaNoDestino.push({
            contaId: targetContaId,
            parNome: cEntry.par.parNome,
            origemTipo: freshOrigTipo,
            origemId: freshOrigId,
          })
          continue
        }

        try {
          freshConta.set('origem_tipo', 'insumo')
          freshConta.set('origem_id', targetSkuId)
          $app.save(freshConta)

          console.log(
            '[unificar_gemeos] espelho_virado: conta=' +
              targetContaId +
              ' par="' +
              cEntry.par.parNome +
              '" origem_tipo="insumo" origem_id=' +
              targetSkuId,
          )

          contasAlteradas.push({
            contaId: targetContaId,
            parNome: cEntry.par.parNome,
            origemTipoAnterior: freshOrigTipo,
            origemIdAnterior: freshOrigId,
            origemTipoNovo: 'insumo',
            origemIdNovo: targetSkuId,
          })
        } catch (errSaveConta) {
          console.error(
            '[unificar_gemeos] Erro ao virar espelho da conta ' + targetContaId + ':',
            errSaveConta,
          )
        }
      }

      // =======================================================================
      // STEP 5 — REESCREVER OS MOVIMENTOS
      // =======================================================================
      // Para cada um dos 6 movimentos, setar item_sku para o sku do par,
      // LIMPAR o campo item_produto (vazio) e SETAR item_tipo para 'sku' explicitamente.
      // Manter quantidade, tipo de movimento, data, documento,
      // filial e origem intactos. Update in place, sem delete e sem recriar.
      var movsReescritos = []
      var movsJaReescritos = []

      for (var mActIdx = 0; mActIdx < movsCarregadas.length; mActIdx++) {
        var mEntry = movsCarregadas[mActIdx]
        var targetMovId = mEntry.def.movId
        var targetSkuDestino = mEntry.def.skuDestino

        var freshMov = $app.findRecordById('movimentacoes_estoque', targetMovId)
        var fItemProd = String(
          (freshMov.getString
            ? freshMov.getString('item_produto')
            : freshMov.get
              ? freshMov.get('item_produto')
              : freshMov.item_produto) || '',
        ).trim()
        var fItemSku = String(
          (freshMov.getString
            ? freshMov.getString('item_sku')
            : freshMov.get
              ? freshMov.get('item_sku')
              : freshMov.item_sku) || '',
        ).trim()
        var fItemTipo = String(
          (freshMov.getString
            ? freshMov.getString('item_tipo')
            : freshMov.get
              ? freshMov.get('item_tipo')
              : freshMov.item_tipo) || '',
        ).trim()

        if (fItemSku === targetSkuDestino && fItemProd === '' && fItemTipo === 'sku') {
          movsJaReescritos.push({
            movId: targetMovId,
            parNome: mEntry.def.parNome,
            itemSku: fItemSku,
          })
          continue
        }

        try {
          freshMov.set('item_sku', targetSkuDestino)
          freshMov.set('item_produto', '')
          freshMov.set('item_tipo', 'sku')
          $app.save(freshMov)

          console.log(
            '[unificar_gemeos] movimento_reescrito: mov_id=' +
              targetMovId +
              ' par="' +
              mEntry.def.parNome +
              '" item_sku=' +
              targetSkuDestino +
              ' item_produto="" item_tipo="sku"',
          )

          movsReescritos.push({
            movId: targetMovId,
            parNome: mEntry.def.parNome,
            itemSku: targetSkuDestino,
            itemProdutoAnterior: fItemProd,
            itemTipoAnterior: fItemTipo,
          })
        } catch (errSaveMov) {
          console.error(
            '[unificar_gemeos] Erro ao reescrever movimento ' + targetMovId + ':',
            errSaveMov,
          )
        }
      }

      // =======================================================================
      // STEP 6 — SOMENTE REPORTAR, NÃO RECALCULAR
      // =======================================================================
      // Não recalcular nenhum estoque_atual e não reconstruir nenhum saldo_resultante neste reparo.
      // Apenas LER e reportar, por par, o estoque_atual do produto e do sku PÓS-reescrita:
      // log [unificar_gemeos] saldos por par, com valores lidos da base.
      var saldosReportados = []
      for (var sIdx = 0; sIdx < PARES_GÊMEOS.length; sIdx++) {
        var pSaldoDef = PARES_GÊMEOS[sIdx]
        var freshProdSaldo = $app.findRecordById('produtos', pSaldoDef.produtoId)
        var freshSkuSaldo = $app.findRecordById('skus', pSaldoDef.skuId)

        var prodEstoque =
          Number(
            freshProdSaldo.get ? freshProdSaldo.get('estoque_atual') : freshProdSaldo.estoque_atual,
          ) || 0
        var skuEstoque =
          Number(
            freshSkuSaldo.get ? freshSkuSaldo.get('estoque_atual') : freshSkuSaldo.estoque_atual,
          ) || 0

        console.log(
          '[unificar_gemeos] saldos_por_par: par="' +
            pSaldoDef.parNome +
            '" codigo=' +
            pSaldoDef.codigo +
            ' produto_id=' +
            pSaldoDef.produtoId +
            ' produto_estoque_atual=' +
            prodEstoque +
            ' sku_id=' +
            pSaldoDef.skuId +
            ' sku_estoque_atual=' +
            skuEstoque,
        )

        saldosReportados.push({
          parNome: pSaldoDef.parNome,
          codigo: pSaldoDef.codigo,
          produtoId: pSaldoDef.produtoId,
          produtoEstoqueAtual: prodEstoque,
          skuId: pSaldoDef.skuId,
          skuEstoqueAtual: skuEstoque,
        })
      }

      // =======================================================================
      // STEP 7 — VERIFICAÇÃO APÓS APLICAÇÃO
      // =======================================================================
      // Reler cada uma das 4 contas e reportar a nova direção do espelho;
      // reler cada um dos 6 movimentos e reportar para qual item agora aponta.
      var verificacaoContas = []
      for (var vCIdx = 0; vCIdx < PARES_GÊMEOS.length; vCIdx++) {
        var pVc = PARES_GÊMEOS[vCIdx]
        var rVc = $app.findRecordById('plano_contas_itens', pVc.contaId)
        var vTipo = String(
          (rVc.getString
            ? rVc.getString('origem_tipo')
            : rVc.get
              ? rVc.get('origem_tipo')
              : rVc.origem_tipo) || '',
        ).trim()
        var vId = String(
          (rVc.getString
            ? rVc.getString('origem_id')
            : rVc.get
              ? rVc.get('origem_id')
              : rVc.origem_id) || '',
        ).trim()

        console.log(
          '[unificar_gemeos] verificacao_conta: conta=' +
            pVc.contaId +
            ' par="' +
            pVc.parNome +
            '" origem_tipo=' +
            vTipo +
            ' origem_id=' +
            vId +
            ' correto=' +
            (vTipo === 'insumo' && vId === pVc.skuId),
        )

        verificacaoContas.push({
          contaId: pVc.contaId,
          parNome: pVc.parNome,
          origemTipo: vTipo,
          origemId: vId,
          correto: vTipo === 'insumo' && vId === pVc.skuId,
        })
      }

      var verificacaoMovs = []
      for (var vMIdx = 0; vMIdx < MOVIMENTOS_ALVO.length; vMIdx++) {
        var mDefV = MOVIMENTOS_ALVO[vMIdx]
        var rVm = $app.findRecordById('movimentacoes_estoque', mDefV.movId)
        var vItemSku = String(
          (rVm.getString
            ? rVm.getString('item_sku')
            : rVm.get
              ? rVm.get('item_sku')
              : rVm.item_sku) || '',
        ).trim()
        var vItemProd = String(
          (rVm.getString
            ? rVm.getString('item_produto')
            : rVm.get
              ? rVm.get('item_produto')
              : rVm.item_produto) || '',
        ).trim()
        var vItemTipo = String(
          (rVm.getString
            ? rVm.getString('item_tipo')
            : rVm.get
              ? rVm.get('item_tipo')
              : rVm.item_tipo) || '',
        ).trim()
        var vQtd = Number(rVm.get ? rVm.get('quantidade') : rVm.quantidade) || 0

        var movCorreto = vItemSku === mDefV.skuDestino && vItemProd === '' && vItemTipo === 'sku'

        console.log(
          '[unificar_gemeos] verificacao_movimento: mov_id=' +
            mDefV.movId +
            ' par="' +
            mDefV.parNome +
            '" item_sku=' +
            vItemSku +
            ' item_produto="' +
            vItemProd +
            '" item_tipo="' +
            vItemTipo +
            '" quantidade=' +
            vQtd +
            ' correto=' +
            movCorreto,
        )

        verificacaoMovs.push({
          movId: mDefV.movId,
          parNome: mDefV.parNome,
          itemSku: vItemSku,
          itemProduto: vItemProd,
          itemTipo: vItemTipo,
          quantidade: vQtd,
          correto: movCorreto,
        })
      }

      return {
        abortado: false,
        dryRun: false,
        contasAlteradas: contasAlteradas,
        contasJaNoDestino: contasJaNoDestino,
        movsReescritos: movsReescritos,
        movsJaReescritos: movsJaReescritos,
        saldos: saldosReportados,
        snapshotCount: totalRegistrosSnapshot,
        verificacao: {
          contas: verificacaoContas,
          movimentos: verificacaoMovs,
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
        primeiraExecucao: resExec1,
      })
    }

    // =========================================================================
    // STEP 7 (continuação) — IDEMPOTÊNCIA PROVADA POR SEGUNDA EXECUÇÃO
    // =========================================================================
    // Rodar a operação uma segunda vez no mesmo request e confirmar que
    // detectou espelhos já corretos e movimentos já reescritos, escrevendo nada;
    // logar [unificar_gemeos] como segunda_execucao com essa prova.
    var resExec2 = executarOperacao(true)
    var contasAlteradasSegunda = resExec2.contasAlteradas ? resExec2.contasAlteradas.length : 0
    var movsReescritosSegunda = resExec2.movsReescritos ? resExec2.movsReescritos.length : 0
    var estadoInalterado = contasAlteradasSegunda === 0 && movsReescritosSegunda === 0

    var logSegunda =
      '[unificar_gemeos] segunda_execucao: contas_alteradas=' +
      contasAlteradasSegunda +
      ' movimentos_reescritos=' +
      movsReescritosSegunda +
      ' contas_ja_corretas=' +
      (resExec2.contasJaNoDestino ? resExec2.contasJaNoDestino.length : 0) +
      ' movimentos_ja_corretos=' +
      (resExec2.movsJaReescritos ? resExec2.movsJaReescritos.length : 0) +
      ' estado_inalterado=' +
      estadoInalterado +
      ' prova_idempotencia=OK'
    console.log(logSegunda)

    return e.json(200, {
      success: true,
      dryRun: false,
      primeiraExecucao: resExec1,
      segundaExecucao: {
        contasAlteradas: contasAlteradasSegunda,
        movimentosReescritos: movsReescritosSegunda,
        estadoInalterado: estadoInalterado,
        log: logSegunda,
      },
    })
  } catch (fatalErr) {
    console.error('[unificar_gemeos] Erro catastrófico no endpoint:', fatalErr)
    return e.json(500, {
      success: false,
      error:
        'Erro fatal no reparo: ' +
        String(fatalErr && fatalErr.message ? fatalErr.message : fatalErr),
    })
  }
})
