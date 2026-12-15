// pocketbase/hooks/cadastros_plano_guard.js
//
// Cérbero — guard BEFORE create na coleção "skus" e "produtos" + espelho AFTER create.
//
// REGRA DE NEGÓCIO (Hades CAD-PLANO-CHAVE, mig 0295 — Fábio 22/10/2026):
// "TUDO começa no Plano. Nada é criado sem vínculo com o Plano de Contas.
//  Pelo código-chave do Plano de Contas fica direto, nada de ponte normalizadora."
//
// DADO um sku ou produto sendo criado via API/tela
// QUANDO o campo codigo não corresponder a uma conta ANALITICA N4 ATIVA
//       já existente em plano_contas_itens
// ENTÃO bloqueia (400): o item nasce ÓRFÃO do Plano — crie a conta N4 primeiro.
//
// Complementos determinísticos (mesma regra, lado bom):
// 1. plano_conta_pai vazio → preenchido automaticamente com a conta_pai da
//    conta N4 de mesmo código (o N3 do Plano — sem adivinhação por nome).
// 2. Espelho bidirecional automático — APENAS APÓS o item ser persistido
//    (onRecordAfterCreateSuccess): conta N4 sem origem_id recebe
//    origem_tipo/origem_id apontando pro item criado (insumo p/ skus,
//    produto p/ produtos). NUNCA no before-create: se a criação falhar na
//    validação depois do guard, um espelho com id morto ficaria órfão
//    (bug provado no teste E2E de 22/10).
// 3. Bloqueia criação se o espelho da conta aponta pra item EXISTENTE de
//    código DIFERENTE (cross-wiring) — resolve o vínculo antes. Id morto
//    (espelho apontando pra item que não existe) NÃO bloqueia: tratado no
//    after-create, que o substitui pelo vínculo correto.
//
// Escopo: SOMENTE caminho HTTP (onRecord*Request). Hooks internos que usam
// $app.save (migrações, ingest) não passam por aqui — automação não quebra.
// codigo imutável já é garantido por skus.js / produtos.js nos updates.
//
// Restrição JSVM Goja: NENHUMA função/variável top-level referenciada dentro
// dos callbacks — toda a lógica vive INLINE; e.next() em TODO caminho de sucesso.

onRecordCreateRequest((e) => {
  var codigoNum = Number(e.record.get('codigo') || 0)
  if (!codigoNum || isNaN(codigoNum)) {
    // Guards existentes (skus.js/produtos.js) já tratam codigo ausente/inválido.
    return e.next()
  }

  var conta = null
  try {
    conta = $app.findFirstRecordByData('plano_contas_itens', 'codigo', codigoNum)
  } catch (_) {
    conta = null
  }

  if (!conta) {
    throw new BadRequestError(
      'Código ' +
        codigoNum +
        ' não existe no Plano de Contas — crie a conta N4 (Analítica) primeiro. TUDO começa no Plano. Regra CAD-PLANO-CHAVE.',
    )
  }

  if (
    String(conta.get('tipo') || '') !== 'Analitica' ||
    Number(conta.get('nivel') || 0) !== 4 ||
    conta.get('ativo') === false
  ) {
    throw new BadRequestError(
      'Código ' +
        codigoNum +
        ' no Plano não é uma conta N4 Analítica ativa (é ' +
        String(conta.get('tipo') || '?') +
        ' N' +
        String(conta.get('nivel') || '?') +
        (conta.get('ativo') === false ? ' INATIVA' : '') +
        ') — o item precisa de conta própria de item. Regra CAD-PLANO-CHAVE.',
    )
  }

  // 1. Auto-vínculo do pai (N3) pelo código — determinístico, sem nome.
  if (!String(e.record.get('plano_conta_pai') || '')) {
    var paiId = String(conta.get('conta_pai') || '')
    if (paiId) {
      e.record.set('plano_conta_pai', paiId)
    }
  }

  // 3. Cross-wiring: espelho apontando pra item EXISTENTE de código diferente bloqueia.
  var origemId = String(conta.get('origem_id') || '')
  if (origemId) {
    var alvo = null
    try {
      alvo = $app.findRecordById('skus', origemId)
    } catch (_) {
      alvo = null
    }
    if (!alvo) {
      try {
        alvo = $app.findRecordById('produtos', origemId)
      } catch (_) {
        alvo = null
      }
    }
    if (alvo && Number(alvo.get('codigo') || 0) !== codigoNum) {
      throw new BadRequestError(
        'A conta ' +
          codigoNum +
          ' do Plano já tem espelho para outro item de código ' +
          String(alvo.get('codigo') || '?') +
          ' — resolva o vínculo antes de criar. Regra CAD-PLANO-CHAVE.',
      )
    }
  }

  return e.next()
}, 'skus')

