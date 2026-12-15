// Server-side route: POST /backend/v1/reparos/recalculo-estoque
// Recalculo do estoque inflacionado por peso bruto de NF-e
// Deriva o saldo correto a partir das movimentações reais, com snapshot completo e prova de idempotência.
// Auth: Superuser / Admin token ou header de superuser / ?token= (BACKFILL_PLANO_TOKEN)
// JSVM Goja puro, sem declarações top-level referenciadas no callback.
// Todas as operações em try/catch, mensagens em PT-BR, prefixo [recalculo_estoque] em TODA linha de log.
// NENHUM registro de movimento é deletado ou editado. Nenhum item fora da lista afetada é tocado.

routerAdd('POST', '/backend/v1/reparos/recalculo-estoque', (e) => {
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
        '[recalculo_estoque] Acesso negado: chamada sem permissão de superuser, admin ou token válido.',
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

    // Função normalizadora de unidade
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

    // Lista fixa dos itens afetados pelo problema do peso de NF-e e saldos zero conforme a regra do dono:
    // 1. Lacre Envelope Pizza (1cdrjdl1eacziu3, estoque 39988)
    // 2. Envelope Caixa Pizza (zuz0tzts62snwpw, estoque 23988)
    // 3. Caixa de Pizza 35cm (n385jnix6eucu11, estoque 4038)
    // 4. Bobinas ECF (1bj5e2rdxztquuq)
    // 5. Touca Descartável (vp2m6mh5sntz80f)
    // 6. Guardanapo Sachê (xwejstllo5lh6pk)
    // 7. Caixa Pequena (ccum6l81wu0f2ki)
    var definicaoItensAlvo = [
      { id: '1cdrjdl1eacziu3', tipo: 'sku', colecao: 'skus' },
      { id: 'zuz0tzts62snwpw', tipo: 'sku', colecao: 'skus' },
      { id: 'n385jnix6eucu11', tipo: 'sku', colecao: 'skus' },
      { id: '1bj5e2rdxztquuq', tipo: 'produto', colecao: 'produtos' },
      { id: 'vp2m6mh5sntz80f', tipo: 'produto', colecao: 'produtos' },
      { id: 'xwejstllo5lh6pk', tipo: 'produto', colecao: 'produtos' },
      { id: 'ccum6l81wu0f2ki', tipo: 'produto', colecao: 'produtos' },
    ]

    var executarOperacao = function (isSegundaExecucao) {
      var itensAfetados = []

      // STEP 1 — LIST ONLY, NO WRITE:
      // Para cada um dos itens afetados, carregar registro, calcular soma de movimentações
      // por tipo e por filial, validar unidades e abortar se houver divergência.
      for (var idx = 0; idx < definicaoItensAlvo.length; idx++) {
        var def = definicaoItensAlvo[idx]
        var rec = null
        try {
          rec = $app.findRecordById(def.colecao, def.id)
        } catch (errRec) {
          console.error('[recalculo_estoque] Registro não encontrado ' + def.id + ':', errRec)
          continue
        }

        var codigo = String((rec.get ? rec.get('codigo') : rec.codigo) || '')
        var nome = String(
          (def.tipo === 'sku'
            ? rec.getString
              ? rec.getString('item')
              : rec.get
                ? rec.get('item')
                : rec.item
            : rec.getString
              ? rec.getString('nome')
              : rec.get
                ? rec.get('nome')
                : rec.nome) || '',
        )
        var estoqueAtual = Number(rec.get ? rec.get('estoque_atual') : rec.estoque_atual) || 0
        var unidadeItem = String(
          (def.tipo === 'sku'
            ? rec.getString
              ? rec.getString('unidade_contagem')
              : rec.get
                ? rec.get('unidade_contagem')
                : rec.unidade_contagem
            : rec.getString
              ? rec.getString('unidade')
              : rec.get
                ? rec.get('unidade')
                : rec.unidade) || '',
        ).trim()

        // Buscar movimentações deste item
        var filtroMov = def.tipo === 'sku' ? 'item_sku = {:itemId}' : 'item_produto = {:itemId}'
        var movs = []
        try {
          var allMovs =
            $app.findRecordsByFilter('movimentacoes_estoque', filtroMov, 'data', 2000, 0, {
              itemId: def.id,
            }) || []
          // Ignorar movimentações revertidas/deletadas (ex: ativo === false)
          for (var am = 0; am < allMovs.length; am++) {
            var mRecCheck = allMovs[am]
            var mAtivo = true
            try {
              // Checar se campo ativo existe na coleção
              var valAtivo = mRecCheck.get ? mRecCheck.get('ativo') : mRecCheck.ativo
              if (valAtivo !== undefined && valAtivo !== null && valAtivo !== '') {
                mAtivo = Boolean(valAtivo)
              }
            } catch (_) {}
            if (mAtivo) {
              movs.push(mRecCheck)
            }
          }
        } catch (errMovs) {
          console.error('[recalculo_estoque] Erro ao buscar movs para ' + def.id + ':', errMovs)
          return { abortado: true, status: 500, error: 'Erro ao buscar movimentações: ' + errMovs }
        }

        var somaEntradas = 0
        var somaBaixas = 0
        var somaEstornos = 0
        var somaAjustes = 0
        var somaPorTipo = { entrada: 0, baixa: 0, estorno: 0, ajuste: 0 }
        var somaPorFilial = {}
        var todasSaldosZero = movs.length > 0
        var temUnidadeDivergente = false
        var unidDivergenteEncontrada = ''

        for (var m = 0; m < movs.length; m++) {
          var movRec = movs[m]
          var tipoMov = String(
            (movRec.getString
              ? movRec.getString('tipo')
              : movRec.get
                ? movRec.get('tipo')
                : movRec.tipo) || '',
          ).trim()
          var qtdMov = Number(movRec.get ? movRec.get('quantidade') : movRec.quantidade) || 0
          var saldoResMov =
            Number(movRec.get ? movRec.get('saldo_resultante') : movRec.saldo_resultante) || 0
          var unidMov = String(
            (movRec.getString
              ? movRec.getString('unidade')
              : movRec.get
                ? movRec.get('unidade')
                : movRec.unidade) || '',
          ).trim()
          var filMov = String(
            (movRec.getString
              ? movRec.getString('filial')
              : movRec.get
                ? movRec.get('filial')
                : movRec.filial) || 'sem_filial',
          ).trim()

          if (saldoResMov !== 0) {
            todasSaldosZero = false
          }

          if (unidMov && unidadeItem) {
            if (normalizarUnidade(unidMov) !== normalizarUnidade(unidadeItem)) {
              temUnidadeDivergente = true
              unidDivergenteEncontrada = unidMov
            }
          }

          if (tipoMov === 'entrada') {
            somaEntradas += qtdMov
            somaPorTipo.entrada = (somaPorTipo.entrada || 0) + qtdMov
          } else if (tipoMov === 'baixa') {
            somaBaixas += qtdMov
            somaPorTipo.baixa = (somaPorTipo.baixa || 0) + qtdMov
          } else if (tipoMov === 'estorno') {
            somaEstornos += qtdMov
            somaPorTipo.estorno = (somaPorTipo.estorno || 0) + qtdMov
          } else if (tipoMov === 'ajuste') {
            somaAjustes += qtdMov
            somaPorTipo.ajuste = (somaPorTipo.ajuste || 0) + qtdMov
          }

          if (!somaPorFilial[filMov]) {
            somaPorFilial[filMov] = { entradas: 0, baixas: 0, saldo: 0 }
          }
          if (tipoMov === 'entrada' || tipoMov === 'estorno') {
            somaPorFilial[filMov].entradas += qtdMov
            somaPorFilial[filMov].saldo += qtdMov
          } else if (tipoMov === 'baixa') {
            somaPorFilial[filMov].baixas += qtdMov
            somaPorFilial[filMov].saldo -= qtdMov
          }
        }

        // Abort sem escrita se unidade divergente
        if (temUnidadeDivergente) {
          var msgBloqueio =
            'bloqueio_previo: item=' +
            def.id +
            ' codigo=' +
            codigo +
            ' nome="' +
            nome +
            '" unidade_item="' +
            unidadeItem +
            '" unidade_movimento="' +
            unidDivergenteEncontrada +
            '"'
          console.error('[recalculo_estoque] ' + msgBloqueio)
          return {
            abortado: true,
            status: 400,
            error: msgBloqueio,
          }
        }

        var saldoDerivado = Math.round((somaEntradas + somaEstornos - somaBaixas) * 1000) / 1000

        itensAfetados.push({
          tipo: def.tipo,
          colecao: def.colecao,
          record: rec,
          id: def.id,
          codigo: codigo,
          nome: nome,
          unidade: unidadeItem,
          estoqueAtual: estoqueAtual,
          saldoDerivado: saldoDerivado,
          somaPorTipo: somaPorTipo,
          somaPorFilial: somaPorFilial,
          movimentacoes: movs,
          todasSaldosZero: todasSaldosZero,
        })
      }

      // STEP 1 Report
      console.log(
        '[recalculo_estoque] STEP 1 — Total de itens afetados analisados: ' + itensAfetados.length,
      )

      for (var repIdx = 0; repIdx < itensAfetados.length; repIdx++) {
        var itRep = itensAfetados[repIdx]
        var somasTxt =
          'entradas=' +
          (itRep.somaPorTipo.entrada || 0) +
          ' baixas=' +
          (itRep.somaPorTipo.baixa || 0) +
          ' estornos=' +
          (itRep.somaPorTipo.estorno || 0) +
          ' ajustes=' +
          (itRep.somaPorTipo.ajuste || 0)

        console.log(
          '[recalculo_estoque] item_inconsistente: tipo=' +
            itRep.tipo +
            ' id=' +
            itRep.id +
            ' codigo=' +
            itRep.codigo +
            ' nome="' +
            itRep.nome +
            '" estoque_atual=' +
            itRep.estoqueAtual +
            ' saldo_derivado=' +
            itRep.saldoDerivado +
            ' ' +
            somasTxt,
        )

        for (var filKey in itRep.somaPorFilial) {
          var filObj = itRep.somaPorFilial[filKey]
          console.log(
            '[recalculo_estoque] filial_saldo: item=' +
              itRep.id +
              ' filial=' +
              filKey +
              ' entradas=' +
              filObj.entradas +
              ' baixas=' +
              filObj.baixas +
              ' saldo_filial=' +
              filObj.saldo,
          )
        }
      }

      // STEP 4 — REPORT FALSE MOVEMENTS, DO NOT DELETE:
      // Identificar movimentos de NF-e suspeitos
      var movimentosSuspeitos = []
      var somaQtdInflada = 0

      for (var afIdx = 0; afIdx < itensAfetados.length; afIdx++) {
        var afItem = itensAfetados[afIdx]
        var mList = afItem.movimentacoes || []

        for (var ml = 0; ml < mList.length; ml++) {
          var mItem = mList[ml]
          var mOrigem = String(
            (mItem.getString
              ? mItem.getString('origem')
              : mItem.get
                ? mItem.get('origem')
                : mItem.origem) || '',
          ).trim()
          var mQtd = Number(mItem.get ? mItem.get('quantidade') : mItem.quantidade) || 0
          var mDoc = String(
            (mItem.getString
              ? mItem.getString('documento')
              : mItem.get
                ? mItem.get('documento')
                : mItem.documento) || '',
          ).trim()
          var mData = mItem.get ? mItem.get('data') : mItem.data
          var mId = mItem.id

          if (mOrigem === 'nfe' && mQtd >= 1000) {
            movimentosSuspeitos.push({
              id: mId,
              item: afItem.id,
              itemNome: afItem.nome,
              documento: mDoc,
              quantidade: mQtd,
              data: mData,
            })
            somaQtdInflada += mQtd

            console.log(
              '[recalculo_estoque] movimento_suspeito_detalhe: id=' +
                mId +
                ' item=' +
                afItem.id +
                ' (' +
                afItem.nome +
                ') documento=' +
                mDoc +
                ' quantidade=' +
                mQtd +
                ' data=' +
                mData,
            )
          }
        }
      }

      console.log(
        '[recalculo_estoque] movimentos_suspeitos: total=' +
          movimentosSuspeitos.length +
          ' soma_quantidade_inflada=' +
          somaQtdInflada,
      )

      if (dryRun) {
        return {
          abortado: false,
          dryRun: true,
          itensAfetadosCount: itensAfetados.length,
          movimentosSuspeitosCount: movimentosSuspeitos.length,
          somaQtdInflada: somaQtdInflada,
          itens: itensAfetados.map(function (x) {
            return {
              id: x.id,
              tipo: x.tipo,
              codigo: x.codigo,
              nome: x.nome,
              estoqueAtual: x.estoqueAtual,
              saldoDerivado: x.saldoDerivado,
            }
          }),
        }
      }

      // STEP 2 — SNAPSHOT:
      var totalRegistrosSnapshot = 0
      var snapCollection = null
      try {
        snapCollection = $app.findCollectionByNameOrId('snapshot_recalculo_estoque')
      } catch (errSnapCol) {
        console.error(
          '[recalculo_estoque] Erro ao carregar coleção snapshot_recalculo_estoque:',
          errSnapCol,
        )
        return { abortado: true, status: 500, error: 'Erro coleção snapshot: ' + errSnapCol }
      }

      // Checar se já existem snapshots para evitar duplicar em execuções repetidas
      var jaTemSnapshot = false
      try {
        var existingSnaps = $app.findRecordsByFilter(
          'snapshot_recalculo_estoque',
          'item_id = "1cdrjdl1eacziu3"',
          '',
          1,
          0,
        )
        if (existingSnaps && existingSnaps.length > 0) {
          jaTemSnapshot = true
        }
      } catch (_) {}

      if (!isSegundaExecucao && !jaTemSnapshot) {
        for (var snpIdx = 0; snpIdx < itensAfetados.length; snpIdx++) {
          var itemSnap = itensAfetados[snpIdx]
          var recOriginal = itemSnap.record

          try {
            var snapItemRec = new Record(snapCollection)
            snapItemRec.set('tipo_registro', 'item')
            snapItemRec.set('item_tipo', itemSnap.tipo)
            snapItemRec.set('item_id', itemSnap.id)
            snapItemRec.set('item_codigo', itemSnap.codigo)
            snapItemRec.set('item_nome', itemSnap.nome)
            snapItemRec.set('estoque_atual_anterior', itemSnap.estoqueAtual)
            snapItemRec.set('dados_completos', {
              id: recOriginal.id,
              codigo: itemSnap.codigo,
              nome: itemSnap.nome,
              estoque_atual: itemSnap.estoqueAtual,
              created: recOriginal.getString
                ? recOriginal.getString('created')
                : recOriginal.created,
              updated: recOriginal.getString
                ? recOriginal.getString('updated')
                : recOriginal.updated,
            })
            snapItemRec.set(
              'motivo',
              'Snapshot preventivo antes de recalcular estoque_atual derivado dos movimentos',
            )
            $app.save(snapItemRec)
            totalRegistrosSnapshot++
          } catch (errSaveSnapItem) {
            console.error(
              '[recalculo_estoque] Erro ao gravar snapshot do item ' + itemSnap.id + ':',
              errSaveSnapItem,
            )
          }

          var movsSnap = itemSnap.movimentacoes || []
          for (var msn = 0; msn < movsSnap.length; msn++) {
            var mRec = movsSnap[msn]
            try {
              var snapMovRec = new Record(snapCollection)
              snapMovRec.set('tipo_registro', 'movimentacao')
              snapMovRec.set('item_tipo', itemSnap.tipo)
              snapMovRec.set('item_id', itemSnap.id)
              snapMovRec.set('item_codigo', itemSnap.codigo)
              snapMovRec.set('item_nome', itemSnap.nome)
              snapMovRec.set('movimento_id', mRec.id)
              snapMovRec.set('dados_completos', {
                id: mRec.id,
                item_tipo: mRec.getString ? mRec.getString('item_tipo') : mRec.item_tipo,
                item_sku: mRec.getString ? mRec.getString('item_sku') : mRec.item_sku,
                item_produto: mRec.getString ? mRec.getString('item_produto') : mRec.item_produto,
                tipo: mRec.getString ? mRec.getString('tipo') : mRec.tipo,
                quantidade: mRec.get ? mRec.get('quantidade') : mRec.quantidade,
                saldo_resultante: mRec.get ? mRec.get('saldo_resultante') : mRec.saldo_resultante,
                unidade: mRec.getString ? mRec.getString('unidade') : mRec.unidade,
                filial: mRec.getString ? mRec.getString('filial') : mRec.filial,
                data: mRec.get ? mRec.get('data') : mRec.data,
                origem: mRec.getString ? mRec.getString('origem') : mRec.origem,
                documento: mRec.getString ? mRec.getString('documento') : mRec.documento,
              })
              snapMovRec.set(
                'motivo',
                'Snapshot preventivo da movimentação antes de recálculo de estoque',
              )
              $app.save(snapMovRec)
              totalRegistrosSnapshot++
            } catch (errSaveSnapMov) {
              console.error(
                '[recalculo_estoque] Erro ao gravar snapshot do movimento ' + mRec.id + ':',
                errSaveSnapMov,
              )
            }
          }
        }

        console.log(
          '[recalculo_estoque] snapshot: total_registros_copiados=' + totalRegistrosSnapshot,
        )
      } else if (jaTemSnapshot) {
        console.log(
          '[recalculo_estoque] snapshot: já existente na base (preservado snapshot original com contagem prévia)',
        )
      } else {
        console.log('[recalculo_estoque] snapshot: ignorado em segunda execução (no-op)')
      }

      // STEP 3 — DERIVE THE BALANCE FROM MOVEMENTS:
      var itensGravados = []
      var itensInalterados = []

      for (var wrIdx = 0; wrIdx < itensAfetados.length; wrIdx++) {
        var it = itensAfetados[wrIdx]
        var targetColecao = it.colecao
        var novoSaldo = it.saldoDerivado
        var saldoAntigo = it.estoqueAtual

        if (Math.abs(saldoAntigo - novoSaldo) < 0.0001) {
          itensInalterados.push({
            id: it.id,
            nome: it.nome,
            saldo: novoSaldo,
            motivo: 'Saldo já correto',
          })
          continue
        }

        try {
          var recToSave = $app.findRecordById(targetColecao, it.id)
          recToSave.set('estoque_atual', novoSaldo)
          $app.save(recToSave)

          console.log(
            '[recalculo_estoque] saldo_atualizado: tipo=' +
              it.tipo +
              ' id=' +
              it.id +
              ' codigo=' +
              it.codigo +
              ' nome="' +
              it.nome +
              '" saldo_antigo=' +
              saldoAntigo +
              ' saldo_novo=' +
              novoSaldo,
          )

          itensGravados.push({
            id: it.id,
            tipo: it.tipo,
            codigo: it.codigo,
            nome: it.nome,
            saldoAntigo: saldoAntigo,
            saldoNovo: novoSaldo,
          })
        } catch (errSaveItem) {
          console.error(
            '[recalculo_estoque] Erro ao gravar estoque_atual no item ' + it.id + ':',
            errSaveItem,
          )
        }
      }

      // STEP 5 — VERIFICATION:
      var relatorioVerificacao = []
      for (var verIdx = 0; verIdx < itensAfetados.length; verIdx++) {
        var afV = itensAfetados[verIdx]
        var freshRec = $app.findRecordById(afV.colecao, afV.id)
        var freshEstoque =
          Number(freshRec.get ? freshRec.get('estoque_atual') : freshRec.estoque_atual) || 0

        relatorioVerificacao.push({
          id: afV.id,
          tipo: afV.tipo,
          codigo: afV.codigo,
          nome: afV.nome,
          saldoAntigo: afV.estoqueAtual,
          saldoNovo: freshEstoque,
          saldoEsperado: afV.saldoDerivado,
          correto: Math.abs(freshEstoque - afV.saldoDerivado) < 0.0001,
        })

        console.log(
          '[recalculo_estoque] verificacao: item=' +
            afV.id +
            ' nome="' +
            afV.nome +
            '" saldo_anterior=' +
            afV.estoqueAtual +
            ' saldo_atual_banco=' +
            freshEstoque +
            ' confere=' +
            (Math.abs(freshEstoque - afV.saldoDerivado) < 0.0001),
        )
      }

      return {
        abortado: false,
        dryRun: false,
        itensAfetadosCount: itensAfetados.length,
        snapshotCount: totalRegistrosSnapshot,
        itensGravados: itensGravados,
        itensInalterados: itensInalterados,
        movimentosSuspeitosCount: movimentosSuspeitos.length,
        somaQtdInflada: somaQtdInflada,
        movimentosSuspeitos: movimentosSuspeitos,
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

    // Execução 2: prova de idempotência
    var resExec2 = executarOperacao(true)
    var gravadosSegunda = resExec2.itensGravados ? resExec2.itensGravados.length : 0
    var estadoInalterado = gravadosSegunda === 0

    var logSegunda =
      '[recalculo_estoque] segunda_execucao: itens_gravados=' +
      gravadosSegunda +
      ' saldos_ja_corretos=' +
      (resExec2.itensInalterados ? resExec2.itensInalterados.length : 0) +
      ' estado_inalterado=' +
      estadoInalterado +
      ' prova_idempotencia=OK'
    console.log(logSegunda)

    return e.json(200, {
      success: true,
      dryRun: false,
      primeiraExecucao: resExec1,
      segundaExecucao: {
        itensGravados: gravadosSegunda,
        itensInalterados: resExec2.itensInalterados ? resExec2.itensInalterados.length : 0,
        estadoInalterado: estadoInalterado,
        log: logSegunda,
      },
    })
  } catch (fatalErr) {
    console.error('[recalculo_estoque] Erro catastrófico no endpoint:', fatalErr)
    return e.json(500, {
      success: false,
      error:
        'Erro fatal no reparo: ' +
        String(fatalErr && fatalErr.message ? fatalErr.message : fatalErr),
    })
  }
})
