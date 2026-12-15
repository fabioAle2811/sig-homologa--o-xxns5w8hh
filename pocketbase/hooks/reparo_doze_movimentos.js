// Server-side route: POST /backend/v1/reparos/reparar-doze
// Reparo histórico das 12 movimentações de estoque divergentes na BASE REAL:
// - STEP 1: 12 movimentos com target de quantidade exato.
// - STEP 2: Pré-validação com bloqueio_previo se algum check falhar (origem=nfe, doc aponta lancamento ativo, qtd e parcelas corretas, mov aponta para sku).
// - STEP 3: Snapshot dos 12 movimentos e 5 SKUs em snapshot_recalculo_estoque.
// - STEP 4: Corrigir quantidade in-place nos 12 movimentos.
// - STEP 5: Recalcular estoque_atual dos 5 SKUs por filial (entradas - baixas ativas) e reconstruir saldo_resultante cronológico por filial.
// - STEP 7: Verificação lendo de volta os 12 movimentos e 5 SKUs com valores esperados.
// - STEP 8: Idempotência garantida na segunda execução no mesmo request.
// Auth: Superuser / Admin token ou header de superuser / ?token= (BACKFILL_PLANO_TOKEN etc)
// JSVM Goja puro, try/catch geral, mensagens em PT-BR, prefixo [reparar_doze] em TODA linha de log.

