// Server-side route: POST /backend/v1/reparos/ponte-hortela
// Reparo PONTUAL (one-off) no backend: criar a ponte de espelho da conta Hortelã.
// Conta plano_contas_itens: 9280x9usy64oth6 ("Hortelã")
// SKU skus: 0bhf247bbhdwy64 ("Hortelã")
// Auth: Superuser / Admin token ou header de superuser / ?token= (BACKFILL_PLANO_TOKEN etc)
// JSVM Goja puro, sem declarações top-level referenciadas no callback.
// Todas as operações em try/catch, mensagens em PT-BR, prefixo [ponte_hortela] em TODA linha de log.

routerAdd('POST', '/backend/v1/reparos/ponte-hortela', (e) => {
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
        '[ponte_hortela] Acesso negado: chamada sem permissão de superuser, admin ou token válido.',
      )
      return e.json(403, {
        success: false,
        error: 'Acesso restrito a superusuário ou administrador.',
      })
    }

    var ID_CONTA_HORTELA = '9280x9usy64oth6'
    var ID_SKU_HORTELA = '0bhf247bbhdwy64'

    // Função interna que executa uma rodada do reparo
    var executarRotina = function (isSegunda) {
      var prefixoExec = isSegunda ? 'segunda_execucao' : 'primeira_execucao'

      // 1. VALIDAÇÃO PRÉVIA:
      // (a) Conta existe
      var recConta = null
      try {
        recConta = $app.findRecordById('plano_contas_itens', ID_CONTA_HORTELA)
      } catch (_) {
        recConta = null
      }

      if (!recConta) {
        var errContaNaoExiste =
          '[ponte_hortela] bloqueio_previo: conta id=' +
          ID_CONTA_HORTELA +
          ' check=conta_nao_encontrada'
        console.error(errContaNaoExiste)
        return { abortado: true, status: 400, error: errContaNaoExiste }
      }

      // Leitura dos campos da conta
      var cNivel = Number(recConta.get ? recConta.get('nivel') : recConta.nivel)
      var cTipo = String(
        (recConta.getString
          ? recConta.getString('tipo')
          : recConta.get
            ? recConta.get('tipo')
            : recConta.tipo) || '',
      ).trim()
      var cComportamento = String(
        (recConta.getString
          ? recConta.getString('comportamento_item')
          : recConta.get
            ? recConta.get('comportamento_item')
            : recConta.comportamento_item) || '',
      ).trim()
      var cOrigemTipo = String(
        (recConta.getString
          ? recConta.getString('origem_tipo')
          : recConta.get
            ? recConta.get('origem_tipo')
            : recConta.origem_tipo) || '',
      ).trim()
      var cOrigemId = String(
        (recConta.getString
          ? recConta.getString('origem_id')
          : recConta.get
            ? recConta.get('origem_id')
            : recConta.origem_id) || '',
      ).trim()
      var cNome = String(
        (recConta.getString
          ? recConta.getString('nome')
          : recConta.get
            ? recConta.get('nome')
            : recConta.nome) || '',
      ).trim()
      var cCodigo = String(
        (recConta.getString
          ? recConta.getString('codigo')
          : recConta.get
            ? recConta.get('codigo')
            : recConta.codigo) || '',
      ).trim()
      var cContaPai = String(
        (recConta.getString
          ? recConta.getString('conta_pai')
          : recConta.get
            ? recConta.get('conta_pai')
            : recConta.conta_pai) || '',
      ).trim()
      var cAtivo = recConta.getBool
        ? recConta.getBool('ativo')
        : Boolean(recConta.get ? recConta.get('ativo') : recConta.ativo)

      // (b) nivel = 4
      if (cNivel !== 4) {
        var errNivel =
          '[ponte_hortela] bloqueio_previo: conta id=' +
          ID_CONTA_HORTELA +
          ' check=nivel_invalido (esperado 4, encontrado ' +
          cNivel +
          ')'
        console.error(errNivel)
        return { abortado: true, status: 400, error: errNivel }
      }

      // (c) tipo = 'Analitica'
      if (cTipo !== 'Analitica') {
        var errTipo =
          '[ponte_hortela] bloqueio_previo: conta id=' +
          ID_CONTA_HORTELA +
          ' check=tipo_invalido (esperado "Analitica", encontrado "' +
          cTipo +
          '")'
        console.error(errTipo)
        return { abortado: true, status: 400, error: errTipo }
      }

      // (d) comportamento_item = 'insumo_estoque'
      if (cComportamento !== 'insumo_estoque') {
        var errComp =
          '[ponte_hortela] bloqueio_previo: conta id=' +
          ID_CONTA_HORTELA +
          ' check=comportamento_item_invalido (esperado "insumo_estoque", encontrado "' +
          cComportamento +
          '")'
        console.error(errComp)
        return { abortado: true, status: 400, error: errComp }
      }

      // (e) SKU 0bhf247bbhdwy64 existe e ativo = true
      var recSku = null
      try {
        recSku = $app.findRecordById('skus', ID_SKU_HORTELA)
      } catch (_) {
        recSku = null
      }

      if (!recSku) {
        var errSkuNaoExiste =
          '[ponte_hortela] bloqueio_previo: sku id=' + ID_SKU_HORTELA + ' check=sku_nao_encontrado'
        console.error(errSkuNaoExiste)
        return { abortado: true, status: 400, error: errSkuNaoExiste }
      }

      var sAtivo = recSku.getBool
        ? recSku.getBool('ativo')
        : Boolean(recSku.get ? recSku.get('ativo') : recSku.ativo)
      if (!sAtivo) {
        var errSkuInativo =
          '[ponte_hortela] bloqueio_previo: sku id=' + ID_SKU_HORTELA + ' check=sku_inativo'
        console.error(errSkuInativo)
        return { abortado: true, status: 400, error: errSkuInativo }
      }

      var sItem = String(
        (recSku.getString
          ? recSku.getString('item')
          : recSku.get
            ? recSku.get('item')
            : recSku.item) || '',
      ).trim()
      var sCodigo = String(
        (recSku.getString
          ? recSku.getString('codigo')
          : recSku.get
            ? recSku.get('codigo')
            : recSku.codigo) || '',
      ).trim()

      // Validação de identidade por nome exato único ativo:
      // existe exatamente UM sku ativo com item="Hortelã" e é este
      var skusAtivosHortela = []
      try {
        skusAtivosHortela =
          $app.findRecordsByFilter('skus', 'item = "Hortelã" && ativo = true', '', 10, 0) || []
      } catch (errBuscaSku) {
        console.warn('[ponte_hortela] Erro ao buscar skus ativos com item Hortelã:', errBuscaSku)
      }

      if (skusAtivosHortela.length !== 1 || skusAtivosHortela[0].id !== ID_SKU_HORTELA) {
        var errIdentidade =
          '[ponte_hortela] bloqueio_previo: check=identidade_nome_nao_unica (encontrados ' +
          skusAtivosHortela.length +
          ' skus ativos com item="Hortelã")'
        console.error(errIdentidade)
        return { abortado: true, status: 400, error: errIdentidade }
      }

      // DIVERGÊNCIA CONHECIDA (AVISO):
      // Logar sempre: [ponte_hortela] aviso_codigo_divergente com os dois códigos antes de aplicar
      console.log(
        '[ponte_hortela] aviso_codigo_divergente: conta_codigo=' +
          cCodigo +
          ' sku_codigo=' +
          sCodigo +
          ' (identidade confirmada por nome exato unico ativo: "' +
          sItem +
          '")',
      )

      // Checagem de origem_tipo e origem_id vazios vs já aplicados (idempotência)
      var jaAplicado = cOrigemTipo === 'insumo' && cOrigemId === ID_SKU_HORTELA
      var origemVazia = cOrigemTipo === '' && cOrigemId === ''

      if (!origemVazia && !jaAplicado) {
        var errOrigemNaoVazia =
          '[ponte_hortela] bloqueio_previo: conta id=' +
          ID_CONTA_HORTELA +
          ' check=origem_preenchida_divergente (origem_tipo="' +
          cOrigemTipo +
          '", origem_id="' +
          cOrigemId +
          '")'
        console.error(errOrigemNaoVazia)
        return { abortado: true, status: 400, error: errOrigemNaoVazia }
      }

      // Se já aplicado (ex.: segunda execução), trata como no-op idempotente
      if (jaAplicado) {
        console.log(
          '[ponte_hortela] ' +
            prefixoExec +
            ': espelho ja configurado (origem_tipo="insumo", origem_id="' +
            ID_SKU_HORTELA +
            '"). Nenhuma alteracao realizada.',
        )
        return {
          abortado: false,
          alterado: false,
          estadoAnterior: { origem_tipo: cOrigemTipo, origem_id: cOrigemId },
          estadoAtual: { origem_tipo: cOrigemTipo, origem_id: cOrigemId },
          contaInfo: {
            id: ID_CONTA_HORTELA,
            nome: cNome,
            codigo: cCodigo,
            conta_pai: cContaPai,
            nivel: cNivel,
            tipo: cTipo,
            comportamento_item: cComportamento,
            ativo: cAtivo,
          },
          skuInfo: {
            id: ID_SKU_HORTELA,
            item: sItem,
            codigo: sCodigo,
            ativo: sAtivo,
          },
        }
      }

      // 2. APLICAR: setar SOMENTE origem_tipo='insumo' e origem_id='0bhf247bbhdwy64'
      console.log(
        '[ponte_hortela] aplicando_ponte: conta=' +
          ID_CONTA_HORTELA +
          ' origem_tipo="insumo" origem_id="' +
          ID_SKU_HORTELA +
          '"',
      )
      recConta.set('origem_tipo', 'insumo')
      recConta.set('origem_id', ID_SKU_HORTELA)
      $app.save(recConta)

      // 3. VERIFICAÇÃO: reler a conta e confirmar os dois campos
      var recConfirmado = $app.findRecordById('plano_contas_itens', ID_CONTA_HORTELA)
      var finalOrigemTipo = String(
        (recConfirmado.getString
          ? recConfirmado.getString('origem_tipo')
          : recConfirmado.get
            ? recConfirmado.get('origem_tipo')
            : recConfirmado.origem_tipo) || '',
      ).trim()
      var finalOrigemId = String(
        (recConfirmado.getString
          ? recConfirmado.getString('origem_id')
          : recConfirmado.get
            ? recConfirmado.get('origem_id')
            : recConfirmado.origem_id) || '',
      ).trim()
      var finalContaPai = String(
        (recConfirmado.getString
          ? recConfirmado.getString('conta_pai')
          : recConfirmado.get
            ? recConfirmado.get('conta_pai')
            : recConfirmado.conta_pai) || '',
      ).trim()

      console.log(
        '[ponte_hortela] verificacao: conta=' +
          ID_CONTA_HORTELA +
          ' origem_tipo="' +
          finalOrigemTipo +
          '" origem_id="' +
          finalOrigemId +
          '" conta_pai="' +
          finalContaPai +
          '" sucesso=' +
          (finalOrigemTipo === 'insumo' && finalOrigemId === ID_SKU_HORTELA),
      )

      if (finalOrigemTipo !== 'insumo' || finalOrigemId !== ID_SKU_HORTELA) {
        throw new Error(
          '[ponte_hortela] Falha ao verificar gravacao da ponte: campos lidos divergentes.',
        )
      }

      return {
        abortado: false,
        alterado: true,
        estadoAnterior: { origem_tipo: cOrigemTipo, origem_id: cOrigemId },
        estadoAtual: { origem_tipo: finalOrigemTipo, origem_id: finalOrigemId },
        contaInfo: {
          id: ID_CONTA_HORTELA,
          nome: cNome,
          codigo: cCodigo,
          conta_pai: finalContaPai,
          nivel: cNivel,
          tipo: cTipo,
          comportamento_item: cComportamento,
          ativo: cAtivo,
        },
        skuInfo: {
          id: ID_SKU_HORTELA,
          item: sItem,
          codigo: sCodigo,
          ativo: sAtivo,
        },
      }
    }

    // Execução 1: Aplicação do reparo
    var res1 = executarRotina(false)
    if (res1.abortado) {
      return e.json(res1.status || 400, {
        success: false,
        error: res1.error,
      })
    }

    // Execução 2: Teste de idempotência no mesmo request
    var res2 = executarRotina(true)
    var segundaAlterou = res2.alterado === true
    var estadoInalterado = !segundaAlterou

    console.log(
      '[ponte_hortela] segunda_execucao: alterado=' +
        segundaAlterou +
        ' estado_inalterado=' +
        estadoInalterado +
        ' origem_tipo="' +
        res2.estadoAtual.origem_tipo +
        '" origem_id="' +
        res2.estadoAtual.origem_id +
        '"',
    )

    return e.json(200, {
      success: true,
      primeiraExecucao: res1,
      segundaExecucao: {
        alterado: segundaAlterou,
        estadoInalterado: estadoInalterado,
        estadoAtual: res2.estadoAtual,
      },
    })
  } catch (fatalErr) {
    console.error('[ponte_hortela] Erro catastrofico no endpoint:', fatalErr)
    return e.json(500, {
      success: false,
      error:
        'Erro fatal no reparo: ' +
        String(fatalErr && fatalErr.message ? fatalErr.message : fatalErr),
    })
  }
})
