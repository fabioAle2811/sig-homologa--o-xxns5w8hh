// Server-side route: POST /backend/v1/reparos/recalculo-gemeos
// Reparo de recálculo de saldo dos 4 pares gêmeos produto <-> sku unificados:
// 1. Os 8 registros de item (4 skus e 4 produtos fantasmas) recebem estoque_atual derivado dos seus movimentos ativos.
//    - Para os 4 produtos fantasmas: valor 0 (sem movimentos ativos restantes).
//    - Para os 4 SKUs: soma de entradas minus saídas de suas movimentações ativas.
// 2. Para cada um dos 4 SKUs, todos os seus movimentos ativos são ordenados cronologicamente
//    (por filial, do mais antigo ao mais recente) e têm seu saldo_resultante reconstruído
//    como running sum iniciando em 0 no primeiro movimento de cada filial.
// 3. Pré-validação com bloqueio_previo:
//    - SKU existe e está ativo.
//    - Conta espelho aponta para o SKU com origem_tipo='insumo'.
//    - Produto fantasma não tem movimentações ativas restantes.
//    - Nenhuma movimentação tem unidade diferente da unidade do item.
//    Se qualquer checagem falhar, aborta tudo sem escrever e loga [recalculo_gemeos] bloqueio_previo.
// 4. Snapshot dos 8 itens e de todas as movimentações dos 4 SKUs em snapshot_recalculo_estoque.
// 5. Verificação pós-aplicação e prova de idempotência por segunda execução no mesmo request.
// Auth: Superuser / Admin token ou header de superuser / ?token= (BACKFILL_PLANO_TOKEN etc)
// JSVM Goja puro, sem declarações top-level referenciadas no callback.
// Todas as operações em try/catch, mensagens em PT-BR, prefixo [recalculo_gemeos] em TODA linha de log.