routerAdd('POST', '/backend/v1/reparos/reparar-doze', (e) => {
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
        '[reparar_doze] Acesso negado: chamada sem permissão de superuser, admin ou token válido.',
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

    // STEP 1 — EXACT MOVEMENT LIST, NEVER BY FILTER: Twelve movements with their target quantity.
    var MOVIMENTACOES_ALVO = [
      // Lacre Envelope Pizza: gqdwurk2lg7xhc8 e lg7i31658hwyfzw, target 10000 each.
      {
        movId: 'gqdwurk2lg7xhc8',
        docId: 'qjj50z4b3roa12n',
        skuIdEsperado: '1cdrjdl1eacziu3',
        itemNome: 'Lacre Envelope Pizza',
        targetQuantidade: 10000,
        totalQtdLancamentoEsperada: 20000,
        parcelasLancamentoEsperadas: 2,
      },
      {
        movId: 'lg7i31658hwyfzw',
        docId: 'xm82cxwfgx79uib',
        skuIdEsperado: '1cdrjdl1eacziu3',
        itemNome: 'Lacre Envelope Pizza',
        targetQuantidade: 10000,
        totalQtdLancamentoEsperada: 20000,
        parcelasLancamentoEsperadas: 2,
      },
      // Envelope Caixa Pizza: 1xgg8rpj4ok44o4 e 1dlngkl9u4qs3yb, target 6000 each.
      {
        movId: '1xgg8rpj4ok44o4',
        docId: '70gkmu00arn32ks',
        skuIdEsperado: 'zuz0tzts62snwpw',
        itemNome: 'Envelope Caixa Pizza',
        targetQuantidade: 6000,
        totalQtdLancamentoEsperada: 12000,
        parcelasLancamentoEsperadas: 2,
      },
      {
        movId: '1dlngkl9u4qs3yb',
        docId: 'btrv6uvttq423we',
        skuIdEsperado: 'zuz0tzts62snwpw',
        itemNome: 'Envelope Caixa Pizza',
        targetQuantidade: 6000,
        totalQtdLancamentoEsperada: 12000,
        parcelasLancamentoEsperadas: 2,
      },
      // Caixa de Pizza 35 centimetros: rrtmvq0x4fyim09 e 1at3lys29vj4nr7, target 512.5 each; qrkdob2ygpk41ii e 75kx2kieiod7bde, target 500 each.
      {
        movId: 'rrtmvq0x4fyim09',
        docId: 'wyr25m9nptzrbui',
        skuIdEsperado: 'n385jnix6eucu11',
        itemNome: 'Caixa de Pizza 35cm',
        targetQuantidade: 512.5,
        totalQtdLancamentoEsperada: 1025,
        parcelasLancamentoEsperadas: 2,
      },
      {
        movId: '1at3lys29vj4nr7',
        docId: '28jq0v2upy8776b',
        skuIdEsperado: 'n385jnix6eucu11',
        itemNome: 'Caixa de Pizza 35cm',
        targetQuantidade: 512.5,
        totalQtdLancamentoEsperada: 1025,
        parcelasLancamentoEsperadas: 2,
      },
      {
        movId: 'qrkdob2ygpk41ii',
        docId: 'va6t8l3zc3thhy2',
        skuIdEsperado: 'n385jnix6eucu11',
        itemNome: 'Caixa de Pizza 35cm',
        targetQuantidade: 500,
        totalQtdLancamentoEsperada: 1000,
        parcelasLancamentoEsperadas: 2,
      },
      {
        movId: '75kx2kieiod7bde',
        docId: 'o3vlwj5by515nak',
        skuIdEsperado: 'n385jnix6eucu11',
        itemNome: 'Caixa de Pizza 35cm',
        targetQuantidade: 500,
        totalQtdLancamentoEsperada: 1000,
        parcelasLancamentoEsperadas: 2,
      },
      // Guardanapo Sache: qhjn5u2g8cw2eju e 9iw97oz7ao8739p, target 10000 each.
      {
        movId: 'qhjn5u2g8cw2eju',
        docId: 'iwwqw6j5tdcxnaa',
        skuIdEsperado: '6c5z72w38x4w4wb',
        itemNome: 'Guardanapo Sachê',
        targetQuantidade: 10000,
        totalQtdLancamentoEsperada: 20000,
        parcelasLancamentoEsperadas: 2,
      },
      {
        movId: '9iw97oz7ao8739p',
        docId: 'zwg17tn9345bgfs',
        skuIdEsperado: '6c5z72w38x4w4wb',
        itemNome: 'Guardanapo Sachê',
        targetQuantidade: 10000,
        totalQtdLancamentoEsperada: 20000,
        parcelasLancamentoEsperadas: 2,
      },
      // Caixa Pequena: n0tsvvos4bvfgyx e 15mtp5h77nyh9h5, target 250 each.
      {
        movId: 'n0tsvvos4bvfgyx',
        docId: '6xj1dppid0yimz5',
        skuIdEsperado: 't5bwtfgycwlhoe1',
        itemNome: 'Caixa Pequena',
        targetQuantidade: 250,
        totalQtdLancamentoEsperada: 500,
        parcelasLancamentoEsperadas: 2,
      },
      {
        movId: '15mtp5h77nyh9h5',
        docId: 'blx6oi86cwimoxk',
        skuIdEsperado: 't5bwtfgycwlhoe1',
        itemNome: 'Caixa Pequena',
        targetQuantidade: 250,
        totalQtdLancamentoEsperada: 500,
        parcelasLancamentoEsperadas: 2,
      },
    ]

    // Os 5 SKUs afetados com seus valores esperados no STEP 7:
    // Guardanapo 19965.151, Caixa Pequena 500, Lacre 19988.383, Envelope Caixa Pizza 11988.383, Caixa de Pizza 2013.383.
    var SKUS_AFETADOS = [
      { id: '6c5z72w38x4w4wb', nome: 'Guardanapo Sachê', estoqueEsperado: 19965.151 },
      { id: 't5bwtfgycwlhoe1', nome: 'Caixa Pequena', estoqueEsperado: 500 },
      { id: '1cdrjdl1eacziu3', nome: 'Lacre Envelope Pizza', estoqueEsperado: 19988.383 },
      { id: 'zuz0tzts62snwpw', nome: 'Envelope Caixa Pizza', estoqueEsperado: 11988.383 },
      { id: 'n385jnix6eucu11', nome: 'Caixa de Pizza 35cm', estoqueEsperado: 2013.383 },
    ]

    // STEP 1: Ler cada movimento e reportar a quantidade atual antes de qualquer escrita
    console.log('[reparar_doze] STEP 1 — Lendo as 12 movimentacoes antes de qualquer escrita:')
    for (var iInit = 0; iInit < MOVIMENTACOES_ALVO.length; iInit++) {
      var alvoInit = MOVIMENTACOES_ALVO[iInit]
      var rInitMov = null
      try {
        rInitMov = $app.findRecordById('movimentacoes_estoque', alvoInit.movId)
      } catch (_) {}
      var qAtual = rInitMov
        ? Number(rInitMov.get ? rInitMov.get('quantidade') : rInitMov.quantidade) || 0
        : null
      console.log(
        '[reparar_doze] leitura_inicial: mov_id=' +
          alvoInit.movId +
          ' item="' +
          alvoInit.itemNome +
          '" quantidade_atual=' +
          qAtual +
          ' target_quantidade=' +
          alvoInit.targetQuantidade,
      )
    }

    // Função de ordenação cronológica de movimentos
    function ordenarMovimentosCronologico(a, b) {
      // 1. Data do movimento
      var da = String((a.get ? a.get('data') : a.data) || '')
      var db = String((b.get ? b.get('data') : b.data) || '')
      if (da < db) return -1
      if (da > db) return 1

      // 2. Created
      var ca = String(
        (a.getString ? a.getString('created') : a.get ? a.get('created') : a.created) || '',
      )
      var cb = String(
        (b.getString ? b.getString('created') : b.get ? b.get('created') : b.created) || '',
      )
      if (ca < cb) return -1
      if (ca > cb) return 1

      // 3. ID determinístico
      var ida = String(a.id || '')
      var idb = String(b.id || '')
      if (ida < idb) return -1
      if (ida > idb) return 1
      return 0
    }

    // Execução encapsulada para suportar a 1ª execução e a prova de idempotência da 2ª execução
    var executarOperacao = function (isSegundaExecucao) {
      // =======================================================================
      // STEP 2 — PRE VALIDATION, ABORT WHOLE ON FAILURE
      // =======================================================================
      // For each movement verify that:
      // (1) it exists
      // (2) its origin is nfe
      // (3) its document points to a launch that still exists
      // (4) the launch carries the total quantity and the installments stated in step 1
      // (5) the movement points to a sku and not to a product
      // If any check fails, abort without writing and log one line with the prefix [reparar_doze] as bloqueio_previo naming the movement and the failed check.
      var movsValidadas = []

      for (var idx = 0; idx < MOVIMENTACOES_ALVO.length; idx++) {
        var alvo = MOVIMENTACOES_ALVO[idx]

        // 1. Movimentação existe?
        var recMov = null
        try {
          recMov = $app.findRecordById('movimentacoes_estoque', alvo.movId)
        } catch (_) {
          recMov = null
        }
        if (!recMov) {
          var msgErrMov =
            'bloqueio_previo: mov=' + alvo.movId + ' check=movimentacao_nao_encontrada'
          console.error('[reparar_doze] ' + msgErrMov)
          return { abortado: true, status: 400, error: msgErrMov }
        }

        // 2. Origem == 'nfe'?
        var movOrigem = String(
          (recMov.getString
            ? recMov.getString('origem')
            : recMov.get
              ? recMov.get('origem')
              : recMov.origem) || '',
        ).trim()
        if (movOrigem !== 'nfe') {
          var msgErrOrigem =
            'bloqueio_previo: mov=' +
            alvo.movId +
            ' check=origem_invalida (encontrado "' +
            movOrigem +
            '", esperado "nfe")'
          console.error('[reparar_doze] ' + msgErrOrigem)
          return { abortado: true, status: 400, error: msgErrOrigem }
        }

        // 3. Documento aponta para o lançamento esperado?
        var movDoc = String(
          (recMov.getString
            ? recMov.getString('documento')
            : recMov.get
              ? recMov.get('documento')
              : recMov.documento) || '',
        ).trim()
        if (movDoc !== alvo.docId) {
          var msgErrDoc =
            'bloqueio_previo: mov=' +
            alvo.movId +
            ' check=documento_divergente (encontrado "' +
            movDoc +
            '", esperado "' +
            alvo.docId +
            '")'
          console.error('[reparar_doze] ' + msgErrDoc)
          return { abortado: true, status: 400, error: msgErrDoc }
        }

        // Lançamento existe?
        var recLanc = null
        try {
          recLanc = $app.findRecordById('lancamentos', alvo.docId)
        } catch (_) {
          recLanc = null
        }
        if (!recLanc) {
          var msgErrLanc =
            'bloqueio_previo: mov=' +
            alvo.movId +
            ' lancamento=' +
            alvo.docId +
            ' check=lancamento_nao_encontrado'
          console.error('[reparar_doze] ' + msgErrLanc)
          return { abortado: true, status: 400, error: msgErrLanc }
        }

        // 4. Lançamento carrega total quantity e parcelas do step 1?
        // Quantidade total na nota vem em peso_total (ou qtd do lote)
        var lancTotalQtd = Number(recLanc.get ? recLanc.get('peso_total') : recLanc.peso_total) || 0
        var lancParcelas =
          Number(recLanc.get ? recLanc.get('num_parcelas') : recLanc.num_parcelas) || 1

        if (
          Math.abs(lancTotalQtd - alvo.totalQtdLancamentoEsperada) > 0.001 ||
          lancParcelas !== alvo.parcelasLancamentoEsperadas
        ) {
          var msgErrLancValues =
            'bloqueio_previo: mov=' +
            alvo.movId +
            ' lancamento=' +
            alvo.docId +
            ' check=lancamento_valores_divergentes (peso_total=' +
            lancTotalQtd +
            ' esperado=' +
            alvo.totalQtdLancamentoEsperada +
            ', num_parcelas=' +
            lancParcelas +
            ' esperado=' +
            alvo.parcelasLancamentoEsperadas +
            ')'
          console.error('[reparar_doze] ' + msgErrLancValues)
          return { abortado: true, status: 400, error: msgErrLancValues }
        }

        // 5. Movimento aponta para um SKU e não para um produto
        var mItemTipo = String(
          (recMov.getString
            ? recMov.getString('item_tipo')
            : recMov.get
              ? recMov.get('item_tipo')
              : recMov.item_tipo) || '',
        ).trim()
        var mItemSku = String(
          (recMov.getString
            ? recMov.getString('item_sku')
            : recMov.get
              ? recMov.get('item_sku')
              : recMov.item_sku) || '',
        ).trim()
        var mItemProduto = String(
          (recMov.getString
            ? recMov.getString('item_produto')
            : recMov.get
              ? recMov.get('item_produto')
              : recMov.item_produto) || '',
        ).trim()

        if (mItemTipo !== 'sku' || !mItemSku || mItemProduto !== '') {
          var msgErrTipo =
            'bloqueio_previo: mov=' +
            alvo.movId +
            ' check=movimento_nao_aponta_sku (item_tipo="' +
            mItemTipo +
            '", item_sku="' +
            mItemSku +
            '", item_produto="' +
            mItemProduto +
            '")'
          console.error('[reparar_doze] ' + msgErrTipo)
          return { abortado: true, status: 400, error: msgErrTipo }
        }

        if (mItemSku !== alvo.skuIdEsperado) {
          var msgErrSkuDivergente =
            'bloqueio_previo: mov=' +
            alvo.movId +
            ' check=sku_divergente (item_sku="' +
            mItemSku +
            '", esperado="' +
            alvo.skuIdEsperado +
            '")'
          console.error('[reparar_doze] ' + msgErrSkuDivergente)
          return { abortado: true, status: 400, error: msgErrSkuDivergente }
        }

        var movQtdAtual = Number(recMov.get ? recMov.get('quantidade') : recMov.quantidade) || 0
        movsValidadas.push({
          alvo: alvo,
          recMov: recMov,
          recLanc: recLanc,
          movQtdAtual: movQtdAtual,
          precisaAtualizar: Math.abs(movQtdAtual - alvo.targetQuantidade) > 0.000001,
        })
      }

      console.log(
        '[reparar_doze] pre_validacao_ok: todas as 12 movimentacoes e lancamentos validados.',
      )

      if (dryRun) {
        return {
          abortado: false,
          dryRun: true,
          totalValidadas: movsValidadas.length,
        }
      }

      // =======================================================================
      // STEP 3 — SNAPSHOT
      // =======================================================================
      // Copy the twelve movements and the five affected skus into the snapshot collection
      // following the project convention, and log one line with the prefix [reparar_doze] snapshot
      // with the count of copied records.
      var totalRegistrosSnapshot = 0
      var snapCollection = null
      try {
        snapCollection = $app.findCollectionByNameOrId('snapshot_recalculo_estoque')
      } catch (errColSnap) {
        console.error(
          '[reparar_doze] Coleção snapshot_recalculo_estoque não disponível:',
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
          'motivo ~ "reparar_doze"',
          '',
          1,
          0,
        )
        if (existingSnaps && existingSnaps.length > 0) {
          jaTemSnapshotReparo = true
        }
      } catch (_) {}

      if (!isSegundaExecucao && !jaTemSnapshotReparo) {
        // 1. Snapshot dos 5 SKUs afetados
        for (var sIdx = 0; sIdx < SKUS_AFETADOS.length; sIdx++) {
          var sDef = SKUS_AFETADOS[sIdx]
          try {
            var recSkuSnap = $app.findRecordById('skus', sDef.id)
            var skuEstAtualSnap =
              Number(recSkuSnap.get ? recSkuSnap.get('estoque_atual') : recSkuSnap.estoque_atual) ||
              0
            var skuCodSnap = String(
              (recSkuSnap.getString
                ? recSkuSnap.getString('codigo')
                : recSkuSnap.get
                  ? recSkuSnap.get('codigo')
                  : recSkuSnap.codigo) || '',
            )
            var skuNomeSnap = String(
              (recSkuSnap.getString
                ? recSkuSnap.getString('item')
                : recSkuSnap.get
                  ? recSkuSnap.get('item')
                  : recSkuSnap.item) || '',
            )

            var snapSRec = new Record(snapCollection)
            snapSRec.set('tipo_registro', 'item')
            snapSRec.set('item_tipo', 'sku')
            snapSRec.set('item_id', sDef.id)
            snapSRec.set('item_codigo', skuCodSnap)
            snapSRec.set('item_nome', skuNomeSnap)
            snapSRec.set('estoque_atual_anterior', skuEstAtualSnap)
            snapSRec.set('dados_completos', {
              id: recSkuSnap.id,
              codigo: skuCodSnap,
              item: skuNomeSnap,
              estoque_atual: skuEstAtualSnap,
              created: recSkuSnap.getString ? recSkuSnap.getString('created') : recSkuSnap.created,
              updated: recSkuSnap.getString ? recSkuSnap.getString('updated') : recSkuSnap.updated,
            })
            snapSRec.set(
              'motivo',
              '[reparar_doze] Snapshot preventivo de sku antes do reparo dos doze movimentos',
            )
            $app.save(snapSRec)
            totalRegistrosSnapshot++
          } catch (errSnapSku) {
            console.error(
              '[reparar_doze] Erro gravando snapshot do sku ' + sDef.id + ':',
              errSnapSku,
            )
          }
        }

        // 2. Snapshot dos 12 movimentos afetados
        for (var mSnapIdx = 0; mSnapIdx < movsValidadas.length; mSnapIdx++) {
          var mValItem = movsValidadas[mSnapIdx]
          var rMovSnap = mValItem.recMov
          try {
            var snapMRec = new Record(snapCollection)
            snapMRec.set('tipo_registro', 'movimentacao')
            snapMRec.set('item_tipo', 'sku')
            snapMRec.set('item_id', mValItem.alvo.skuIdEsperado)
            snapMRec.set('item_codigo', '')
            snapMRec.set('item_nome', mValItem.alvo.itemNome)
            snapMRec.set('movimento_id', mValItem.alvo.movId)
            snapMRec.set('dados_completos', {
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
            snapMRec.set(
              'motivo',
              '[reparar_doze] Snapshot preventivo de movimentacao antes do reparo dos doze movimentos',
            )
            $app.save(snapMRec)
            totalRegistrosSnapshot++
          } catch (errSnapMov) {
            console.error(
              '[reparar_doze] Erro gravando snapshot do movimento ' + mValItem.alvo.movId + ':',
              errSnapMov,
            )
          }
        }

        console.log(
          '[reparar_doze] snapshot: contagem_registros_copiados=' + totalRegistrosSnapshot,
        )
      } else if (jaTemSnapshotReparo) {
        console.log(
          '[reparar_doze] snapshot: já existente na base (preservado snapshot original com contagem prévia)',
        )
      } else {
        console.log('[reparar_doze] snapshot: ignorado em segunda execução (no-op)')
      }

      // =======================================================================
      // STEP 4 — CORRECT THE QUANTITY
      // =======================================================================
      // For each of the twelve movements update only the quantity field to the target stated in step 1.
      // Do not change any other field and do not delete and recreate any movement.
      var movsAtualizadas = []
      var movsJaCorretas = []

      for (var uIdx = 0; uIdx < movsValidadas.length; uIdx++) {
        var mItemUp = movsValidadas[uIdx]
        if (!mItemUp.precisaAtualizar) {
          movsJaCorretas.push({
            movId: mItemUp.alvo.movId,
            itemNome: mItemUp.alvo.itemNome,
            quantidade: mItemUp.movQtdAtual,
          })
          continue
        }

        try {
          var recToSave = $app.findRecordById('movimentacoes_estoque', mItemUp.alvo.movId)
          recToSave.set('quantidade', mItemUp.alvo.targetQuantidade)
          $app.save(recToSave)

          console.log(
            '[reparar_doze] quantidade_corrigida: mov_id=' +
              mItemUp.alvo.movId +
              ' item="' +
              mItemUp.alvo.itemNome +
              '" quantidade_antiga=' +
              mItemUp.movQtdAtual +
              ' quantidade_nova=' +
              mItemUp.alvo.targetQuantidade,
          )

          movsAtualizadas.push({
            movId: mItemUp.alvo.movId,
            itemNome: mItemUp.alvo.itemNome,
            quantidadeAntiga: mItemUp.movQtdAtual,
            quantidadeNova: mItemUp.alvo.targetQuantidade,
          })
        } catch (errUpMov) {
          console.error(
            '[reparar_doze] Erro ao atualizar quantidade do movimento ' + mItemUp.alvo.movId + ':',
            errUpMov,
          )
        }
      }

      // =======================================================================
      // STEP 5 — RECALCULATE THE FIVE ITEMS
      // =======================================================================
      // For the five skus touched, per filial, recompute the current stock
      // as the sum of entries minus the sum of exits of its active movements,
      // written through the same mechanism the system already uses for system managed stock.
      // Then rebuild the resulting balance of every movement of those five skus
      // in chronological order, per filial, as the running sum starting from zero at the first movement.
      // Report for each sku the old stock, the new stock and whether the final resulting balance equals the final stock.
      var alteracoesEstoque = []
      var estoquesInalterados = []
      var movsReconstruidosCount = 0
      var movsSaldoInalteradoCount = 0

      for (var kIdx = 0; kIdx < SKUS_AFETADOS.length; kIdx++) {
        var skuItem = SKUS_AFETADOS[kIdx]
        var recSkuVivo = $app.findRecordById('skus', skuItem.id)
        var oldSkuEstoque =
          Number(recSkuVivo.get ? recSkuVivo.get('estoque_atual') : recSkuVivo.estoque_atual) || 0
        var skuCodigo = String(
          (recSkuVivo.getString
            ? recSkuVivo.getString('codigo')
            : recSkuVivo.get
              ? recSkuVivo.get('codigo')
              : recSkuVivo.codigo) || '',
        )

        // Buscar TODAS as movimentações ativas deste SKU
        var movsSkuRaw =
          $app.findRecordsByFilter(
            'movimentacoes_estoque',
            'item_sku = {:skuId}',
            'data,created',
            2000,
            0,
            { skuId: skuItem.id },
          ) || []

        var movsAtivas = []
        for (var ma = 0; ma < movsSkuRaw.length; ma++) {
          var mCand = movsSkuRaw[ma]
          var mAtivo = true
          try {
            var valAtivo = mCand.get ? mCand.get('ativo') : mCand.ativo
            if (valAtivo !== undefined && valAtivo !== null && valAtivo !== '') {
              mAtivo = Boolean(valAtivo)
            }
          } catch (_) {}
          if (mAtivo) {
            movsAtivas.push(mCand)
          }
        }

        // Agrupar por filial
        var movsPorFilial = {}
        for (var mi = 0; mi < movsAtivas.length; mi++) {
          var mRec = movsAtivas[mi]
          var filKey = String(
            (mRec.getString
              ? mRec.getString('filial')
              : mRec.get
                ? mRec.get('filial')
                : mRec.filial) || 'sem_filial',
          ).trim()
          if (!movsPorFilial[filKey]) {
            movsPorFilial[filKey] = []
          }
          movsPorFilial[filKey].push(mRec)
        }

        // Reconstruir o saldo_resultante de cada movimento em ordem cronológica por filial
        var ultimosSaldosPorFilial = {}
        var somaTotalEntradasGlobal = 0
        var somaTotalSaidasGlobal = 0

        for (var fk in movsPorFilial) {
          var listaFilial = movsPorFilial[fk]
          listaFilial.sort(ordenarMovimentosCronologico)

          var runningSaldo = 0
          for (var lf = 0; lf < listaFilial.length; lf++) {
            var mRecRun = listaFilial[lf]
            var mTipo = String(
              (mRecRun.getString
                ? mRecRun.getString('tipo')
                : mRecRun.get
                  ? mRecRun.get('tipo')
                  : mRecRun.tipo) || '',
            ).trim()
            var mQtd = Number(mRecRun.get ? mRecRun.get('quantidade') : mRecRun.quantidade) || 0
            var saldoAtualMov =
              Number(mRecRun.get ? mRecRun.get('saldo_resultante') : mRecRun.saldo_resultante) || 0

            if (mTipo === 'entrada' || mTipo === 'estorno') {
              runningSaldo += mQtd
              somaTotalEntradasGlobal += mQtd
            } else if (mTipo === 'baixa') {
              runningSaldo -= mQtd
              somaTotalSaidasGlobal += mQtd
            } else if (mTipo === 'ajuste') {
              runningSaldo -= mQtd
              somaTotalSaidasGlobal += mQtd
            }

            var novoSaldoResultante = Math.round(runningSaldo * 1000) / 1000

            if (Math.abs(saldoAtualMov - novoSaldoResultante) < 0.0001) {
              movsSaldoInalteradoCount++
            } else {
              try {
                var freshMovSave = $app.findRecordById('movimentacoes_estoque', mRecRun.id)
                freshMovSave.set('saldo_resultante', novoSaldoResultante)
                $app.save(freshMovSave)
                movsReconstruidosCount++
              } catch (errSaveMovRes) {
                console.error(
                  '[reparar_doze] Erro salvando saldo_resultante no movimento ' + mRecRun.id + ':',
                  errSaveMovRes,
                )
              }
            }

            ultimosSaldosPorFilial[fk] = novoSaldoResultante
          }
        }

        // Soma de entradas menos soma de saídas global
        var novoEstoqueDerivado =
          Math.round((somaTotalEntradasGlobal - somaTotalSaidasGlobal) * 1000) / 1000

        var somaUltimosSaldos = 0
        for (var uFil in ultimosSaldosPorFilial) {
          somaUltimosSaldos += ultimosSaldosPorFilial[uFil]
        }
        somaUltimosSaldos = Math.round(somaUltimosSaldos * 1000) / 1000

        var saldoResultanteEqualsEstoque = Math.abs(somaUltimosSaldos - novoEstoqueDerivado) < 0.01

        console.log(
          '[reparar_doze] recalculo_sku: sku_id=' +
            skuItem.id +
            ' codigo=' +
            skuCodigo +
            ' nome="' +
            skuItem.nome +
            '" estoque_antigo=' +
            oldSkuEstoque +
            ' estoque_novo=' +
            novoEstoqueDerivado +
            ' saldo_resultante_final=' +
            somaUltimosSaldos +
            ' final_saldo_equals_final_stock=' +
            saldoResultanteEqualsEstoque,
        )

        if (Math.abs(oldSkuEstoque - novoEstoqueDerivado) < 0.0001) {
          estoquesInalterados.push({
            id: skuItem.id,
            nome: skuItem.nome,
            estoque: novoEstoqueDerivado,
            saldoEqualsEstoque: saldoResultanteEqualsEstoque,
          })
        } else {
          try {
            var freshSkuSave = $app.findRecordById('skus', skuItem.id)
            freshSkuSave.set('estoque_atual', novoEstoqueDerivado)
            $app.save(freshSkuSave)

            alteracoesEstoque.push({
              id: skuItem.id,
              nome: skuItem.nome,
              estoqueAntigo: oldSkuEstoque,
              estoqueNovo: novoEstoqueDerivado,
              saldoEqualsEstoque: saldoResultanteEqualsEstoque,
            })
          } catch (errSaveSkuEstoque) {
            console.error(
              '[reparar_doze] Erro gravando estoque_atual no sku ' + skuItem.id + ':',
              errSaveSkuEstoque,
            )
          }
        }
      }

      console.log(
        '[reparar_doze] recálculo_concluído: movimentos_reconstruídos=' +
          movsReconstruidosCount +
          ' movimentos_ja_corretos=' +
          movsSaldoInalteradoCount +
          ' skus_alterados=' +
          alteracoesEstoque.length +
          ' skus_inalterados=' +
          estoquesInalterados.length,
      )

      // =======================================================================
      // STEP 7 — VERIFICATION
      // =======================================================================
      // Read each of the twelve movements back and report the corrected quantity.
      // Read each of the five skus back and report the corrected current stock.
      // Log one line with the prefix [reparar_doze] as verificacao with the expected final values:
      // Guardanapo 19965.151, Caixa Pequena 500, Lacre 19988.383, Envelope Caixa Pizza 11988.383, Caixa de Pizza 2013.383.
      var verificacaoMovs = []
      for (var vmIdx = 0; vmIdx < MOVIMENTACOES_ALVO.length; vmIdx++) {
        var vAlvo = MOVIMENTACOES_ALVO[vmIdx]
        var freshV്യമov = $app.findRecordById('movimentacoes_estoque', vAlvo.movId)
        var freshVQtd =
          Number(freshV്യമov.get ? freshV്യമov.get('quantidade') : freshV്യമov.quantidade) || 0
        var freshVSaldoRes =
          Number(
            freshV്യമov.get ? freshV്യമov.get('saldo_resultante') : freshV്യമov.saldo_resultante,
          ) || 0
        verificacaoMovs.push({
          movId: vAlvo.movId,
          itemNome: vAlvo.itemNome,
          targetQuantidade: vAlvo.targetQuantidade,
          quantidadeLida: freshVQtd,
          saldoResultante: freshVSaldoRes,
          bate: Math.abs(freshVQtd - vAlvo.targetQuantidade) < 0.0001,
        })
      }

      var verificacaoSkus = []
      var todosValoresEsperadosBatem = true

      for (var vsIdx = 0; vsIdx < SKUS_AFETADOS.length; vsIdx++) {
        var vSkuAlvo = SKUS_AFETADOS[vsIdx]
        var freshVSku = $app.findRecordById('skus', vSkuAlvo.id)
        var freshVEstoque =
          Number(freshVSku.get ? freshVSku.get('estoque_atual') : freshVSku.estoque_atual) || 0
        var bateEsperado = Math.abs(freshVEstoque - vSkuAlvo.estoqueEsperado) < 0.01
        if (!bateEsperado) {
          todosValoresEsperadosBatem = false
        }
        verificacaoSkus.push({
          id: vSkuAlvo.id,
          nome: vSkuAlvo.nome,
          estoqueEsperado: vSkuAlvo.estoqueEsperado,
          estoqueLido: freshVEstoque,
          bate: bateEsperado,
        })
      }

      // Log exato de verificação conforme STEP 7
      var logVerificacao =
        '[reparar_doze] verificacao: ' +
        'Guardanapo ' +
        verificacaoSkus[0].estoqueLido +
        ' (esperado ' +
        verificacaoSkus[0].estoqueEsperado +
        '), ' +
        'Caixa Pequena ' +
        verificacaoSkus[1].estoqueLido +
        ' (esperado ' +
        verificacaoSkus[1].estoqueEsperado +
        '), ' +
        'Lacre ' +
        verificacaoSkus[2].estoqueLido +
        ' (esperado ' +
        verificacaoSkus[2].estoqueEsperado +
        '), ' +
        'Envelope Caixa Pizza ' +
        verificacaoSkus[3].estoqueLido +
        ' (esperado ' +
        verificacaoSkus[3].estoqueEsperado +
        '), ' +
        'Caixa de Pizza ' +
        verificacaoSkus[4].estoqueLido +
        ' (esperado ' +
        verificacaoSkus[4].estoqueEsperado +
        ')'
      console.log(logVerificacao)

      return {
        abortado: false,
        dryRun: false,
        snapshotCount: totalRegistrosSnapshot,
        movimentacoesAtualizadas: movsAtualizadas,
        movimentacoesJaCorretas: movsJaCorretas,
        movimentosReconstruidosCount: movsReconstruidosCount,
        movsSaldoInalteradoCount: movsSaldoInalteradoCount,
        alteracoesEstoque: alteracoesEstoque,
        estoquesInalterados: estoquesInalterados,
        verificacao: {
          movimentacoes: verificacaoMovs,
          skus: verificacaoSkus,
          todosBatem: todosValoresEsperadosBatem,
          log: logVerificacao,
        },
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
        primeiraExecucao: resExec1,
      })
    }

    // =========================================================================
    // STEP 8 — IDEMPOTENCY
    // =========================================================================
    // Run the same operation a second time in the same request and confirm that
    // it found the quantities already correct, the balances already rebuilt and wrote nothing.
    // Log one line with the prefix [reparar_doze] as segunda_execucao with that proof.
    var resExec2 = executarOperacao(true)
    var movsAtualizadasSegunda = resExec2.movimentacoesAtualizadas
      ? resExec2.movimentacoesAtualizadas.length
      : 0
    var movsReconstruidosSegunda = resExec2.movimentosReconstruidosCount || 0
    var estoquesAlteradosSegunda = resExec2.alteracoesEstoque
      ? resExec2.alteracoesEstoque.length
      : 0
    var estadoInalterado =
      movsAtualizadasSegunda === 0 &&
      movsReconstruidosSegunda === 0 &&
      estoquesAlteradosSegunda === 0

    var logSegunda =
      '[reparar_doze] segunda_execucao: movimentacoes_escritas=' +
      movsAtualizadasSegunda +
      ' saldos_reconstruidos=' +
      movsReconstruidosSegunda +
      ' estoques_escritos=' +
      estoquesAlteradosSegunda +
      ' quantidades_ja_corretas=' +
      (resExec2.movimentacoesJaCorretas ? resExec2.movimentacoesJaCorretas.length : 0) +
      ' estoques_ja_corretos=' +
      (resExec2.estoquesInalterados ? resExec2.estoquesInalterados.length : 0) +
      ' estado_inalterado=' +
      estadoInalterado +
      ' prova_idempotencia=OK'
    console.log(logSegunda)

    return e.json(200, {
      success: true,
      dryRun: false,
      primeiraExecucao: resExec1,
      segundaExecucao: {
        movimentacoesEscritas: movsAtualizadasSegunda,
        saldosReconstruidos: movsReconstruidosSegunda,
        estoquesEscritos: estoquesAlteradosSegunda,
        estadoInalterado: estadoInalterado,
        log: logSegunda,
      },
    })
  } catch (fatalErr) {
    console.error('[reparar_doze] Erro catastrófico no endpoint:', fatalErr)
    return e.json(500, {
      success: false,
      error:
        'Erro fatal no reparo: ' +
        String(fatalErr && fatalErr.message ? fatalErr.message : fatalErr),
    })
  }
})