onRecordAfterCreateSuccess((e) => {
  e.next() // after-success: precisa avançar a cadeia, senão o handler nem roda
  var codigoNum = Number(e.record.get('codigo') || 0)
  if (!codigoNum || isNaN(codigoNum)) {
    return
  }
  try {
    var conta = $app.findFirstRecordByData('plano_contas_itens', 'codigo', codigoNum)
    if (!conta) {
      return
    }
    var origemId = String(conta.get('origem_id') || '')
    // Espelho vivo apontando pra outro item de mesmo código = identidade (sku×produto) — preserva.
    // Espelho morto ou vazio = cria/substitui apontando pro item recém-criado.
    var alvo = null
    if (origemId) {
      try {
        alvo = $app.findRecordById('skus', origemId)
      } catch (_) {
        alvo = null
      }
      if (!alvo) {
        try {
          alvo = $app.findRecordById('produtos', origemId)
        } catch (_) {
          alvo = null
        }
      }
    }
    if (!alvo) {
      conta.set('origem_tipo', 'insumo')
      conta.set('origem_id', String(e.record.id || ''))
      $app.save(conta)
    }
  } catch (errEspelho) {
    console.error(
      '[cadastros_plano_guard] falha ao criar espelho da conta ' + codigoNum + ': ' + errEspelho,
    )
  }
}, 'skus')

onRecordCreateRequest((e) => {
  var codigoNum = Number(e.record.get('codigo') || 0)
  if (!codigoNum || isNaN(codigoNum)) {
    return e.next()
  }

  var conta = null
  try {
    conta = $app.findFirstRecordByData('plano_contas_itens', 'codigo', codigoNum)
  } catch (_) {
    conta = null
  }

  if (!conta) {
    throw new BadRequestError(
      'Código ' +
        codigoNum +
        ' não existe no Plano de Contas — crie a conta N4 (Analítica) primeiro. TUDO começa no Plano. Regra CAD-PLANO-CHAVE.',
    )
  }

  if (
    String(conta.get('tipo') || '') !== 'Analitica' ||
    Number(conta.get('nivel') || 0) !== 4 ||
    conta.get('ativo') === false
  ) {
    throw new BadRequestError(
      'Código ' +
        codigoNum +
        ' no Plano não é uma conta N4 Analítica ativa (é ' +
        String(conta.get('tipo') || '?') +
        ' N' +
        String(conta.get('nivel') || '?') +
        (conta.get('ativo') === false ? ' INATIVA' : '') +
        ') — o item precisa de conta própria de item. Regra CAD-PLANO-CHAVE.',
    )
  }

  if (!String(e.record.get('plano_conta_pai') || '')) {
    var paiId = String(conta.get('conta_pai') || '')
    if (paiId) {
      e.record.set('plano_conta_pai', paiId)
    }
  }

  var origemId = String(conta.get('origem_id') || '')
  if (origemId) {
    var alvo = null
    try {
      alvo = $app.findRecordById('produtos', origemId)
    } catch (_) {
      alvo = null
    }
    if (!alvo) {
      try {
        alvo = $app.findRecordById('skus', origemId)
      } catch (_) {
        alvo = null
      }
    }
    if (alvo && Number(alvo.get('codigo') || 0) !== codigoNum) {
      throw new BadRequestError(
        'A conta ' +
          codigoNum +
          ' do Plano já tem espelho para outro item de código ' +
          String(alvo.get('codigo') || '?') +
          ' — resolva o vínculo antes de criar. Regra CAD-PLANO-CHAVE.',
      )
    }
  }

  return e.next()
}, 'produtos')

onRecordAfterCreateSuccess((e) => {
  e.next() // after-success: precisa avançar a cadeia, senão o handler nem roda
  var codigoNum = Number(e.record.get('codigo') || 0)
  if (!codigoNum || isNaN(codigoNum)) {
    return
  }
  try {
    var conta = $app.findFirstRecordByData('plano_contas_itens', 'codigo', codigoNum)
    if (!conta) {
      return
    }
    var origemId = String(conta.get('origem_id') || '')
    var alvo = null
    if (origemId) {
      try {
        alvo = $app.findRecordById('produtos', origemId)
      } catch (_) {
        alvo = null
      }
      if (!alvo) {
        try {
          alvo = $app.findRecordById('skus', origemId)
        } catch (_) {
          alvo = null
        }
      }
    }
    if (!alvo) {
      conta.set('origem_tipo', 'produto')
      conta.set('origem_id', String(e.record.id || ''))
      $app.save(conta)
    }
  } catch (errEspelho) {
    console.error(
      '[cadastros_plano_guard] falha ao criar espelho da conta ' + codigoNum + ': ' + errEspelho,
    )
  }
}, 'produtos')