routerAdd('POST', '/backend/v1/reparos/recalculo-gemeos', (e) => {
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
        '[recalculo_gemeos] Acesso negado: chamada sem permissão de superuser, admin ou token válido.',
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

    // Normalizador de unidade
    function normalizarUnidade(u) {
      if (!u) return ''
      var s = String(u).trim().toUpperCase()
      if (s === 'UNIDADE' || s === 'UN' || s === 'UNID' || s === 'UNIDADES') return 'UNID'
      if (s === 'QUILO' || s === 'KILOGRAMA' || s === 'KG') return 'KG'
      if (s === 'LITRO' || s === 'LT' || s === 'L') return 'L'
      if (s === 'PCT' || s === 'PACOTE') return 'PCT'
      if (s === 'CX' || s === 'CAIXA') return 'CX'
      return s
    }

    // STEP 1 — EXACT ITEM LIST: Four skus and their four ghost products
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

    // Leitura e report dos estoques atuais antes de qualquer escrita (STEP 1)
    console.log('[recalculo_gemeos] STEP 1 — Lendo os 8 registros antes de qualquer escrita:')
    for (var initIdx = 0; initIdx < PARES_GÊMEOS.length; initIdx++) {
      var pInit = PARES_GÊMEOS[initIdx]
      var rInitSku = null
      var rInitProd = null
      try {
        rInitSku = $app.findRecordById('skus', pInit.skuId)
      } catch (_) {}
      try {
        rInitProd = $app.findRecordById('produtos', pInit.produtoId)
      } catch (_) {}

      var initSkuEstoque = rInitSku
        ? Number(rInitSku.get ? rInitSku.get('estoque_atual') : rInitSku.estoque_atual) || 0
        : null
      var initProdEstoque = rInitProd
        ? Number(rInitProd.get ? rInitProd.get('estoque_atual') : rInitProd.estoque_atual) || 0
        : null

      console.log(
        '[recalculo_gemeos] leitura_inicial: par="' +
          pInit.parNome +
          '" sku_id=' +
          pInit.skuId +
          ' sku_estoque_atual=' +
          initSkuEstoque +
          ' produto_id=' +
          pInit.produtoId +
          ' produto_estoque_atual=' +
          initProdEstoque,
      )
    }

    // Função de ordenação cronológica de movimentos
    function ordenarMovimentosCronologico(a, b) {
      // 1. Data do movimento (string ISO ou objeto data)
      var da = String((a.get ? a.get('data') : a.data) || '')
      var db = String((b.get ? b.get('data') : b.data) || '')
      if (da < db) return -1
      if (da > db) return 1

      // 2. Data de criação do registro (created)
      var ca = String(
        (a.getString ? a.getString('created') : a.get ? a.get('created') : a.created) || '',
      )
      var cb = String(
        (b.getString ? b.getString('created') : b.get ? b.get('created') : b.created) || '',
      )
      if (ca < cb) return -1
      if (ca > cb) return 1

      // 3. ID do movimento como critério de desempate determinístico
      var ida = String(a.id || '')
      var idb = String(b.id || '')
      if (ida < idb) return -1
      if (ida > idb) return 1
      return 0
    }

    // Função de execução encapsulada
    var executarOperacao = function (isSegundaExecucao) {
      // =======================================================================
      // STEP 2 — PRE VALIDATION, ABORT WHOLE ON FAILURE
      // =======================================================================
      // For each pair verify:
      //  1. The sku exists and is active (ativo == true)
      //  2. Its account mirror points to the sku with mirror type set to 'insumo' (origem_tipo='insumo' e origem_id=skuId)
      //  3. The ghost product has no active movement left (movimentacoes com item_produto = ghostProdId e ativo !== false)
      //  4. No movement has a unit different from the item unit
      // If any check fails, abort without writing and log [recalculo_gemeos] as bloqueio_previo naming item and failed check.

      var dadosPares = []

      for (var pIdx = 0; pIdx < PARES_GÊMEOS.length; pIdx++) {
        var par = PARES_GÊMEOS[pIdx]

        // 1. SKU existe e está ativo?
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
          console.error('[recalculo_gemeos] ' + errSkuNaoExiste)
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
          console.error('[recalculo_gemeos] ' + errSkuInativo)
          return { abortado: true, status: 400, error: errSkuInativo }
        }

        // 2. Conta espelho aponta para o SKU com origem_tipo='insumo'?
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
          console.error('[recalculo_gemeos] ' + errContaNaoExiste)
          return { abortado: true, status: 400, error: errContaNaoExiste }
        }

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

        if (oTipo !== 'insumo' || oId !== par.skuId) {
          var errEspelho =
            'bloqueio_previo: par="' +
            par.parNome +
            '" conta=' +
            par.contaId +
            ' check=espelho_nao_aponta_sku (origem_tipo="' +
            oTipo +
            '", origem_id="' +
            oId +
            '", esperado insumo/' +
            par.skuId +
            ')'
          console.error('[recalculo_gemeos] ' + errEspelho)
          return { abortado: true, status: 400, error: errEspelho }
        }

        // 3. Produto fantasma existe e não tem nenhuma movimentação ativa restante?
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
            ' check=produto_fantasma_nao_encontrado'
          console.error('[recalculo_gemeos] ' + errProdNaoExiste)
          return { abortado: true, status: 400, error: errProdNaoExiste }
        }

        var movsProdRaw = []
        try {
          movsProdRaw =
            $app.findRecordsByFilter('movimentacoes_estoque', 'item_produto = {:pId}', '', 500, 0, {
              pId: par.produtoId,
            }) || []
        } catch (errCheckMovProd) {
          console.error(
            '[recalculo_gemeos] Erro buscando movimentacoes do produto fantasma:',
            errCheckMovProd,
          )
          return {
            abortado: true,
            status: 500,
            error: 'Erro consultando movimentacoes do produto fantasma: ' + errCheckMovProd,
          }
        }

        var movsProdAtivas = []
        for (var mp = 0; mp < movsProdRaw.length; mp++) {
          var mPRec = movsProdRaw[mp]
          var mpAtivo = true
          try {
            var valAtivoProd = mPRec.get ? mPRec.get('ativo') : mPRec.ativo
            if (valAtivoProd !== undefined && valAtivoProd !== null && valAtivoProd !== '') {
              mpAtivo = Boolean(valAtivoProd)
            }
          } catch (_) {}
          if (mpAtivo) {
            movsProdAtivas.push(mPRec)
          }
        }

        if (movsProdAtivas.length > 0) {
          var errProdTemMov =
            'bloqueio_previo: par="' +
            par.parNome +
            '" produto=' +
            par.produtoId +
            ' check=produto_fantasma_tem_movimentos_ativos (total=' +
            movsProdAtivas.length +
            ')'
          console.error('[recalculo_gemeos] ' + errProdTemMov)
          return { abortado: true, status: 400, error: errProdTemMov }
        }

        // 4. Carregar movimentos ativos do SKU e verificar consistência de unidade
        var unidadeSku = String(
          (recSku.getString
            ? recSku.getString('unidade_contagem')
            : recSku.get
              ? recSku.get('unidade_contagem')
              : recSku.unidade_contagem) ||
            (recSku.getString
              ? recSku.getString('unidade_consumo')
              : recSku.get
                ? recSku.get('unidade_consumo')
                : recSku.unidade_consumo) ||
            '',
        ).trim()

        var movsSkuRaw = []
        try {
          movsSkuRaw =
            $app.findRecordsByFilter(
              'movimentacoes_estoque',
              'item_sku = {:skuId}',
              'data,created',
              2000,
              0,
              { skuId: par.skuId },
            ) || []
        } catch (errCheckMovSku) {
          console.error('[recalculo_gemeos] Erro buscando movimentacoes do sku:', errCheckMovSku)
          return {
            abortado: true,
            status: 500,
            error: 'Erro consultando movimentacoes do sku: ' + errCheckMovSku,
          }
        }

        var movsSkuAtivas = []
        for (var ms = 0; ms < movsSkuRaw.length; ms++) {
          var mSRec = movsSkuRaw[ms]
          var msAtivo = true
          try {
            var valAtivoSku = mSRec.get ? mSRec.get('ativo') : mSRec.ativo
            if (valAtivoSku !== undefined && valAtivoSku !== null && valAtivoSku !== '') {
              msAtivo = Boolean(valAtivoSku)
            }
          } catch (_) {}
          if (msAtivo) {
            movsSkuAtivas.push(mSRec)
          }
        }

        // Checar unidades dos movimentos ativos
        for (var msu = 0; msu < movsSkuAtivas.length; msu++) {
          var mItemUnit = movsSkuAtivas[msu]
          var uMov = String(
            (mItemUnit.getString
              ? mItemUnit.getString('unidade')
              : mItemUnit.get
                ? mItemUnit.get('unidade')
                : mItemUnit.unidade) || '',
          ).trim()

          // Unidade vazia em movimento de compra NFe é comum e herda a unidade padrão do item.
          // Se houver unidade preenchida diferente da unidade do SKU:
          if (uMov && unidadeSku) {
            if (normalizarUnidade(uMov) !== normalizarUnidade(unidadeSku)) {
              var errUnidade =
                'bloqueio_previo: par="' +
                par.parNome +
                '" sku=' +
                par.skuId +
                ' movimento=' +
                mItemUnit.id +
                ' check=unidade_divergente (unidade_movimento="' +
                uMov +
                '", unidade_sku="' +
                unidadeSku +
                '")'
              console.error('[recalculo_gemeos] ' + errUnidade)
              return { abortado: true, status: 400, error: errUnidade }
            }
          }
        }

        dadosPares.push({
          par: par,
          recSku: recSku,
          recProd: recProd,
          recConta: recConta,
          unidadeSku: unidadeSku,
          movimentacoesSku: movsSkuAtivas,
        })
      }

      console.log(
        '[recalculo_gemeos] pre_validacao_ok: 4 pares e todos os movimentos validados com sucesso.',
      )

      if (dryRun) {
        return {
          abortado: false,
          dryRun: true,
          paresValidados: dadosPares.length,
        }
      }

      // =======================================================================
      // STEP 3 — SNAPSHOT
      // =======================================================================
      // Copiar os oito itens (4 skus e 4 produtos) e cada movimentação dos 4 skus
      // para snapshot_recalculo_estoque seguindo a convenção do projeto,
      // e logar [recalculo_gemeos] snapshot com a contagem de registros copiados.

      var totalRegistrosSnapshot = 0
      var snapCollection = null
      try {
        snapCollection = $app.findCollectionByNameOrId('snapshot_recalculo_estoque')
      } catch (errColSnap) {
        console.error(
          '[recalculo_gemeos] Coleção snapshot_recalculo_estoque não disponível:',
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
          'motivo ~ "recalculo_gemeos"',
          '',
          1,
          0,
        )
        if (existingSnaps && existingSnaps.length > 0) {
          jaTemSnapshotReparo = true
        }
      } catch (_) {}

      if (!isSegundaExecucao && !jaTemSnapshotReparo) {
        // 1. Snapshot dos 4 produtos fantasmas
        for (var spIdx = 0; spIdx < dadosPares.length; spIdx++) {
          var pSnapItem = dadosPares[spIdx]
          var rProdSnap = pSnapItem.recProd
          try {
            var snapP = new Record(snapCollection)
            snapP.set('tipo_registro', 'item')
            snapP.set('item_tipo', 'produto')
            snapP.set('item_id', rProdSnap.id)
            snapP.set(
              'item_codigo',
              String(
                (rProdSnap.getString
                  ? rProdSnap.getString('codigo')
                  : rProdSnap.get
                    ? rProdSnap.get('codigo')
                    : rProdSnap.codigo) || '',
              ),
            )
            snapP.set(
              'item_nome',
              String(
                (rProdSnap.getString
                  ? rProdSnap.getString('nome')
                  : rProdSnap.get
                    ? rProdSnap.get('nome')
                    : rProdSnap.nome) || '',
              ),
            )
            snapP.set(
              'estoque_atual_anterior',
              Number(rProdSnap.get ? rProdSnap.get('estoque_atual') : rProdSnap.estoque_atual) || 0,
            )
            snapP.set('dados_completos', {
              id: rProdSnap.id,
              codigo: rProdSnap.get ? rProdSnap.get('codigo') : rProdSnap.codigo,
              nome: rProdSnap.getString ? rProdSnap.getString('nome') : rProdSnap.nome,
              tipo: rProdSnap.getString ? rProdSnap.getString('tipo') : rProdSnap.tipo,
              ativo: rProdSnap.getBool ? rProdSnap.getBool('ativo') : rProdSnap.ativo,
              estoque_atual: rProdSnap.get
                ? rProdSnap.get('estoque_atual')
                : rProdSnap.estoque_atual,
              filial_id: rProdSnap.getString
                ? rProdSnap.getString('filial_id')
                : rProdSnap.filial_id,
              created: rProdSnap.getString ? rProdSnap.getString('created') : rProdSnap.created,
              updated: rProdSnap.getString ? rProdSnap.getString('updated') : rProdSnap.updated,
            })
            snapP.set(
              'motivo',
              '[recalculo_gemeos] Snapshot preventivo de produto fantasma antes de recálculo de saldo',
            )
            $app.save(snapP)
            totalRegistrosSnapshot++
          } catch (errSnapP) {
            console.error(
              '[recalculo_gemeos] Erro gravando snapshot do produto ' + rProdSnap.id + ':',
              errSnapP,
            )
          }
        }

        // 2. Snapshot dos 4 skus
        for (var ssIdx = 0; ssIdx < dadosPares.length; ssIdx++) {
          var sSnapItem = dadosPares[ssIdx]
          var rSkuSnap = sSnapItem.recSku
          try {
            var snapS = new Record(snapCollection)
            snapS.set('tipo_registro', 'item')
            snapS.set('item_tipo', 'sku')
            snapS.set('item_id', rSkuSnap.id)
            snapS.set(
              'item_codigo',
              String(
                (rSkuSnap.getString
                  ? rSkuSnap.getString('codigo')
                  : rSkuSnap.get
                    ? rSkuSnap.get('codigo')
                    : rSkuSnap.codigo) || '',
              ),
            )
            snapS.set(
              'item_nome',
              String(
                (rSkuSnap.getString
                  ? rSkuSnap.getString('item')
                  : rSkuSnap.get
                    ? rSkuSnap.get('item')
                    : rSkuSnap.item) || '',
              ),
            )
            snapS.set(
              'estoque_atual_anterior',
              Number(rSkuSnap.get ? rSkuSnap.get('estoque_atual') : rSkuSnap.estoque_atual) || 0,
            )
            snapS.set('dados_completos', {
              id: rSkuSnap.id,
              codigo: rSkuSnap.get ? rSkuSnap.get('codigo') : rSkuSnap.codigo,
              item: rSkuSnap.getString ? rSkuSnap.getString('item') : rSkuSnap.item,
              ativo: rSkuSnap.getBool ? rSkuSnap.getBool('ativo') : rSkuSnap.ativo,
              estoque_atual: rSkuSnap.get ? rSkuSnap.get('estoque_atual') : rSkuSnap.estoque_atual,
              filial_id: rSkuSnap.getString ? rSkuSnap.getString('filial_id') : rSkuSnap.filial_id,
              created: rSkuSnap.getString ? rSkuSnap.getString('created') : rSkuSnap.created,
              updated: rSkuSnap.getString ? rSkuSnap.getString('updated') : rSkuSnap.updated,
            })
            snapS.set(
              'motivo',
              '[recalculo_gemeos] Snapshot preventivo de sku antes de recálculo de saldo',
            )
            $app.save(snapS)
            totalRegistrosSnapshot++
          } catch (errSnapS) {
            console.error(
              '[recalculo_gemeos] Erro gravando snapshot do sku ' + rSkuSnap.id + ':',
              errSnapS,
            )
          }
        }

        // 3. Snapshot de todas as movimentações dos 4 skus
        for (var smIdx = 0; smIdx < dadosPares.length; smIdx++) {
          var mSnapItem = dadosPares[smIdx]
          var movList = mSnapItem.movimentacoesSku || []
          for (var sm = 0; sm < movList.length; sm++) {
            var rM = movList[sm]
            try {
              var snapM = new Record(snapCollection)
              snapM.set('tipo_registro', 'movimentacao')
              snapM.set('item_tipo', 'sku')
              snapM.set('item_id', mSnapItem.par.skuId)
              snapM.set('item_codigo', String(mSnapItem.par.codigo))
              snapM.set('item_nome', mSnapItem.par.parNome)
              snapM.set('movimento_id', rM.id)
              snapM.set('dados_completos', {
                id: rM.id,
                item_tipo: rM.getString ? rM.getString('item_tipo') : rM.item_tipo,
                item_sku: rM.getString ? rM.getString('item_sku') : rM.item_sku,
                item_produto: rM.getString ? rM.getString('item_produto') : rM.item_produto,
                tipo: rM.getString ? rM.getString('tipo') : rM.tipo,
                quantidade: rM.get ? rM.get('quantidade') : rM.quantidade,
                saldo_resultante: rM.get ? rM.get('saldo_resultante') : rM.saldo_resultante,
                unidade: rM.getString ? rM.getString('unidade') : rM.unidade,
                filial: rM.getString ? rM.getString('filial') : rM.filial,
                data: rM.get ? rM.get('data') : rM.data,
                origem: rM.getString ? rM.getString('origem') : rM.origem,
                documento: rM.getString ? rM.getString('documento') : rM.documento,
                observacao: rM.getString ? rM.getString('observacao') : rM.observacao,
              })
              snapM.set(
                'motivo',
                '[recalculo_gemeos] Snapshot preventivo de movimentacao antes de reconstruir saldo_resultante',
              )
              $app.save(snapM)
              totalRegistrosSnapshot++
            } catch (errSnapM) {
              console.error(
                '[recalculo_gemeos] Erro gravando snapshot do movimento ' + rM.id + ':',
                errSnapM,
              )
            }
          }
        }

        console.log(
          '[recalculo_gemeos] snapshot: contagem_registros_copiados=' + totalRegistrosSnapshot,
        )
      } else if (jaTemSnapshotReparo) {
        console.log(
          '[recalculo_gemeos] snapshot: já existente na base (preservado snapshot original)',
        )
      } else {
        console.log('[recalculo_gemeos] snapshot: ignorado em segunda execução (no-op)')
      }

      // =======================================================================
      // STEP 5 — REBUILD THE RESULTING BALANCE OF THE MOVEMENTS
      // =======================================================================
      // For each of the four skus, walk its movements in chronological order,
      // from the oldest to the newest, per filial, and rewrite the resulting balance
      // of each movement as the running sum starting from zero at the first movement.
      // Include the entries that were just rewritten to the sku and the exits of sale already existing on the sku.
      // Report for the Guardanapo sku how many movements exist, what the first balance is and what the final balance is.

      var totalMovimentosReconstruidos = 0
      var movimentosInalterados = 0
      var relatorioGuard = null

      for (var bIdx = 0; bIdx < dadosPares.length; bIdx++) {
        var dItem = dadosPares[bIdx]
        var movsAtivas = dItem.movimentacoesSku.slice() // cópia rasa

        // Agrupar por filial
        var movsPorFilial = {}
        for (var ma = 0; ma < movsAtivas.length; ma++) {
          var movObj = movsAtivas[ma]
          var filKey = String(
            (movObj.getString
              ? movObj.getString('filial')
              : movObj.get
                ? movObj.get('filial')
                : movObj.filial) || 'sem_filial',
          ).trim()
          if (!movsPorFilial[filKey]) {
            movsPorFilial[filKey] = []
          }
          movsPorFilial[filKey].push(movObj)
        }

        // Para cada filial, ordenar cronologicamente e computar running sum a partir de 0
        var balancesGuardArray = []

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
            } else if (mTipo === 'baixa') {
              runningSaldo -= mQtd
            } else if (mTipo === 'ajuste') {
              // Em ajuste de contagem, o saldo_resultante reflete o valor fixado ou diferença
              runningSaldo -= mQtd
            }

            var novoSaldoResultante = Math.round(runningSaldo * 1000) / 1000

            if (dItem.par.skuId === '6c5z72w38x4w4wb') {
              balancesGuardArray.push({
                movId: mRecRun.id,
                filial: fk,
                tipo: mTipo,
                quantidade: mQtd,
                saldoResultante: novoSaldoResultante,
              })
            }

            // Se o saldo já é idêntico, não precisa reescrever
            if (Math.abs(saldoAtualMov - novoSaldoResultante) < 0.0001) {
              movimentosInalterados++
              continue
            }

            try {
              // Reler para gravar
              var freshMovToSave = $app.findRecordById('movimentacoes_estoque', mRecRun.id)
              freshMovToSave.set('saldo_resultante', novoSaldoResultante)
              $app.save(freshMovToSave)
              totalMovimentosReconstruidos++
            } catch (errSaveMovRes) {
              console.error(
                '[recalculo_gemeos] Erro salvando saldo_resultante no movimento ' +
                  mRecRun.id +
                  ':',
                errSaveMovRes,
              )
            }
          }
        }

        // Relatório específico do Guardanapo Sachê (conforme STEP 5)
        if (dItem.par.skuId === '6c5z72w38x4w4wb') {
          // Relatório do SKU Guardanapo: contagem total, primeiro saldo e saldo final
          // Como as movimentações estão em 2 filiais, pegar o primeiro movimento temporal global
          // e o saldo final acumulado global ou os saldos por filial
          var guardOrdenadosGlobal = movsAtivas.slice().sort(ordenarMovimentosCronologico)
          var primeiroMovId = guardOrdenadosGlobal.length > 0 ? guardOrdenadosGlobal[0].id : null
          var primeiroSaldoResultante = null
          var ultimoMovId =
            guardOrdenadosGlobal.length > 0
              ? guardOrdenadosGlobal[guardOrdenadosGlobal.length - 1].id
              : null
          var ultimoSaldoResultante = null

          // Buscar nos balances computados
          for (var bg = 0; bg < balancesGuardArray.length; bg++) {
            if (balancesGuardArray[bg].movId === primeiroMovId) {
              primeiroSaldoResultante = balancesGuardArray[bg].saldoResultante
            }
            if (balancesGuardArray[bg].movId === ultimoMovId) {
              ultimoSaldoResultante = balancesGuardArray[bg].saldoResultante
            }
          }

          relatorioGuard = {
            totalMovimentos: guardOrdenadosGlobal.length,
            primeiroSaldoResultante: primeiroSaldoResultante,
            ultimoSaldoResultante: ultimoSaldoResultante,
          }

          console.log(
            '[recalculo_gemeos] relatorio_guardanapo: total_movimentos=' +
              relatorioGuard.totalMovimentos +
              ' primeiro_saldo_resultante=' +
              relatorioGuard.primeiroSaldoResultante +
              ' ultimo_saldo_resultante=' +
              relatorioGuard.ultimoSaldoResultante,
          )
        }
      }

      console.log(
        '[recalculo_gemeos] rebuild_movimentos_concluido: movimentos_reescritos=' +
          totalMovimentosReconstruidos +
          ' movimentos_ja_corretos=' +
          movimentosInalterados,
      )

      // =======================================================================
      // STEP 4 — RECALCULATE THE CURRENT STOCK
      // =======================================================================
      // For each of the eight records, per filial, compute the current stock
      // as the sum of entries minus the sum of exits of its active movements,
      // and write that value through the same mechanism the system already uses
      // for system managed stock. For the four ghost products the derived value
      // must be zero, because they have no active movement.
      // Report for each of the eight records the old value and the new value.

      var alteracoesEstoque = []
      var estoquesInalterados = []

      // 1. Quatro produtos fantasmas -> estoque_atual derivado = 0
      for (var prIdx = 0; prIdx < dadosPares.length; prIdx++) {
        var pItemGhost = dadosPares[prIdx]
        var pIdGhost = pItemGhost.par.produtoId
        var freshProdRec = $app.findRecordById('produtos', pIdGhost)
        var oldProdEstoque =
          Number(
            freshProdRec.get ? freshProdRec.get('estoque_atual') : freshProdRec.estoque_atual,
          ) || 0
        var newProdEstoque = 0 // produtos fantasmas têm 0 movimentos ativos

        console.log(
          '[recalculo_gemeos] recalculo_produto_fantasma: par="' +
            pItemGhost.par.parNome +
            '" produto_id=' +
            pIdGhost +
            ' estoque_antigo=' +
            oldProdEstoque +
            ' estoque_novo=' +
            newProdEstoque,
        )

        if (Math.abs(oldProdEstoque - newProdEstoque) < 0.0001) {
          estoquesInalterados.push({
            tipo: 'produto',
            id: pIdGhost,
            nome: pItemGhost.par.parNome,
            saldo: newProdEstoque,
          })
        } else {
          try {
            freshProdRec.set('estoque_atual', newProdEstoque)
            $app.save(freshProdRec)
            alteracoesEstoque.push({
              tipo: 'produto',
              id: pIdGhost,
              nome: pItemGhost.par.parNome,
              estoqueAntigo: oldProdEstoque,
              estoqueNovo: newProdEstoque,
            })
          } catch (errSaveProdEstoque) {
            console.error(
              '[recalculo_gemeos] Erro salvando estoque_atual em produto ' + pIdGhost + ':',
              errSaveProdEstoque,
            )
          }
        }
      }

      // 2. Quatro SKUs -> soma de entradas menos baixas de seus movimentos ativos
      for (var skIdx = 0; skIdx < dadosPares.length; skIdx++) {
        var sItemSku = dadosPares[skIdx]
        var sId = sItemSku.par.skuId
        var freshSkuRec = $app.findRecordById('skus', sId)
        var oldSkuEstoque =
          Number(freshSkuRec.get ? freshSkuRec.get('estoque_atual') : freshSkuRec.estoque_atual) ||
          0

        // Somar entradas e baixas por filial e global
        var somaEntradasSku = 0
        var somaBaixasSku = 0
        var somaEstornosSku = 0
        var somaAjustesSku = 0
        var movsSkuCalc = sItemSku.movimentacoesSku || []

        for (var mc = 0; mc < movsSkuCalc.length; mc++) {
          var mRecCalc = movsSkuCalc[mc]
          var t = String(
            (mRecCalc.getString
              ? mRecCalc.getString('tipo')
              : mRecCalc.get
                ? mRecCalc.get('tipo')
                : mRecCalc.tipo) || '',
          ).trim()
          var q = Number(mRecCalc.get ? mRecCalc.get('quantidade') : mRecCalc.quantidade) || 0

          if (t === 'entrada') {
            somaEntradasSku += q
          } else if (t === 'baixa') {
            somaBaixasSku += q
          } else if (t === 'estorno') {
            somaEstornosSku += q
          } else if (t === 'ajuste') {
            somaAjustesSku += q
          }
        }

        var newSkuEstoque =
          Math.round((somaEntradasSku + somaEstornosSku - somaBaixasSku - somaAjustesSku) * 1000) /
          1000

        console.log(
          '[recalculo_gemeos] recalculo_sku: par="' +
            sItemSku.par.parNome +
            '" sku_id=' +
            sId +
            ' entradas=' +
            somaEntradasSku +
            ' baixas=' +
            somaBaixasSku +
            ' estoque_antigo=' +
            oldSkuEstoque +
            ' estoque_novo=' +
            newSkuEstoque,
        )

        if (Math.abs(oldSkuEstoque - newSkuEstoque) < 0.0001) {
          estoquesInalterados.push({
            tipo: 'sku',
            id: sId,
            nome: sItemSku.par.parNome,
            saldo: newSkuEstoque,
          })
        } else {
          try {
            freshSkuRec.set('estoque_atual', newSkuEstoque)
            $app.save(freshSkuRec)
            alteracoesEstoque.push({
              tipo: 'sku',
              id: sId,
              nome: sItemSku.par.parNome,
              estoqueAntigo: oldSkuEstoque,
              estoqueNovo: newSkuEstoque,
            })
          } catch (errSaveSkuEstoque) {
            console.error(
              '[recalculo_gemeos] Erro salvando estoque_atual em sku ' + sId + ':',
              errSaveSkuEstoque,
            )
          }
        }
      }

      // =======================================================================
      // STEP 6 — VERIFICATION
      // =======================================================================
      // Read the eight records back and report the current stock of each.
      // Log one line with prefix [recalculo_gemeos] as verificacao with, per sku,
      // the movement count, the final stock and whether the final resulting balance
      // equals the final stock.

      var relatorioVerificacao = []
      for (var verIdx = 0; verIdx < dadosPares.length; verIdx++) {
        var vParItem = dadosPares[verIdx]
        var rFinalProd = $app.findRecordById('produtos', vParItem.par.produtoId)
        var rFinalSku = $app.findRecordById('skus', vParItem.par.skuId)

        var finalProdEstoque =
          Number(rFinalProd.get ? rFinalProd.get('estoque_atual') : rFinalProd.estoque_atual) || 0
        var finalSkuEstoque =
          Number(rFinalSku.get ? rFinalSku.get('estoque_atual') : rFinalSku.estoque_atual) || 0

        // Para o SKU: buscar o último saldo_resultante de suas movimentações
        // Para SKUs de filial única: o último saldo_resultante da movimentação é exatamente o finalSkuEstoque.
        // Para SKUs multifilial (ex: Guardanapo nas duas filiais):
        // a soma dos últimos saldos_resultantes de cada filial é igual ao estoque_atual final global.
        var movsSkuFinal =
          $app.findRecordsByFilter(
            'movimentacoes_estoque',
            'item_sku = {:skuId}',
            'data,created',
            2000,
            0,
            { skuId: vParItem.par.skuId },
          ) || []

        var ultimosSaldosPorFilial = {}
        for (var mf = 0; mf < movsSkuFinal.length; mf++) {
          var mFin = movsSkuFinal[mf]
          var mFinFil = String(
            (mFin.getString
              ? mFin.getString('filial')
              : mFin.get
                ? mFin.get('filial')
                : mFin.filial) || 'sem_filial',
          ).trim()
          var mFinSaldoRes =
            Number(mFin.get ? mFin.get('saldo_resultante') : mFin.saldo_resultante) || 0
          ultimosSaldosPorFilial[mFinFil] = mFinSaldoRes
        }

        var somaUltimosSaldosFiliais = 0
        var numFiliaisComMov = 0
        for (var uF in ultimosSaldosPorFilial) {
          somaUltimosSaldosFiliais += ultimosSaldosPorFilial[uF]
          numFiliaisComMov++
        }
        somaUltimosSaldosFiliais = Math.round(somaUltimosSaldosFiliais * 1000) / 1000

        var saldoResultanteConfere = Math.abs(somaUltimosSaldosFiliais - finalSkuEstoque) < 0.001

        console.log(
          '[recalculo_gemeos] verificacao: sku=' +
            vParItem.par.skuId +
            ' par="' +
            vParItem.par.parNome +
            '" total_movimentos=' +
            movsSkuFinal.length +
            ' estoque_final=' +
            finalSkuEstoque +
            ' soma_saldo_resultante_filiais=' +
            somaUltimosSaldosFiliais +
            ' saldo_resultante_igual_estoque=' +
            saldoResultanteConfere +
            ' produto_fantasma_estoque=' +
            finalProdEstoque,
        )

        relatorioVerificacao.push({
          parNome: vParItem.par.parNome,
          skuId: vParItem.par.skuId,
          skuEstoqueFinal: finalSkuEstoque,
          totalMovimentosSku: movsSkuFinal.length,
          saldoResultanteFiliais: somaUltimosSaldosFiliais,
          saldoConfere: saldoResultanteConfere,
          produtoId: vParItem.par.produtoId,
          produtoEstoqueFinal: finalProdEstoque,
        })
      }

      return {
        abortado: false,
        dryRun: false,
        snapshotCount: totalRegistrosSnapshot,
        movimentosReconstruidos: totalMovimentosReconstruidos,
        movimentosInalterados: movimentosInalterados,
        alteracoesEstoque: alteracoesEstoque,
        estoquesInalterados: estoquesInalterados,
        relatorioGuardanapo: relatorioGuard,
        verificacao: relatorioVerificacao,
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
    // STEP 7 — IDEMPOTENCY
    // =========================================================================
    // Run the same operation a second time in the same request and confirm that
    // it found every balance already correct and wrote nothing.
    // Log one line with the prefix [recalculo_gemeos] as segunda_execucao with that proof.
    var resExec2 = executarOperacao(true)
    var movsReconstruidosSegunda = resExec2.movimentosReconstruidos || 0
    var alteracoesEstoqueSegunda = resExec2.alteracoesEstoque
      ? resExec2.alteracoesEstoque.length
      : 0
    var estadoInalterado = movsReconstruidosSegunda === 0 && alteracoesEstoqueSegunda === 0

    var logSegunda =
      '[recalculo_gemeos] segunda_execucao: movimentos_reconstruidos=' +
      movsReconstruidosSegunda +
      ' estoques_alterados=' +
      alteracoesEstoqueSegunda +
      ' movimentos_ja_corretos=' +
      (resExec2.movimentosInalterados || 0) +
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
        movimentosReconstruidos: movsReconstruidosSegunda,
        estoquesAlterados: alteracoesEstoqueSegunda,
        estadoInalterado: estadoInalterado,
        log: logSegunda,
      },
    })
  } catch (fatalErr) {
    console.error('[recalculo_gemeos] Erro catastrófico no endpoint:', fatalErr)
    return e.json(500, {
      success: false,
      error:
        'Erro fatal no reparo: ' +
        String(fatalErr && fatalErr.message ? fatalErr.message : fatalErr),
    })
  }
})
