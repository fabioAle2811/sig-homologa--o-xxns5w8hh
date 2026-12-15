// pocketbase/hooks/diagnostico_integridade.js
// Endpoint: GET /backend/v1/diagnostico-integridade
// Diagnóstico READ-ONLY de integridade conta<->item no backend PocketBase.
// Nenhuma escrita de qualquer tipo na base ou em arquivos.
// Protegido por autenticação superusuário / admin / service token.
// Todas as mensagens em português brasileiro, legíveis por pessoa não técnica.
// Prefixo de log em todas as linhas: [diagnostico_integridade]

routerAdd('GET', '/backend/v1/diagnostico-integridade', (e) => {
  try {
    console.log(
      '[diagnostico_integridade] Iniciando execução do diagnóstico de integridade read-only...',
    )

    // -------------------------------------------------------------------------
    // AUTORIZAÇÃO (Superuser / Admin / Service Token)
    // -------------------------------------------------------------------------
    var reqInfo = e.requestInfo ? e.requestInfo() : null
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

    coletarSegredo('PB_SUPERUSER_TOKEN')
    coletarSegredo('BACKFILL_PLANO_TOKEN')
    coletarSegredo('NFE_AUTO_RECEIVE_TOKEN')
    coletarSegredo('ESTOQUE_MOV_TOKEN')
    coletarSegredo('VENDAS_CONSOLIDAR_TOKEN')
    coletarSegredo('VENDAS_ITENS_INGEST_TOKEN')
    coletarSegredo('CLIENTES_INGEST_TOKEN')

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
        '[diagnostico_integridade] Acesso negado: requer superusuário, administrador ou token de serviço autorizado.',
      )
      return e.json(403, {
        sucesso: false,
        erro: 'Acesso restrito a superusuário ou administrador.',
      })
    }

    // -------------------------------------------------------------------------
    // CARREGAR CATÁLOGOS AUXILIARES EM MEMÓRIA (FILIAIS E PLANO DE CONTAS)
    // -------------------------------------------------------------------------
    var filiaisMap = {} // id -> nome
    try {
      var filiaisList = $app.findRecordsByFilter('filiais', '', 'nome', 0, 0)
      if (filiaisList && filiaisList.length > 0) {
        for (var fIdx = 0; fIdx < filiaisList.length; fIdx++) {
          var fRec = filiaisList[fIdx]
          var fNome = String(
            (fRec.getString ? fRec.getString('nome') : fRec.get('nome')) || '',
          ).trim()
          filiaisMap[String(fRec.id)] = fNome || String(fRec.id)
        }
      }
    } catch (errF) {
      console.warn('[diagnostico_integridade] Aviso ao carregar catálogo de filiais:', errF)
    }

    var contasMap = {} // id -> record
    var contasPorCodigo = {} // codigo -> record
    try {
      var allContas = $app.findRecordsByFilter('plano_contas_itens', '', 'codigo', 0, 0)
      if (allContas && allContas.length > 0) {
        for (var cIdx = 0; cIdx < allContas.length; cIdx++) {
          var cRecAll = allContas[cIdx]
          var cIdStr = String(cRecAll.id)
          var cCodNum = Number(cRecAll.get ? cRecAll.get('codigo') : cRecAll.codigo) || 0
          contasMap[cIdStr] = cRecAll
          if (cCodNum) {
            contasPorCodigo[cCodNum] = cRecAll
          }
        }
      }
    } catch (errC) {
      console.error('[diagnostico_integridade] Erro ao carregar plano de contas:', errC)
      return e.json(500, { sucesso: false, erro: 'Erro ao consultar plano de contas.' })
    }

    // Identificação canônica de "grupo de insumos" conforme os hooks de custo e estoque:
    // Segue estritamente a convenção canônica do grupo de custos (3000 CUSTOS / CMV)
    // e dos 4 grupos de suprimentos estocáveis (4010310 Alimentação Funcionários,
    // 4030450 Suprimentos Expediente, 4030700 Suprimentos Utilidades, 4031100 Suprimentos Limpeza).
    // Jamais considera contas de receita (chave_contabil 1000) mesmo se legadas com origem_tipo='insumo'.
    var memoGrupoInsumos = {}
    function pertenceGrupoInsumos(contaId) {
      if (!contaId) return false
      var idKey = String(contaId)
      if (memoGrupoInsumos[idKey] !== undefined) return memoGrupoInsumos[idKey]

      var cNode = contasMap[idKey]
      if (!cNode) {
        memoGrupoInsumos[idKey] = false
        return false
      }

      // Se a conta for de RECEITAS (chave 1000) ou natureza Receita, não é grupo de insumos de custos/despesas
      var cChave = Number(cNode.get ? cNode.get('chave_contabil') : cNode.chave_contabil) || 0
      var cNat = String(
        (cNode.getString ? cNode.getString('natureza') : cNode.get('natureza')) || '',
      ).toLowerCase()
      if (cChave === 1000 || cNat === 'receita') {
        memoGrupoInsumos[idKey] = false
        return false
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
        var cName = String((curr.getString ? curr.getString('nome') : curr.get('nome')) || '')
          .trim()
          .toUpperCase()

        if (
          cCode === 3010000 ||
          cCode === 3000050 ||
          cCode === 3000000 ||
          cName.indexOf('MPP') === 0 ||
          cCode === 4010310 ||
          cCode === 4030450 ||
          cCode === 4030700 ||
          cCode === 4031100
        ) {
          memoGrupoInsumos[idKey] = true
          return true
        }

        var paiId = String(
          (curr.getString ? curr.getString('conta_pai') : curr.get('conta_pai')) || '',
        ).trim()
        if (!paiId) break
        curr = contasMap[paiId]
      }

      // Se possui origem_tipo 'insumo' e não for receita, confere se pertence ao grupo de custos 3000 ou suprimentos
      var oTipo = String(
        (cNode.getString ? cNode.getString('origem_tipo') : cNode.get('origem_tipo')) || '',
      )
        .trim()
        .toLowerCase()
      if (oTipo === 'insumo' && (cChave === 3000 || cChave === 4000)) {
        memoGrupoInsumos[idKey] = true
        return true
      }

      memoGrupoInsumos[idKey] = false
      return false
    }

    // -------------------------------------------------------------------------
    // SEÇÃO 1 — DIVERGÊNCIA DE CÓDIGO
    // Toda conta N4 analítica com origem_id preenchido onde o código da conta
    // difere do código do item vinculado (origem_tipo 'insumo' -> skus; 'produto' -> produtos).
    // Reportar: id da conta, código da conta, nome da conta, id do item, código do item, nome do item.
    // -------------------------------------------------------------------------
    console.log('[diagnostico_integridade] Executando Seção 1 (Divergência de Código)...')
    var secao1Divergencias = []

    var skusCache = {}
    var produtosCache = {}

    function carregarItemSku(sId) {
      if (!sId) return null
      if (skusCache[sId] !== undefined) return skusCache[sId]
      var rec = null
      try {
        rec = $app.findRecordById('skus', sId)
      } catch (_) {
        rec = null
      }
      skusCache[sId] = rec
      return rec
    }

    function carregarItemProduto(pId) {
      if (!pId) return null
      if (produtosCache[pId] !== undefined) return produtosCache[pId]
      var rec = null
      try {
        rec = $app.findRecordById('produtos', pId)
      } catch (_) {
        rec = null
      }
      produtosCache[pId] = rec
      return rec
    }

    for (var idC in contasMap) {
      var cRec = contasMap[idC]
      var cNivel = Number(cRec.get ? cRec.get('nivel') : cRec.nivel) || 0
      var cTipo = String((cRec.getString ? cRec.getString('tipo') : cRec.get('tipo')) || '').trim()

      if (cNivel !== 4 || cTipo !== 'Analitica') {
        continue
      }

      var oId = String(
        (cRec.getString ? cRec.getString('origem_id') : cRec.get('origem_id')) || '',
      ).trim()
      if (!oId) continue

      var oTipo = String(
        (cRec.getString ? cRec.getString('origem_tipo') : cRec.get('origem_tipo')) || '',
      )
        .trim()
        .toLowerCase()

      var itemRec = null
      var tipoItemResolvido = oTipo

      if (oTipo === 'insumo') {
        itemRec = carregarItemSku(oId)
      } else if (oTipo === 'produto') {
        itemRec = carregarItemProduto(oId)
      } else {
        // Tenta SKU e depois Produto se origem_tipo não estiver explícito
        itemRec = carregarItemSku(oId)
        if (itemRec) {
          tipoItemResolvido = 'insumo'
        } else {
          itemRec = carregarItemProduto(oId)
          if (itemRec) tipoItemResolvido = 'produto'
        }
      }

      if (!itemRec) continue

      var cCodigo = Number(cRec.get ? cRec.get('codigo') : cRec.codigo) || 0
      var iCodigo = Number(itemRec.get ? itemRec.get('codigo') : itemRec.codigo) || 0

      if (cCodigo && iCodigo && cCodigo !== iCodigo) {
        var cNome = String(
          (cRec.getString ? cRec.getString('nome') : cRec.get('nome')) || '',
        ).trim()
        var iNome = String(
          (itemRec.getString
            ? itemRec.getString('item') || itemRec.getString('nome')
            : itemRec.get('item') || itemRec.get('nome')) || '',
        ).trim()

        secao1Divergencias.push({
          conta_id: String(cRec.id),
          conta_codigo: cCodigo,
          conta_nome: cNome,
          item_id: String(itemRec.id),
          item_codigo: iCodigo,
          item_nome: iNome,
          item_tipo: tipoItemResolvido,
        })
      }
    }

    var secao1Total = secao1Divergencias.length
    console.log(
      '[diagnostico_integridade] Seção 1 concluída: ' +
        secao1Total +
        ' conta(s) com código divergente do item.',
    )
    for (var s1Idx = 0; s1Idx < secao1Divergencias.length; s1Idx++) {
      var d1 = secao1Divergencias[s1Idx]
      console.log(
        '[diagnostico_integridade] Seção 1 divergência: conta_id=' +
          d1.conta_id +
          ' conta_codigo=' +
          d1.conta_codigo +
          ' conta_nome="' +
          d1.conta_nome +
          '" item_id=' +
          d1.item_id +
          ' item_codigo=' +
          d1.item_codigo +
          ' item_nome="' +
          d1.item_nome +
          '"',
      )
    }

    // -------------------------------------------------------------------------
    // SEÇÃO 2 — DIVERGÊNCIA DE ESPELHO
    // Listar toda conta N4 cujo comportamento_item exige item (ex.: insumo_estoque,
    // produto_venda, produto_preparado) e que esteja com origem_tipo OU origem_id vazio,
    // agrupada por comportamento_item.
    // -------------------------------------------------------------------------
    console.log('[diagnostico_integridade] Executando Seção 2 (Divergência de Espelho)...')
    var secao2PorComportamento = {
      insumo_estoque: [],
      produto_venda: [],
      produto_preparado: [],
    }
    var secao2Total = 0

    for (var idC2 in contasMap) {
      var cRec2 = contasMap[idC2]
      var cNivel2 = Number(cRec2.get ? cRec2.get('nivel') : cRec2.nivel) || 0
      if (cNivel2 !== 4) continue

      var comp = String(
        (cRec2.getString
          ? cRec2.getString('comportamento_item')
          : cRec2.get('comportamento_item')) || '',
      )
        .trim()
        .toLowerCase()

      if (comp === 'insumo_estoque' || comp === 'produto_venda' || comp === 'produto_preparado') {
        var oTipo2 = String(
          (cRec2.getString ? cRec2.getString('origem_tipo') : cRec2.get('origem_tipo')) || '',
        ).trim()
        var oId2 = String(
          (cRec2.getString ? cRec2.getString('origem_id') : cRec2.get('origem_id')) || '',
        ).trim()

        if (!oTipo2 || !oId2) {
          secao2Total++
          if (!secao2PorComportamento[comp]) {
            secao2PorComportamento[comp] = []
          }
          secao2PorComportamento[comp].push({
            conta_id: String(cRec2.id),
            conta_codigo: Number(cRec2.get ? cRec2.get('codigo') : cRec2.codigo) || 0,
            conta_nome: String(
              (cRec2.getString ? cRec2.getString('nome') : cRec2.get('nome')) || '',
            ).trim(),
            comportamento_item: comp,
            origem_tipo: oTipo2 || null,
            origem_id: oId2 || null,
          })
        }
      }
    }

    console.log(
      '[diagnostico_integridade] Seção 2 concluída: ' +
        secao2Total +
        ' conta(s) N4 com comportamento exigindo item mas sem espelho.',
    )

    // -------------------------------------------------------------------------
    // SEÇÃO 3 — LANÇAMENTOS ÓRFÃOS
    // Contar lançamentos com validado=true cuja conta pertence a grupo de insumos
    // e com sku E produto vazios, agrupados por código da conta.
    // -------------------------------------------------------------------------
    console.log('[diagnostico_integridade] Executando Seção 3 (Lançamentos Órfãos)...')
    var secao3Total = 0
    var secao3Agrupamento = {} // conta_codigo -> { conta_codigo, conta_nome, conta_id, total }

    // Busca todos os lançamentos validados sem sku nem produto
    var perPageLanc = 500
    var pageLanc = 1

    while (true) {
      var batchLanc = []
      try {
        batchLanc = $app.findRecordsByFilter(
          'lancamentos',
          "validado = true && sku = '' && produto = ''",
          'created',
          perPageLanc,
          (pageLanc - 1) * perPageLanc,
        )
      } catch (errL) {
        console.error(
          '[diagnostico_integridade] Erro ao buscar lançamentos validados sem vínculo:',
          errL,
        )
        return e.json(500, { sucesso: false, erro: 'Erro ao consultar lançamentos órfãos.' })
      }

      if (!batchLanc || batchLanc.length === 0) break

      for (var lIdx = 0; lIdx < batchLanc.length; lIdx++) {
        var lRec = batchLanc[lIdx]
        var lContaId = String(
          (lRec.getString ? lRec.getString('conta') : lRec.get('conta')) || '',
        ).trim()

        if (!lContaId) continue

        if (pertenceGrupoInsumos(lContaId)) {
          secao3Total++
          var contaRecLanc = contasMap[lContaId]
          var codConta = contaRecLanc
            ? Number(contaRecLanc.get ? contaRecLanc.get('codigo') : contaRecLanc.codigo) || 0
            : 0
          var nomeConta = contaRecLanc
            ? String(
                (contaRecLanc.getString
                  ? contaRecLanc.getString('nome')
                  : contaRecLanc.get('nome')) || '',
              ).trim()
            : 'Conta não localizada'

          var keyGrp = String(codConta || lContaId)
          if (!secao3Agrupamento[keyGrp]) {
            secao3Agrupamento[keyGrp] = {
              conta_id: lContaId,
              conta_codigo: codConta,
              conta_nome: nomeConta,
              total_lancamentos: 0,
            }
          }
          secao3Agrupamento[keyGrp].total_lancamentos++
        }
      }

      if (batchLanc.length < perPageLanc) break
      pageLanc++
    }

    var secao3ListaAgrupada = []
    for (var kGrp in secao3Agrupamento) {
      secao3ListaAgrupada.push(secao3Agrupamento[kGrp])
    }
    secao3ListaAgrupada.sort((a, b) => b.total_lancamentos - a.total_lancamentos)

    console.log(
      '[diagnostico_integridade] Seção 3 concluída: ' +
        secao3Total +
        ' lançamento(s) órfão(s) em ' +
        secao3ListaAgrupada.length +
        ' conta(s).',
    )
    for (var s3Idx = 0; s3Idx < secao3ListaAgrupada.length; s3Idx++) {
      var g3 = secao3ListaAgrupada[s3Idx]
      console.log(
        '[diagnostico_integridade] Seção 3 agrupamento: conta_codigo=' +
          g3.conta_codigo +
          ' conta_nome="' +
          g3.conta_nome +
          '" total_lancamentos=' +
          g3.total_lancamentos,
      )
    }

    // -------------------------------------------------------------------------
    // SEÇÃO 4 — FALHA DE ESTOQUE
    // Contar lançamentos com validado=true e (sku OU produto preenchido) que
    // NÃO têm registro em movimentacoes_estoque com origem='nfe' e documento = id do lançamento,
    // agrupados por filial (resolver o nome da filial pela relation, com fallback para o valor cru).
    // -------------------------------------------------------------------------
    console.log('[diagnostico_integridade] Executando Seção 4 (Falha de Estoque)...')
    var secao4Total = 0
    var secao4PorFilial = {} // filial_nome_ou_id -> { filial_id, filial_nome, total }

    var perPageVinc = 500
    var pageVinc = 1

    while (true) {
      var batchVinc = []
      try {
        batchVinc = $app.findRecordsByFilter(
          'lancamentos',
          "validado = true && (sku != '' || produto != '')",
          'created',
          perPageVinc,
          (pageVinc - 1) * perPageVinc,
        )
      } catch (errV) {
        console.error(
          '[diagnostico_integridade] Erro ao buscar lançamentos vinculados validados:',
          errV,
        )
        return e.json(500, { sucesso: false, erro: 'Erro ao consultar lançamentos para estoque.' })
      }

      if (!batchVinc || batchVinc.length === 0) break

      for (var vIdx = 0; vIdx < batchVinc.length; vIdx++) {
        var lVinc = batchVinc[vIdx]
        var lId = String(lVinc.id)

        var temMov = false
        try {
          var movs = $app.findRecordsByFilter(
            'movimentacoes_estoque',
            'origem = "nfe" && documento = {:docId}',
            '',
            1,
            0,
            { docId: lId },
          )
          if (movs && movs.length > 0) {
            temMov = true
          }
        } catch (errMov) {
          console.warn(
            '[diagnostico_integridade] Aviso ao checar movimentacao para lancamento ' + lId + ':',
            errMov,
          )
        }

        if (!temMov) {
          secao4Total++
          var fRaw = String(
            (lVinc.getString ? lVinc.getString('filial') : lVinc.get('filial')) || '',
          ).trim()
          var fNome = filiaisMap[fRaw] || fRaw || 'Sem Filial'

          var fKey = fNome || fRaw
          if (!secao4PorFilial[fKey]) {
            secao4PorFilial[fKey] = {
              filial_id: fRaw,
              filial_nome: fNome,
              total_lancamentos_sem_estoque: 0,
            }
          }
          secao4PorFilial[fKey].total_lancamentos_sem_estoque++
        }
      }

      if (batchVinc.length < perPageVinc) break
      pageVinc++
    }

    var secao4ListaAgrupada = []
    for (var kFil in secao4PorFilial) {
      secao4ListaAgrupada.push(secao4PorFilial[kFil])
    }
    secao4ListaAgrupada.sort(
      (a, b) => b.total_lancamentos_sem_estoque - a.total_lancamentos_sem_estoque,
    )

    console.log(
      '[diagnostico_integridade] Seção 4 concluída: ' +
        secao4Total +
        ' lançamento(s) sem movimentação de estoque NFE em ' +
        secao4ListaAgrupada.length +
        ' filial(is).',
    )
    for (var s4Idx = 0; s4Idx < secao4ListaAgrupada.length; s4Idx++) {
      var g4 = secao4ListaAgrupada[s4Idx]
      console.log(
        '[diagnostico_integridade] Seção 4 agrupamento: filial="' +
          g4.filial_nome +
          '" total_sem_estoque=' +
          g4.total_lancamentos_sem_estoque,
      )
    }

    // -------------------------------------------------------------------------
    // SEÇÃO 5 — CUSTO ZERO / CADASTRO INCOMPLETO
    // Contar itens ativos (skus e produtos) com controle de estoque habilitado
    // (campo conta_estoque = true) cujo custo é zero OU fator_conversao_compra é zero
    // OU unidade_contagem está vazia, agrupados pelo código da conta a que pertencem
    // (plano_conta_pai -> plano_contas_itens.codigo).
    // -------------------------------------------------------------------------
    console.log(
      '[diagnostico_integridade] Executando Seção 5 (Custo Zero e Cadastro Incompleto)...',
    )
    var secao5Total = 0
    var secao5Agrupamento = {} // conta_codigo -> { conta_codigo, conta_nome, conta_id, total, itens: [] }

    function registrarItemIncompleto(
      itemTipo,
      itemId,
      itemCodigo,
      itemNome,
      planoPaiId,
      motivoArray,
    ) {
      secao5Total++
      var cRecPai = planoPaiId ? contasMap[planoPaiId] : null
      var codPai = cRecPai ? Number(cRecPai.get ? cRecPai.get('codigo') : cRecPai.codigo) || 0 : 0
      var nomePai = cRecPai
        ? String((cRecPai.getString ? cRecPai.getString('nome') : cRecPai.get('nome')) || '').trim()
        : 'Sem conta vinculada'

      var keyConta = String(codPai || planoPaiId || 'sem_conta')
      if (!secao5Agrupamento[keyConta]) {
        secao5Agrupamento[keyConta] = {
          conta_id: planoPaiId || null,
          conta_codigo: codPai,
          conta_nome: nomePai,
          total_itens_incompletos: 0,
        }
      }
      secao5Agrupamento[keyConta].total_itens_incompletos++
    }

    // 5.a) Analisar SKUs ativos com conta_estoque = true
    var perPageSkus = 500
    var pageSkus = 1

    while (true) {
      var batchSkus = []
      try {
        batchSkus = $app.findRecordsByFilter(
          'skus',
          'ativo = true && conta_estoque = true',
          'codigo',
          perPageSkus,
          (pageSkus - 1) * perPageSkus,
        )
      } catch (errSk) {
        console.error('[diagnostico_integridade] Erro ao buscar SKUs com estoque:', errSk)
        return e.json(500, { sucesso: false, erro: 'Erro ao consultar SKUs.' })
      }

      if (!batchSkus || batchSkus.length === 0) break

      for (var sIdx = 0; sIdx < batchSkus.length; sIdx++) {
        var sRec = batchSkus[sIdx]
        var sCusto = Number(sRec.get ? sRec.get('custo') : sRec.custo) || 0
        var sFator =
          Number(sRec.get ? sRec.get('fator_conversao_compra') : sRec.fator_conversao_compra) || 0
        var sUnid = String(
          (sRec.getString ? sRec.getString('unidade_contagem') : sRec.get('unidade_contagem')) ||
            '',
        ).trim()

        var pendenciasSku = []
        if (sCusto <= 0) pendenciasSku.push('custo zero')
        if (sFator <= 0) pendenciasSku.push('fator conversão compra zero')
        if (!sUnid) pendenciasSku.push('unidade de contagem vazia')

        if (pendenciasSku.length > 0) {
          var sIdStr = String(sRec.id)
          var sCod = Number(sRec.get ? sRec.get('codigo') : sRec.codigo) || 0
          var sNome = String(
            (sRec.getString ? sRec.getString('item') : sRec.get('item')) || '',
          ).trim()
          var sPaiId = String(
            (sRec.getString ? sRec.getString('plano_conta_pai') : sRec.get('plano_conta_pai')) ||
              '',
          ).trim()

          registrarItemIncompleto('sku', sIdStr, sCod, sNome, sPaiId, pendenciasSku)
        }
      }

      if (batchSkus.length < perPageSkus) break
      pageSkus++
    }

    // 5.b) Analisar Produtos ativos com conta_estoque = true
    var perPageProds = 500
    var pageProds = 1

    while (true) {
      var batchProds = []
      try {
        batchProds = $app.findRecordsByFilter(
          'produtos',
          'ativo = true && conta_estoque = true',
          'codigo',
          perPageProds,
          (pageProds - 1) * perPageProds,
        )
      } catch (errPr) {
        console.error('[diagnostico_integridade] Erro ao buscar Produtos com estoque:', errPr)
        return e.json(500, { sucesso: false, erro: 'Erro ao consultar produtos.' })
      }

      if (!batchProds || batchProds.length === 0) break

      for (var pIdx = 0; pIdx < batchProds.length; pIdx++) {
        var pRec = batchProds[pIdx]
        var pCustoCompra = Number(pRec.get ? pRec.get('custo_compra') : pRec.custo_compra) || 0
        var pCustoMedio = Number(pRec.get ? pRec.get('custo_medio') : pRec.custo_medio) || 0
        var pCustoEfetivo = pCustoMedio > 0 ? pCustoMedio : pCustoCompra

        // Produtos utilizam unidade_compra como referência de unidade
        var pUnidCompra = String(
          (pRec.getString ? pRec.getString('unidade_compra') : pRec.get('unidade_compra')) || '',
        ).trim()

        var pendenciasProd = []
        if (pCustoEfetivo <= 0) pendenciasProd.push('custo zero')
        if (!pUnidCompra) pendenciasProd.push('unidade vazia')

        if (pendenciasProd.length > 0) {
          var pIdStr = String(pRec.id)
          var pCod = Number(pRec.get ? pRec.get('codigo') : pRec.codigo) || 0
          var pNome = String(
            (pRec.getString ? pRec.getString('nome') : pRec.get('nome')) || '',
          ).trim()
          var pPaiId = String(
            (pRec.getString ? pRec.getString('plano_conta_pai') : pRec.get('plano_conta_pai')) ||
              '',
          ).trim()

          registrarItemIncompleto('produto', pIdStr, pCod, pNome, pPaiId, pendenciasProd)
        }
      }

      if (batchProds.length < perPageProds) break
      pageProds++
    }

    var secao5ListaAgrupada = []
    for (var kPai in secao5Agrupamento) {
      secao5ListaAgrupada.push(secao5Agrupamento[kPai])
    }
    secao5ListaAgrupada.sort((a, b) => b.total_itens_incompletos - a.total_itens_incompletos)

    console.log(
      '[diagnostico_integridade] Seção 5 concluída: ' +
        secao5Total +
        ' item(ns) com custo zero ou cadastro incompleto em ' +
        secao5ListaAgrupada.length +
        ' conta(s).',
    )
    for (var s5Idx = 0; s5Idx < secao5ListaAgrupada.length; s5Idx++) {
      var g5 = secao5ListaAgrupada[s5Idx]
      console.log(
        '[diagnostico_integridade] Seção 5 agrupamento: conta_codigo=' +
          g5.conta_codigo +
          ' conta_nome="' +
          g5.conta_nome +
          '" total_itens=' +
          g5.total_itens_incompletos,
      )
    }

    // -------------------------------------------------------------------------
    // RESUMO FINAL EM LOG E RETORNO HTTP
    // Linha final de log com os cinco totais estritamente formatada.
    // -------------------------------------------------------------------------
    console.log(
      '[diagnostico_integridade] RESUMO_FINAL: codigo_divergente=' +
        secao1Total +
        ' espelho_vazio=' +
        secao2Total +
        ' lancamentos_orfaos=' +
        secao3Total +
        ' falha_estoque=' +
        secao4Total +
        ' custo_zero=' +
        secao5Total,
    )

    // Textos explicativos em português brasileiro legíveis por leigos
    var relatorioTexto = {
      secao_1:
        'A verificação de divergência de código compara as contas analíticas de nível 4 que possuem vínculo com itens cadastrados (insumos e produtos). ' +
        (secao1Total === 0
          ? 'Nenhuma conta apresenta código diferente do item vinculado, confirmando simetria contábil plena.'
          : 'Foram identificadas ' +
            secao1Total +
            ' conta(s) cujo código numérico difere do código do insumo ou produto correspondente. Isso pode gerar inconsistências em relatórios analíticos de compras e no plano de contas.'),
      secao_2:
        'Esta análise verifica as contas de nível 4 configuradas com comportamento que exige item de estoque ou de venda (como insumos estocáveis e produtos acabados), avaliando se o vínculo de espelho contábil está preenchido. ' +
        (secao2Total === 0
          ? 'Todas as contas com comportamento de item possuem origem e item devidamente vinculados.'
          : 'Existem ' +
            secao2Total +
            ' conta(s) cujo comportamento exige controle de item mas que ainda estão sem a identificação do item espelhado na base.'),
      secao_3:
        'Os lançamentos órfãos são despesas já validadas que pertencem a grupos de insumos (como CMV e suprimentos), mas que não possuem indicação de insumo (SKU) nem de produto. ' +
        (secao3Total === 0
          ? 'Não há lançamentos de insumos validados sem vínculo de item.'
          : 'Foram localizados ' +
            secao3Total +
            ' lançamento(s) de compras validados sem item associado. Esses registros influenciam o financeiro mas não alimentam o cálculo de custo médio nem o histórico de preços.'),
      secao_4:
        'A checagem de falha de estoque avalia os lançamentos de compras já validados e associados a um item que deveriam ter dado entrada automática no estoque (movimentação de origem NFE), mas ainda não possuem esse registro criado. ' +
        (secao4Total === 0
          ? 'Todos os lançamentos validados de compras possuem sua respectiva movimentação de entrada de estoque registrada.'
          : 'Foram encontrados ' +
            secao4Total +
            ' lançamento(s) validados com item informado mas sem a correspondente movimentação de entrada no estoque da filial.'),
      secao_5:
        'A checagem de custo e cadastro avalia os insumos e produtos ativos com controle de estoque que estão com custo zerado, sem fator de conversão de compra ou sem unidade de contagem definida. ' +
        (secao5Total === 0
          ? 'Todos os itens com controle de estoque ativo possuem custos e parâmetros de unidade devidamente configurados.'
          : 'Existem ' +
            secao5Total +
            ' item(ns) com parâmetros zerados ou incompletos. Esses itens exigem atenção para que a apuração do custo de mercadoria e a contagem física de estoque ocorram com precisão.'),
    }

    return e.json(200, {
      sucesso: true,
      timestamp: new Date().toISOString(),
      totais: {
        secao_1_codigo_divergente: secao1Total,
        secao_2_espelho_vazio: secao2Total,
        secao_3_lancamentos_orfaos: secao3Total,
        secao_4_falha_estoque: secao4Total,
        secao_5_custo_zero: secao5Total,
      },
      relatorio_explicativo: relatorioTexto,
      secao_1_divergencia_codigo: {
        total: secao1Total,
        descricao: relatorioTexto.secao_1,
        itens: secao1Divergencias,
      },
      secao_2_divergencia_espelho: {
        total: secao2Total,
        descricao: relatorioTexto.secao_2,
        agrupado_por_comportamento: secao2PorComportamento,
      },
      secao_3_lancamentos_orfaos: {
        total: secao3Total,
        descricao: relatorioTexto.secao_3,
        agrupado_por_conta: secao3ListaAgrupada,
      },
      secao_4_falha_estoque: {
        total: secao4Total,
        descricao: relatorioTexto.secao_4,
        agrupado_por_filial: secao4ListaAgrupada,
      },
      secao_5_custo_zero: {
        total: secao5Total,
        descricao: relatorioTexto.secao_5,
        agrupado_por_conta: secao5ListaAgrupada,
      },
    })
  } catch (errFatal) {
    console.error(
      '[diagnostico_integridade] Erro fatal durante a execução do diagnóstico:',
      errFatal,
    )
    return e.json(500, {
      sucesso: false,
      erro: 'Erro interno ao processar diagnóstico de integridade.',
    })
  }
})