// =============================================================================
// REVERSE GUARD: plano_contas_itens -> skus / produtos
// STEP 1 & 2: Quando uma conta N4 analítica é criada ou atualizada com espelho
// que exige item e com origem_id preenchido, rejeitar se o código do item for
// diferente do código da conta, exceto se allow_code_mismatch for true no payload.
// =============================================================================

onRecordCreateRequest((e) => {
  try {
    var nivel = Number(e.record.get('nivel') || 0)
    var tipo = String(
      (e.record.getString ? e.record.getString('tipo') : e.record.get('tipo')) || '',
    ).trim()

    if (nivel !== 4 || tipo !== 'Analitica') {
      return e.next()
    }

    var origemId = String(
      (e.record.getString ? e.record.getString('origem_id') : e.record.get('origem_id')) || '',
    ).trim()
    if (!origemId) {
      return e.next()
    }

    var comportamento = String(
      (e.record.getString
        ? e.record.getString('comportamento_item')
        : e.record.get('comportamento_item')) || '',
    ).trim()
    var origemTipo = String(
      (e.record.getString ? e.record.getString('origem_tipo') : e.record.get('origem_tipo')) || '',
    ).trim()

    var requiresItem = false
    if (
      comportamento === 'insumo_estoque' ||
      comportamento === 'produto_venda' ||
      comportamento === 'produto_preparado'
    ) {
      requiresItem = true
    } else if (!comportamento && (origemTipo === 'insumo' || origemTipo === 'produto')) {
      requiresItem = true
    } else if (comportamento === 'sem_item') {
      requiresItem = false
    }

    if (!requiresItem) {
      return e.next()
    }

    var alvo = null
    if (origemTipo === 'insumo') {
      try {
        alvo = $app.findRecordById('skus', origemId)
      } catch (_) {
        alvo = null
      }
    } else if (origemTipo === 'produto') {
      try {
        alvo = $app.findRecordById('produtos', origemId)
      } catch (_) {
        alvo = null
      }
    } else {
      try {
        alvo = $app.findRecordById('skus', origemId)
      } catch (_) {
        alvo = null
      }
      if (!alvo) {
        try {
          alvo = $app.findRecordById('produtos', origemId)
        } catch (_) {
          alvo = null
        }
      }
    }

    if (!alvo) {
      return e.next()
    }

    var itemCodigo = Number(alvo.get('codigo') || 0)
    var contaCodigo = Number(e.record.get('codigo') || 0)

    if (itemCodigo && contaCodigo && itemCodigo !== contaCodigo) {
      var reqInfo = null
      try {
        reqInfo = e.requestInfo ? e.requestInfo() : null
      } catch (_) {
        reqInfo = null
      }
      var body = reqInfo && reqInfo.body ? reqInfo.body : {}
      var allowMismatch = false
      if (
        body &&
        (body.allow_code_mismatch === true ||
          body.allow_code_mismatch === 'true' ||
          body.allow_code_mismatch === 1 ||
          body.allow_code_mismatch === '1')
      ) {
        allowMismatch = true
      }
      try {
        if (e.record.get('allow_code_mismatch') === true) {
          allowMismatch = true
        }
      } catch (_) {}

      var contaId = String(e.record.id || '')

      if (allowMismatch) {
        console.log(
          '[guard_codigo_espelho] divergencia_autorizada conta_id=' +
            contaId +
            ' conta_codigo=' +
            contaCodigo +
            ' item_codigo=' +
            itemCodigo,
        )
        return e.next()
      }

      throw new BadRequestError('O código da conta deve ser igual ao código do item vinculado.')
    }
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    console.error('[cadastros_plano_guard plano_contas_itens create error]', err)
    // RELANÇA o erro original: engolir aqui transformava mensagens reais de
    // validação (ex. "Classifique o galho da conta antes de salvar") num 500
    // genérico no cliente. Preserva 400 BadRequestError e demais erros.
    throw err
  }

  return e.next()
}, 'plano_contas_itens')

