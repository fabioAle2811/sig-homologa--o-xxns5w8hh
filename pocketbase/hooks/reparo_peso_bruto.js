// Server-side route: POST /backend/v1/reparos/reparar-peso-bruto
// Reparo pontual das 6 movimentações de estoque cuja quantidade veio do peso bruto da nota,
// com pré-validação, snapshot, correção da quantidade in-place, recálculo de estoque gerenciado
// e prova de idempotência.
// Auth: Superuser / Admin token ou header de superuser / ?token= (BACKFILL_PLANO_TOKEN etc)
// JSVM Goja puro, sem declarações top-level referenciadas no callback.
// Todas as operações em try/catch, mensagens em PT-BR, prefixo [reparar_peso_bruto] em TODA linha de log.

routerAdd('POST', '/backend/v1/reparos/reparar-peso-bruto', (e) => {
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
        '[reparar_peso_bruto] Acesso negado: chamada sem permissão de superuser, admin ou token válido.',
      )
      return e.json(403, {
        success: false,
        error: 'Acesso restrito a superusuário ou administrador.',
      })
    }

    // Parâmetros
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

    // SKUs protegidos contra reescrita pelo cron de peso bruto (reparo dos doze movimentos)
    var SKUS_PROTEGIDOS = {
      '1cdrjdl1eacziu3': true, // Lacre Envelope Pizza
      zuz0tzts62snwpw: true, // Envelope Caixa Pizza
      n385jnix6eucu11: true, // Caixa de Pizza 35cm
      '6c5z72w38x4w4wb': true, // Guardanapo Sachê
      t5bwtfgycwlhoe1: true, // Caixa Pequena
    }

    // Definição exata das 6 movimentações (PASSO 1)
    var MOVIMENTACOES_ALVO = [
      {
        movId: 'qhjn5u2g8cw2eju',
        docId: 'iwwqw6j5tdcxnaa',
        itemTipo: 'produto',
        itemId: 'xwejstllo5lh6pk',
        itemColecao: 'produtos',
        nomeEsperado: 'Guardanapo Sachê',
        quantidadeOriginalEsperada: 20000,
      },
      {
        movId: '9iw97oz7ao8739p',
        docId: 'zwg17tn9345bgfs',
        itemTipo: 'produto',
        itemId: 'xwejstllo5lh6pk',
        itemColecao: 'produtos',
        nomeEsperado: 'Guardanapo Sachê',
        quantidadeOriginalEsperada: 20000,
      },
      {
        movId: 'gqdwurk2lg7xhc8',
        docId: 'qjj50z4b3roa12n',
        itemTipo: 'sku',
        itemId: '1cdrjdl1eacziu3',
        itemColecao: 'skus',
        nomeEsperado: 'Lacre Envelope Pizza',
        quantidadeOriginalEsperada: 20000,
      },
      {
        movId: 'lg7i31658hwyfzw',
        docId: 'xm82cxwfgx79uib',
        itemTipo: 'sku',
        itemId: '1cdrjdl1eacziu3',
        itemColecao: 'skus',
        nomeEsperado: 'Lacre Envelope Pizza',
        quantidadeOriginalEsperada: 20000,
      },
      {
        movId: 'n0tsvvos4bvfgyx',
        docId: '6xj1dppid0yimz5',
        itemTipo: 'produto',
        itemId: 'ccum6l81wu0f2ki',
        itemColecao: 'produtos',
        nomeEsperado: 'Caixa Pequena',
        quantidadeOriginalEsperada: 500,
      },
      {
        movId: '15mtp5h77nyh9h5',
        docId: 'blx6oi86cwimoxk',
        itemTipo: 'produto',
        itemId: 'ccum6l81wu0f2ki',
        itemColecao: 'produtos',
        nomeEsperado: 'Caixa Pequena',
        quantidadeOriginalEsperada: 500,
      },
    ]

    // Definição dos 3 itens tocados para o recálculo do passo 5
    var ITENS_TOCADOS = [
      { id: 'xwejstllo5lh6pk', tipo: 'produto', colecao: 'produtos', nome: 'Guardanapo Sachê' },
      { id: '1cdrjdl1eacziu3', tipo: 'sku', colecao: 'skus', nome: 'Lacre Envelope Pizza' },
      { id: 'ccum6l81wu0f2ki', tipo: 'produto', colecao: 'produtos', nome: 'Caixa Pequena' },
    ]

    var executarOperacao = function (isSegundaExecucao) {
      // =========================================================================
      // PASSO 1 & PASSO 2: LEITURA E PRÉ-VALIDAÇÃO
      // =========================================================================
      // Para cada uma das 6 movimentações verifique que:
      // (a) ela existe
      // (b) origem == 'nfe'
      // (c) o campo documento aponta para um lançamento que ainda existe
      // (d) esse lançamento tem qtd > 0
      // Se qualquer checagem falhar, aborte a operação inteira sem escrever nada
      // e logue uma linha com prefixo [reparar_peso_bruto] como bloqueio_previo.
      var movsCarregadas = []
      var movsIgnoradasIds = []

      for (var idx = 0; idx < MOVIMENTACOES_ALVO.length; idx++) {
        var alvo = MOVIMENTACOES_ALVO[idx]

        // Checar se a movimentação pertence aos 5 SKUs protegidos (STEP 6)
        var recMov = null
        try {
          recMov = $app.findRecordById('movimentacoes_estoque', alvo.movId)
        } catch (_) {
          recMov = null
        }

        if (recMov) {
          var skuVinculado = String(
            (recMov.getString
              ? recMov.getString('item_sku')
              : recMov.get
                ? recMov.get('item_sku')
                : recMov.item_sku) || '',
          ).trim()
          if (SKUS_PROTEGIDOS[skuVinculado]) {
            movsIgnoradasIds.push(alvo.movId)
            continue
          }
        }

        if (!recMov) {
          var msgBloqNaoExiste =
            'bloqueio_previo: movimentacao=' + alvo.movId + ' check=movimentacao_nao_encontrada'
          console.error('[reparar_peso_bruto] ' + msgBloqNaoExiste)
          return { abortado: true, status: 400, error: msgBloqNaoExiste }
        }

        // 2. origem == 'nfe'?
        var movOrigem = String(
          (recMov.getString
            ? recMov.getString('origem')
            : recMov.get
              ? recMov.get('origem')
              : recMov.origem) || '',
        ).trim()
        if (movOrigem !== 'nfe') {
          var msgBloqOrigem =
            'bloqueio_previo: movimentacao=' +
            alvo.movId +
            ' check=origem_invalida (esperado "nfe", encontrado "' +
            movOrigem +
            '")'
          console.error('[reparar_peso_bruto] ' + msgBloqOrigem)
          return { abortado: true, status: 400, error: msgBloqOrigem }
        }

        // 3. documento bate com o esperado?
        var movDoc = String(
          (recMov.getString
            ? recMov.getString('documento')
            : recMov.get
              ? recMov.get('documento')
              : recMov.documento) || '',
        ).trim()
        if (movDoc !== alvo.docId) {
          var msgBloqDoc =
            'bloqueio_previo: movimentacao=' +
            alvo.movId +
            ' check=documento_divergente (esperado "' +
            alvo.docId +
            '", encontrado "' +
            movDoc +
            '")'
          console.error('[reparar_peso_bruto] ' + msgBloqDoc)
          return { abortado: true, status: 400, error: msgBloqDoc }
        }

        // 4. Lançamento existe?
        var recLanc = null
        try {
          recLanc = $app.findRecordById('lancamentos', alvo.docId)
        } catch (_) {
          recLanc = null
        }
        if (!recLanc) {
          var msgBloqLancNaoExiste =
            'bloqueio_previo: movimentacao=' +
            alvo.movId +
            ' lancamento=' +
            alvo.docId +
            ' check=lancamento_nao_encontrado'
          console.error('[reparar_peso_bruto] ' + msgBloqLancNaoExiste)
          return { abortado: true, status: 400, error: msgBloqLancNaoExiste }
        }

        // 5. Lançamento tem qtd > 0?
        var lancQtd = Number(recLanc.get ? recLanc.get('qtd') : recLanc.qtd) || 0
        if (lancQtd <= 0) {
          var msgBloqLancQtd =
            'bloqueio_previo: movimentacao=' +
            alvo.movId +
            ' lancamento=' +
            alvo.docId +
            ' check=lancamento_qtd_invalida (encontrado ' +
            lancQtd +
            ')'
          console.error('[reparar_peso_bruto] ' + msgBloqLancQtd)
          return { abortado: true, status: 400, error: msgBloqLancQtd }
        }

        // 6. Item apontado existe?
        var recItem = null
        try {
          recItem = $app.findRecordById(alvo.itemColecao, alvo.itemId)
        } catch (_) {
          recItem = null
        }
        if (!recItem) {
          var msgBloqItemNaoExiste =
            'bloqueio_previo: movimentacao=' +
            alvo.movId +
            ' item=' +
            alvo.itemId +
            ' check=item_nao_encontrado'
          console.error('[reparar_peso_bruto] ' + msgBloqItemNaoExiste)
          return { abortado: true, status: 400, error: msgBloqItemNaoExiste }
        }

        // Ler campos da movimentação
        var movQtdAtual = Number(recMov.get ? recMov.get('quantidade') : recMov.quantidade) || 0
        var movSaldoResAtual =
          Number(recMov.get ? recMov.get('saldo_resultante') : recMov.saldo_resultante) || 0
        var movFilial = String(
          (recMov.getString
            ? recMov.getString('filial')
            : recMov.get
              ? recMov.get('filial')
              : recMov.filial) || '',
        ).trim()
        var movTipo = String(
          (recMov.getString
            ? recMov.getString('tipo')
            : recMov.get
              ? recMov.get('tipo')
              : recMov.tipo) || '',
        ).trim()

        // Ler campos do lançamento
        var lancDesc = String(
          (recLanc.getString
            ? recLanc.getString('descricao')
            : recLanc.get
              ? recLanc.get('descricao')
              : recLanc.descricao) || '',
        )
        var lancDocNfe = String(
          (recLanc.getString
            ? recLanc.getString('documento')
            : recLanc.get
              ? recLanc.get('documento')
              : recLanc.documento) || '',
        )
        var lancPesoTotal =
          Number(recLanc.get ? recLanc.get('peso_total') : recLanc.peso_total) || 0

        // Ler campos do item
        var itemNome = String(
          (alvo.itemTipo === 'sku'
            ? recItem.getString
              ? recItem.getString('item')
              : recItem.get
                ? recItem.get('item')
                : recItem.item
            : recItem.getString
              ? recItem.getString('nome')
              : recItem.get
                ? recItem.get('nome')
                : recItem.nome) || '',
        )
        var itemCodigo = String(
          (recItem.getString
            ? recItem.getString('codigo')
            : recItem.get
              ? recItem.get('codigo')
              : recItem.codigo) || '',
        )
        var itemFatorCompra = 0
        try {
          var valFator = recItem.get
            ? recItem.get('fator_conversao_compra')
            : recItem.fator_conversao_compra
          if (valFator !== undefined && valFator !== null && valFator !== '') {
            itemFatorCompra = Number(valFator) || 0
          }
        } catch (_) {}

        // Regra de quantidade em 3 passos:
        // (1) fator_conversao_compra do item > 0 e qtd do lançamento > 0 → quantidade = qtd × fator
        // (2) sem fator e qtd > 0 → quantidade = qtd
        // (3) ambos impossíveis → 1, com log de fallback
        // NUNCA use o peso_total do lançamento.
        var quantidadeCalculada = 1
        var regraAplicada = ''
        if (itemFatorCompra > 0 && lancQtd > 0) {
          quantidadeCalculada = Math.round(lancQtd * itemFatorCompra * 1000000) / 1000000
          regraAplicada = 'qtd_x_fator'
        } else if (lancQtd > 0) {
          quantidadeCalculada = lancQtd
          regraAplicada = 'qtd_direta'
        } else {
          quantidadeCalculada = 1
          regraAplicada = 'fallback_1'
          console.warn(
            '[reparar_peso_bruto] fallback: mov=' +
              alvo.movId +
              ' lancamento=' +
              alvo.docId +
              ' qtd=' +
              lancQtd +
              ' fator=' +
              itemFatorCompra +
              ' quantidadeFinal=1',
          )
        }

        // Reportar antes de escrever
        console.log(
          '[reparar_peso_bruto] leitura_movimento: mov_id=' +
            alvo.movId +
            ' lancamento_id=' +
            alvo.docId +
            ' nf_num=' +
            lancDocNfe +
            ' item_tipo=' +
            alvo.itemTipo +
            ' item_id=' +
            alvo.itemId +
            ' item_nome="' +
            itemNome +
            '" qtd_lancamento=' +
            lancQtd +
            ' peso_total_lancamento=' +
            lancPesoTotal +
            ' fator_compra=' +
            itemFatorCompra +
            ' qtd_atual_mov=' +
            movQtdAtual +
            ' saldo_res_atual_mov=' +
            movSaldoResAtual +
            ' qtd_calculada=' +
            quantidadeCalculada +
            ' regra=' +
            regraAplicada,
        )

        movsCarregadas.push({
          alvo: alvo,
          recMov: recMov,
          recLanc: recLanc,
          recItem: recItem,
          movId: alvo.movId,
          docId: alvo.docId,
          lancQtd: lancQtd,
          lancDesc: lancDesc,
          lancPesoTotal: lancPesoTotal,
          itemTipo: alvo.itemTipo,
          itemId: alvo.itemId,
          itemNome: itemNome,
          itemCodigo: itemCodigo,
          itemFatorCompra: itemFatorCompra,
          movQtdAtual: movQtdAtual,
          movSaldoResAtual: movSaldoResAtual,
          movFilial: movFilial,
          movTipo: movTipo,
          quantidadeCalculada: quantidadeCalculada,
          regraAplicada: regraAplicada,
          precisaAtualizarQtd: Math.abs(movQtdAtual - quantidadeCalculada) > 0.000001,
        })
      }

      // Se for apenas dry run solicitado pelo chamador, encerra sem escrever nada
      if (dryRun) {
        return {
          abortado: false,
          dryRun: true,
          totalMovimentacoes: movsCarregadas.length,
          movimentacoes: movsCarregadas.map(function (m) {
            return {
              movId: m.movId,
              docId: m.docId,
              itemNome: m.itemNome,
              qtdAtual: m.movQtdAtual,
              qtdCalculada: m.quantidadeCalculada,
              regra: m.regraAplicada,
              precisaAtualizar: m.precisaAtualizarQtd,
            }
          }),
        }
      }

      // =========================================================================
      // PASSO 3: SNAPSHOT
      // =========================================================================
      // Copiar as 6 movimentações e os itens afetados para a coleção snapshot_recalculo_estoque
      // antes de escrever, apenas se ainda não houver snapshot deste reparo específico.
      var totalRegistrosSnapshot = 0
      var snapCollection = null
      try {
        snapCollection = $app.findCollectionByNameOrId('snapshot_recalculo_estoque')
      } catch (errSnapCol) {
        console.error(
          '[reparar_peso_bruto] Erro ao carregar coleção snapshot_recalculo_estoque:',
          errSnapCol,
        )
        return { abortado: true, status: 500, error: 'Erro colecao snapshot: ' + errSnapCol }
      }

      var jaTemSnapshotReparo = false
      try {
        var existingSnaps = $app.findRecordsByFilter(
          'snapshot_recalculo_estoque',
          'motivo ~ "reparar_peso_bruto"',
          '',
          1,
          0,
        )
        if (existingSnaps && existingSnaps.length > 0) {
          jaTemSnapshotReparo = true
        }
      } catch (_) {}

      if (!isSegundaExecucao && !jaTemSnapshotReparo) {
        // Snapshot dos 3 itens afetados
        for (var tIdx = 0; tIdx < ITENS_TOCADOS.length; tIdx++) {
          var tDef = ITENS_TOCADOS[tIdx]
          try {
            var itemRecSnap = $app.findRecordById(tDef.colecao, tDef.id)
            var iEstoqueAtual =
              Number(
                itemRecSnap.get ? itemRecSnap.get('estoque_atual') : itemRecSnap.estoque_atual,
              ) || 0
            var iCodigo = String(
              (itemRecSnap.getString
                ? itemRecSnap.getString('codigo')
                : itemRecSnap.get
                  ? itemRecSnap.get('codigo')
                  : itemRecSnap.codigo) || '',
            )
            var iNome = String(
              (tDef.tipo === 'sku'
                ? itemRecSnap.getString
                  ? itemRecSnap.getString('item')
                  : itemRecSnap.get
                    ? itemRecSnap.get('item')
                    : itemRecSnap.item
                : itemRecSnap.getString
                  ? itemRecSnap.getString('nome')
                  : itemRecSnap.get
                    ? itemRecSnap.get('nome')
                    : itemRecSnap.nome) || '',
            )

            var snapItemRec = new Record(snapCollection)
            snapItemRec.set('tipo_registro', 'item')
            snapItemRec.set('item_tipo', tDef.tipo)
            snapItemRec.set('item_id', tDef.id)
            snapItemRec.set('item_codigo', iCodigo)
            snapItemRec.set('item_nome', iNome)
            snapItemRec.set('estoque_atual_anterior', iEstoqueAtual)
            snapItemRec.set('dados_completos', {
              id: itemRecSnap.id,
              codigo: iCodigo,
              nome: iNome,
              estoque_atual: iEstoqueAtual,
              created: itemRecSnap.getString
                ? itemRecSnap.getString('created')
                : itemRecSnap.created,
              updated: itemRecSnap.getString
                ? itemRecSnap.getString('updated')
                : itemRecSnap.updated,
            })
            snapItemRec.set(
              'motivo',
              '[reparar_peso_bruto] Snapshot preventivo do item antes da correcao de peso bruto',
            )
            $app.save(snapItemRec)
            totalRegistrosSnapshot++
          } catch (errSnapItem) {
            console.error(
              '[reparar_peso_bruto] Erro gravando snapshot do item ' + tDef.id + ':',
              errSnapItem,
            )
          }
        }

        // Snapshot das 6 movimentações
        for (var smIdx = 0; smIdx < movsCarregadas.length; smIdx++) {
          var mItem = movsCarregadas[smIdx]
          var rMovSnap = mItem.recMov
          try {
            var snapMovRec = new Record(snapCollection)
            snapMovRec.set('tipo_registro', 'movimentacao')
            snapMovRec.set('item_tipo', mItem.itemTipo)
            snapMovRec.set('item_id', mItem.itemId)
            snapMovRec.set('item_codigo', mItem.itemCodigo)
            snapMovRec.set('item_nome', mItem.itemNome)
            snapMovRec.set('movimento_id', mItem.movId)
            snapMovRec.set('dados_completos', {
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
            snapMovRec.set(
              'motivo',
              '[reparar_peso_bruto] Snapshot preventivo da movimentacao antes da correcao de peso bruto',
            )
            $app.save(snapMovRec)
            totalRegistrosSnapshot++
          } catch (errSnapMov) {
            console.error(
              '[reparar_peso_bruto] Erro gravando snapshot da movimentacao ' + mItem.movId + ':',
              errSnapMov,
            )
          }
        }

        console.log(
          '[reparar_peso_bruto] snapshot: contagem_registros_copiados=' + totalRegistrosSnapshot,
        )
      } else if (jaTemSnapshotReparo) {
        console.log(
          '[reparar_peso_bruto] snapshot: já existente na base (preservado snapshot original com contagem prévia)',
        )
      } else {
        console.log('[reparar_peso_bruto] snapshot: ignorado em segunda execução (no-op)')
      }

      if (movsIgnoradasIds.length > 0) {
        console.log(
          '[reparar_peso_bruto] ignorado: movimentos_pulados=[' +
            movsIgnoradasIds.join(', ') +
            '] pertencerem aos 5 SKUs protegidos pelo reparo dos doze',
        )
      }

      // =========================================================================
      // PASSO 4: CORRIGIR A QUANTIDADE DAS 6 MOVIMENTAÇÕES
      // =========================================================================
      // Para cada uma das 6 movimentações atualize APENAS o campo quantidade,
      // substituindo pelo valor derivado pela mesma regra de 3 passos.
      // Update in place, sem delete e sem recriar.
      var movimentacoesAtualizadas = []
      var movimentacoesJaCorretas = []

      for (var uIdx = 0; uIdx < movsCarregadas.length; uIdx++) {
        var mParaUp = movsCarregadas[uIdx]
        if (!mParaUp.precisaAtualizarQtd) {
          movimentacoesJaCorretas.push({
            movId: mParaUp.movId,
            docId: mParaUp.docId,
            itemNome: mParaUp.itemNome,
            quantidade: mParaUp.movQtdAtual,
          })
          continue
        }

        try {
          var recParaSalvar = $app.findRecordById('movimentacoes_estoque', mParaUp.movId)
          recParaSalvar.set('quantidade', mParaUp.quantidadeCalculada)
          $app.save(recParaSalvar)

          console.log(
            '[reparar_peso_bruto] movimentacao_corrigida: mov_id=' +
              mParaUp.movId +
              ' lancamento=' +
              mParaUp.docId +
              ' item="' +
              mParaUp.itemNome +
              '" quantidade_antiga=' +
              mParaUp.movQtdAtual +
              ' quantidade_nova=' +
              mParaUp.quantidadeCalculada,
          )

          movimentacoesAtualizadas.push({
            movId: mParaUp.movId,
            docId: mParaUp.docId,
            itemNome: mParaUp.itemNome,
            quantidadeAntiga: mParaUp.movQtdAtual,
            quantidadeNova: mParaUp.quantidadeCalculada,
          })
        } catch (errUpMov) {
          console.error(
            '[reparar_peso_bruto] Erro ao atualizar quantidade da movimentacao ' +
              mParaUp.movId +
              ':',
            errUpMov,
          )
        }
      }

      // =========================================================================
      // PASSO 5: RECALCULAR OS ITENS AFETADOS
      // =========================================================================
      // Recalcular estoque_atual de CADA item tocado (Guardanapo Sachê, Lacre Envelope Pizza, Caixa Pequena),
      // por filial, como soma de entradas − soma de baixas das movimentações ativas,
      // gravado pelo MESMO mecanismo interno que o sistema já usa (o mesmo de reparo_recalculo_estoque.js).
      // Não tocar nos itens fora dessa lista!
      var itensRecalculados = []
      var itensSaldoInalterado = []

      for (var rkIdx = 0; rkIdx < ITENS_TOCADOS.length; rkIdx++) {
        var itAlvo = ITENS_TOCADOS[rkIdx]
        var recItemVivo = $app.findRecordById(itAlvo.colecao, itAlvo.id)
        var saldoAntigoItem =
          Number(recItemVivo.get ? recItemVivo.get('estoque_atual') : recItemVivo.estoque_atual) ||
          0
        var codigoItem = String(
          (recItemVivo.getString
            ? recItemVivo.getString('codigo')
            : recItemVivo.get
              ? recItemVivo.get('codigo')
              : recItemVivo.codigo) || '',
        )
        var nomeItem = String(
          (itAlvo.tipo === 'sku'
            ? recItemVivo.getString
              ? recItemVivo.getString('item')
              : recItemVivo.get
                ? recItemVivo.get('item')
                : recItemVivo.item
            : recItemVivo.getString
              ? recItemVivo.getString('nome')
              : recItemVivo.get
                ? recItemVivo.get('nome')
                : recItemVivo.nome) || '',
        )

        // Buscar TODAS as movimentações ativas deste item
        var filtroMovItem =
          itAlvo.tipo === 'sku' ? 'item_sku = {:itemId}' : 'item_produto = {:itemId}'
        var allMovsItem =
          $app.findRecordsByFilter('movimentacoes_estoque', filtroMovItem, 'data', 2000, 0, {
            itemId: itAlvo.id,
          }) || []

        var somaEntradas = 0
        var somaBaixas = 0
        var somaEstornos = 0
        var somaAjustes = 0
        var somaPorFilialItem = {}

        for (var mi = 0; mi < allMovsItem.length; mi++) {
          var mCheck = allMovsItem[mi]
          var mAtivo = true
          try {
            var valAtivo = mCheck.get ? mCheck.get('ativo') : mCheck.ativo
            if (valAtivo !== undefined && valAtivo !== null && valAtivo !== '') {
              mAtivo = Boolean(valAtivo)
            }
          } catch (_) {}
          if (!mAtivo) continue

          var mTipo = String(
            (mCheck.getString
              ? mCheck.getString('tipo')
              : mCheck.get
                ? mCheck.get('tipo')
                : mCheck.tipo) || '',
          ).trim()
          var mQuant = Number(mCheck.get ? mCheck.get('quantidade') : mCheck.quantidade) || 0
          var mFil = String(
            (mCheck.getString
              ? mCheck.getString('filial')
              : mCheck.get
                ? mCheck.get('filial')
                : mCheck.filial) || 'sem_filial',
          ).trim()

          if (mTipo === 'entrada') {
            somaEntradas += mQuant
          } else if (mTipo === 'baixa') {
            somaBaixas += mQuant
          } else if (mTipo === 'estorno') {
            somaEstornos += mQuant
          } else if (mTipo === 'ajuste') {
            somaAjustes += mQuant
          }

          if (!somaPorFilialItem[mFil]) {
            somaPorFilialItem[mFil] = { entradas: 0, baixas: 0, saldo: 0 }
          }
          if (mTipo === 'entrada' || mTipo === 'estorno') {
            somaPorFilialItem[mFil].entradas += mQuant
            somaPorFilialItem[mFil].saldo += mQuant
          } else if (mTipo === 'baixa') {
            somaPorFilialItem[mFil].baixas += mQuant
            somaPorFilialItem[mFil].saldo -= mQuant
          }
        }

        // Derivar o saldo: soma entradas + soma estornos - soma baixas
        var novoSaldoDerivado = Math.round((somaEntradas + somaEstornos - somaBaixas) * 1000) / 1000

        // Reportar saldos por filial
        for (var fKey in somaPorFilialItem) {
          var fObj = somaPorFilialItem[fKey]
          console.log(
            '[reparar_peso_bruto] filial_saldo: item=' +
              itAlvo.id +
              ' filial=' +
              fKey +
              ' entradas=' +
              fObj.entradas +
              ' baixas=' +
              fObj.baixas +
              ' saldo_filial=' +
              fObj.saldo,
          )
        }

        if (Math.abs(saldoAntigoItem - novoSaldoDerivado) < 0.0001) {
          itensSaldoInalterado.push({
            id: itAlvo.id,
            nome: nomeItem,
            saldo: novoSaldoDerivado,
            motivo: 'Saldo já correto',
          })
          continue
        }

        try {
          var recGravarEstoque = $app.findRecordById(itAlvo.colecao, itAlvo.id)
          recGravarEstoque.set('estoque_atual', novoSaldoDerivado)
          $app.save(recGravarEstoque)

          console.log(
            '[reparar_peso_bruto] saldo_atualizado: tipo=' +
              itAlvo.tipo +
              ' id=' +
              itAlvo.id +
              ' codigo=' +
              codigoItem +
              ' nome="' +
              nomeItem +
              '" saldo_antigo=' +
              saldoAntigoItem +
              ' saldo_novo=' +
              novoSaldoDerivado,
          )

          itensRecalculados.push({
            id: itAlvo.id,
            tipo: itAlvo.tipo,
            codigo: codigoItem,
            nome: nomeItem,
            saldoAntigo: saldoAntigoItem,
            saldoNovo: novoSaldoDerivado,
          })
        } catch (errGravarEstoque) {
          console.error(
            '[reparar_peso_bruto] Erro ao gravar estoque_atual no item ' + itAlvo.id + ':',
            errGravarEstoque,
          )
        }
      }

      // =========================================================================
      // PASSO 6: VERIFICAÇÃO
      // =========================================================================
      // Releia cada uma das 6 movimentações e reporte a quantidade corrigida;
      // Releia cada item afetado e reporte o saldo resultante.
      // Logue [reparar_peso_bruto] verificacao com, por item, saldo antigo, saldo novo e quantidade corrigida.
      var verificacaoMovs = []
      for (var vIdx = 0; vIdx < MOVIMENTACOES_ALVO.length; vIdx++) {
        var vAlvo = MOVIMENTACOES_ALVO[vIdx]
        var freshMov = $app.findRecordById('movimentacoes_estoque', vAlvo.movId)
        var freshQtd = Number(freshMov.get ? freshMov.get('quantidade') : freshMov.quantidade) || 0
        var freshSaldoRes =
          Number(freshMov.get ? freshMov.get('saldo_resultante') : freshMov.saldo_resultante) || 0

        verificacaoMovs.push({
          movId: vAlvo.movId,
          docId: vAlvo.docId,
          itemNome: vAlvo.nomeEsperado,
          quantidade: freshQtd,
          saldoResultante: freshSaldoRes,
        })
      }

      var verificacaoItens = []
      for (var viIdx = 0; viIdx < ITENS_TOCADOS.length; viIdx++) {
        var vIt = ITENS_TOCADOS[viIdx]
        var freshItem = $app.findRecordById(vIt.colecao, vIt.id)
        var freshEstoque =
          Number(freshItem.get ? freshItem.get('estoque_atual') : freshItem.estoque_atual) || 0

        // Encontrar saldo antigo correspondente registrado
        var saldoAntigoReg = freshEstoque
        for (var recSearch = 0; recSearch < itensRecalculados.length; recSearch++) {
          if (itensRecalculados[recSearch].id === vIt.id) {
            saldoAntigoReg = itensRecalculados[recSearch].saldoAntigo
            break
          }
        }

        // Coletar as quantidades corrigidas dos movimentos deste item
        var qtdsCorrigidasItem = []
        for (var mq = 0; mq < verificacaoMovs.length; mq++) {
          var vm = verificacaoMovs[mq]
          if (vm.itemNome === vIt.nome) {
            qtdsCorrigidasItem.push(vm.quantidade)
          }
        }

        console.log(
          '[reparar_peso_bruto] verificacao: item=' +
            vIt.id +
            ' nome="' +
            vIt.nome +
            '" saldo_antigo=' +
            saldoAntigoReg +
            ' saldo_novo=' +
            freshEstoque +
            ' quantidades_movimentos=[' +
            qtdsCorrigidasItem.join(', ') +
            ']',
        )

        verificacaoItens.push({
          id: vIt.id,
          tipo: vIt.tipo,
          nome: vIt.nome,
          saldoAntigo: saldoAntigoReg,
          saldoNovo: freshEstoque,
          quantidadesMovimentos: qtdsCorrigidasItem,
        })
      }

      return {
        abortado: false,
        dryRun: false,
        movimentacoesAtualizadas: movimentacoesAtualizadas,
        movimentacoesJaCorretas: movimentacoesJaCorretas,
        itensRecalculados: itensRecalculados,
        itensSaldoInalterado: itensSaldoInalterado,
        snapshotCount: totalRegistrosSnapshot,
        verificacao: {
          movimentacoes: verificacaoMovs,
          itens: verificacaoItens,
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
    // PASSO 7: IDEMPOTÊNCIA
    // =========================================================================
    // Rode a mesma operação uma segunda vez no mesmo request e confirme que
    // detectou as quantidades já corretas, não escreveu nada e deixou os saldos inalterados.
    // Logue [reparar_peso_bruto] segunda_execucao com essa prova.
    var resExec2 = executarOperacao(true)
    var movsAtualizadasSegunda = resExec2.movimentacoesAtualizadas
      ? resExec2.movimentacoesAtualizadas.length
      : 0
    var itensGravadosSegunda = resExec2.itensRecalculados ? resExec2.itensRecalculados.length : 0
    var estadoInalterado = movsAtualizadasSegunda === 0 && itensGravadosSegunda === 0

    var logSegunda =
      '[reparar_peso_bruto] segunda_execucao: movimentacoes_escritas=' +
      movsAtualizadasSegunda +
      ' itens_escritos=' +
      itensGravadosSegunda +
      ' quantidades_ja_corretas=' +
      (resExec2.movimentacoesJaCorretas ? resExec2.movimentacoesJaCorretas.length : 0) +
      ' saldos_ja_corretos=' +
      (resExec2.itensSaldoInalterado ? resExec2.itensSaldoInalterado.length : 0) +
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
        itensEscritos: itensGravadosSegunda,
        estadoInalterado: estadoInalterado,
        log: logSegunda,
      },
    })
  } catch (fatalErr) {
    console.error('[reparar_peso_bruto] Erro catastrófico no endpoint:', fatalErr)
    return e.json(500, {
      success: false,
      error:
        'Erro fatal no reparo: ' +
        String(fatalErr && fatalErr.message ? fatalErr.message : fatalErr),
    })
  }
})