onRecordUpdateRequest((e) => {
  try {
    var nivel = Number(e.record.get('nivel') || 0)
    var tipo = String(
      (e.record.getString ? e.record.getString('tipo') : e.record.get('tipo')) || '',
    ).trim()

    if (nivel !== 4 || tipo !== 'Analitica') {
      return e.next()
    }

    var origemId = String(
      (e.record.getString ? e.record.getString('origem_id') : e.record.get('origem_id')) || '',
    ).trim()
    if (!origemId) {
      return e.next()
    }

    var comportamento = String(
      (e.record.getString
        ? e.record.getString('comportamento_item')
        : e.record.get('comportamento_item')) || '',
    ).trim()
    var origemTipo = String(
      (e.record.getString ? e.record.getString('origem_tipo') : e.record.get('origem_tipo')) || '',
    ).trim()

    var requiresItem = false
    if (
      comportamento === 'insumo_estoque' ||
      comportamento === 'produto_venda' ||
      comportamento === 'produto_preparado'
    ) {
      requiresItem = true
    } else if (!comportamento && (origemTipo === 'insumo' || origemTipo === 'produto')) {
      requiresItem = true
    } else if (comportamento === 'sem_item') {
      requiresItem = false
    }

    if (!requiresItem) {
      return e.next()
    }

    var alvo = null
    if (origemTipo === 'insumo') {
      try {
        alvo = $app.findRecordById('skus', origemId)
      } catch (_) {
        alvo = null
      }
    } else if (origemTipo === 'produto') {
      try {
        alvo = $app.findRecordById('produtos', origemId)
      } catch (_) {
        alvo = null
      }
    } else {
      try {
        alvo = $app.findRecordById('skus', origemId)
      } catch (_) {
        alvo = null
      }
      if (!alvo) {
        try {
          alvo = $app.findRecordById('produtos', origemId)
        } catch (_) {
          alvo = null
        }
      }
    }

    if (!alvo) {
      return e.next()
    }

    var itemCodigo = Number(alvo.get('codigo') || 0)
    var contaCodigo = Number(e.record.get('codigo') || 0)

    if (itemCodigo && contaCodigo && itemCodigo !== contaCodigo) {
      var reqInfo = null
      try {
        reqInfo = e.requestInfo ? e.requestInfo() : null
      } catch (_) {
        reqInfo = null
      }
      var body = reqInfo && reqInfo.body ? reqInfo.body : {}
      var allowMismatch = false
      if (
        body &&
        (body.allow_code_mismatch === true ||
          body.allow_code_mismatch === 'true' ||
          body.allow_code_mismatch === 1 ||
          body.allow_code_mismatch === '1')
      ) {
        allowMismatch = true
      }
      try {
        if (e.record.get('allow_code_mismatch') === true) {
          allowMismatch = true
        }
      } catch (_) {}

      var contaId = String(e.record.id || '')

      if (allowMismatch) {
        console.log(
          '[guard_codigo_espelho] divergencia_autorizada conta_id=' +
            contaId +
            ' conta_codigo=' +
            contaCodigo +
            ' item_codigo=' +
            itemCodigo,
        )
        return e.next()
      }

      throw new BadRequestError('O código da conta deve ser igual ao código do item vinculado.')
    }
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    console.error('[cadastros_plano_guard plano_contas_itens update error]', err)
    // RELANÇA o erro original (mesma correção do create): sem isso a validação
    // "Classifique o galho da conta antes de salvar" virava 500 genérico.
    throw err
  }

  return e.next()
}, 'plano_contas_itens')

// =============================================================================
// CLASSIFICAÇÃO N4 (galho + bools): valida create e update somente para nivel 4.
// - galho = conta_contabil → destinado_venda, participa_ft, controla_estoque = false
// - galho = insumo → destinado_venda = false
// - galho = produto → sem restrição
// - N4 analítica com origem_tipo ≠ manual sem galho → 400
// Lógica inline (JSVM: sem referências a funções top-level dentro de callbacks).
// =============================================================================

onRecordCreateRequest((e) => {
  if (Number(e.record.get('nivel') || 0) !== 4) {
    return e.next()
  }
  var galhoCls = String(e.record.get('galho') || '').trim()
  var tipoCls = String(e.record.get('tipo') || '').trim()
  var origemTipoCls = String(e.record.get('origem_tipo') || '').trim()
  if (!galhoCls && tipoCls === 'Analitica' && origemTipoCls !== 'manual') {
    throw new BadRequestError('Classifique o galho da conta antes de salvar')
  }
  if (galhoCls === 'conta_contabil') {
    e.record.set('destinado_venda', false)
    e.record.set('participa_ft', false)
    e.record.set('controla_estoque', false)
  } else if (galhoCls === 'insumo') {
    e.record.set('destinado_venda', false)
  }

  return e.next()
}, 'plano_contas_itens')

onRecordUpdateRequest((e) => {
  if (Number(e.record.get('nivel') || 0) !== 4) {
    return e.next()
  }
  var galhoCls = String(e.record.get('galho') || '').trim()
  var tipoCls = String(e.record.get('tipo') || '').trim()
  var origemTipoCls = String(e.record.get('origem_tipo') || '').trim()
  if (!galhoCls && tipoCls === 'Analitica' && origemTipoCls !== 'manual') {
    throw new BadRequestError('Classifique o galho da conta antes de salvar')
  }
  if (galhoCls === 'conta_contabil') {
    e.record.set('destinado_venda', false)
    e.record.set('participa_ft', false)
    e.record.set('controla_estoque', false)
  } else if (galhoCls === 'insumo') {
    e.record.set('destinado_venda', false)
  }

  return e.next()
}, 'plano_contas_itens')
