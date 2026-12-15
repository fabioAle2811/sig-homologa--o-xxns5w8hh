// pocketbase/hooks/lancamentos_bloqueio_n1_n2.js
//
// Hook BEFORE create e BEFORE update na coleção "lancamentos"
//
// REGRA DE NEGÓCIO:
// Uma conta do plano de contas é "totalizadora" quando possui FILHOS ATIVOS,
// independentemente do nível. Conta totalizadora NÃO pode receber valores em lançamentos.
// Conta sem filhos ativos (folha) PODE receber valores, mesmo sendo nível 3.
// Contas N4 nunca têm filhos, então sempre passam.
//
// RESOLUÇÃO AUTOMÁTICA (correção do diagnóstico):
// Quando o payload chega com uma conta TOTALIZADORA, o hook NÃO rejeita mais a
// requisição: resolve automaticamente para a primeira FILHA ANALÍTICA ativa
// (conta sem filhos ativos, preferindo a de nível mais alto e menor código) e
// grava essa filha no lançamento. Só retorna erro quando nenhuma filha analítica
// existe (ex.: totalizadora sem filhas ativas).
//
// Restrição JSVM Goja:
// - Toda a lógica vive dentro do escopo de cada callback registrado.
// - Nenhuma variável ou função auxiliar definida no nível superior pode ser referenciada
//   dentro dos callbacks de evento (evita armadilhas de escopo do JSVM).

onRecordCreateRequest((e) => {
  var rawConta = e.record.get('conta')
  var contaId = typeof rawConta === 'string' ? rawConta.trim() : ''

  // Se a conta não for informada no registro, não bloqueia se o campo estiver vazio
  // (validação de obrigatoriedade do campo conta é de responsabilidade da collection/schema)
  if (!contaId) {
    return e.next()
  }

  var contaRecord = null
  try {
    contaRecord = $app.findRecordById('plano_contas_itens', contaId)
  } catch (_) {
    contaRecord = null
  }

  if (!contaRecord) {
    throw new BadRequestError('Conta informada não foi encontrada no plano de contas.')
  }

  var resolvedId = contaRecord.id

  // Conta filhos ativos em plano_contas_itens cujo campo conta_pai seja igual ao id da conta e ativo = true
  var activeChildrenCount = 0
  try {
    var safeId = String(resolvedId).replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    var filterExpr = 'conta_pai = "' + safeId + '" && ativo = true'
    if (typeof $app.countRecords === 'function') {
      activeChildrenCount = Number($app.countRecords('plano_contas_itens', filterExpr) || 0)
    } else {
      var records = $app.findRecordsByFilter('plano_contas_itens', filterExpr, '', 1, 0)
      activeChildrenCount = records ? records.length : 0
    }
  } catch (countErr) {
    // Tratamento seguro: fallback para findRecordsByFilter ou log defensivo
    try {
      var fallbackRecords = $app.findRecordsByFilter(
        'plano_contas_itens',
        'conta_pai = {:parentId} && ativo = true',
        '',
        1,
        0,
        { parentId: resolvedId },
      )
      activeChildrenCount = fallbackRecords ? fallbackRecords.length : 0
    } catch (fallbackErr) {
      console.error(
        '[lancamentos_bloqueio] Erro ao contar subcontas ativas:',
        countErr,
        fallbackErr,
      )
      activeChildrenCount = 0
    }
  }

  if (activeChildrenCount > 0) {
    // RESOLUÇÃO: totalizadora → primeira filha analítica ativa (grava no lugar).
    var filha = null
    try {
      var filhas = $app.findRecordsByFilter(
        'plano_contas_itens',
        'conta_pai = "' +
          String(resolvedId).replace(/\\/g, '\\\\').replace(/"/g, '\\"') +
          '" && ativo = true',
        '',
        50,
        0,
      )
      // Escolhe a filha analítica (sem filhos ativos próprios); prefere nível maior, depois menor código.
      var melhor = null
      var melhorNivel = -1
      var melhorCodigo = ''
      var filhosDaFilhaCount = 0
      for (var i = 0; i < filhas.length; i++) {
        var candidata = filhas[i]
        var candId = candidata.id
        try {
          filhosDaFilhaCount = Number(
            $app.countRecords(
              'plano_contas_itens',
              'conta_pai = "' +
                String(candId).replace(/\\/g, '\\\\').replace(/"/g, '\\"') +
                '" && ativo = true',
            ) || 0,
          )
        } catch (_) {
          filhosDaFilhaCount = 0
        }
        if (filhosDaFilhaCount > 0) {
          continue
        }
        var candNivel = Number(candidata.get('nivel') || 0)
        var candCodigo = String(candidata.get('codigo') || '').trim()
        if (candNivel > melhorNivel || (candNivel === melhorNivel && candCodigo < melhorCodigo)) {
          melhor = candidata
          melhorNivel = candNivel
          melhorCodigo = candCodigo
        }
      }
      filha = melhor
    } catch (resolveErr) {
      console.error('[lancamentos_bloqueio] Erro ao resolver conta totalizadora:', resolveErr)
      filha = null
    }

    if (filha) {
      var filhaId = filha.id
      if (filhaId && filhaId !== resolvedId) {
        e.record.set('conta', filhaId)
        console.log(
          '[lancamentos_bloqueio] Conta totalizadora resolvida para filha analítica:',
          resolvedId,
          '→',
          filhaId,
        )
      }
    } else {
      throw new BadRequestError(
        'Conta totalizadora (possui subcontas ativas) não pode receber valores. Selecione uma conta analítica.',
      )
    }
  }

  return e.next()
}, 'lancamentos')

onRecordUpdateRequest((e) => {
  var rawConta = e.record.get('conta')
  var contaId = typeof rawConta === 'string' ? rawConta.trim() : ''

  // Se a conta não for informada ou não for alterada no update
  if (!contaId) {
    return e.next()
  }

  var contaRecord = null
  try {
    contaRecord = $app.findRecordById('plano_contas_itens', contaId)
  } catch (_) {
    contaRecord = null
  }

  if (!contaRecord) {
    throw new BadRequestError('Conta informada não foi encontrada no plano de contas.')
  }

  var resolvedId = contaRecord.id

  // Conta filhos ativos em plano_contas_itens cujo campo conta_pai seja igual ao id da conta e ativo = true
  var activeChildrenCount = 0
  try {
    var safeId = String(resolvedId).replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    var filterExpr = 'conta_pai = "' + safeId + '" && ativo = true'
    if (typeof $app.countRecords === 'function') {
      activeChildrenCount = Number($app.countRecords('plano_contas_itens', filterExpr) || 0)
    } else {
      var records = $app.findRecordsByFilter('plano_contas_itens', filterExpr, '', 1, 0)
      activeChildrenCount = records ? records.length : 0
    }
  } catch (countErr) {
    // Tratamento seguro: fallback para findRecordsByFilter ou log defensivo
    try {
      var fallbackRecords = $app.findRecordsByFilter(
        'plano_contas_itens',
        'conta_pai = {:parentId} && ativo = true',
        '',
        1,
        0,
        { parentId: resolvedId },
      )
      activeChildrenCount = fallbackRecords ? fallbackRecords.length : 0
    } catch (fallbackErr) {
      console.error(
        '[lancamentos_bloqueio] Erro ao contar subcontas ativas:',
        countErr,
        fallbackErr,
      )
      activeChildrenCount = 0
    }
  }

  if (activeChildrenCount > 0) {
    // RESOLUÇÃO: totalizadora → primeira filha analítica ativa (grava no lugar).
    var filha = null
    try {
      var filhas = $app.findRecordsByFilter(
        'plano_contas_itens',
        'conta_pai = "' +
          String(resolvedId).replace(/\\/g, '\\\\').replace(/"/g, '\\"') +
          '" && ativo = true',
        '',
        50,
        0,
      )
      // Escolhe a filha analítica (sem filhos ativos próprios); prefere nível maior, depois menor código.
      var melhor = null
      var melhorNivel = -1
      var melhorCodigo = ''
      var filhosDaFilhaCount = 0
      for (var i = 0; i < filhas.length; i++) {
        var candidata = filhas[i]
        var candId = candidata.id
        try {
          filhosDaFilhaCount = Number(
            $app.countRecords(
              'plano_contas_itens',
              'conta_pai = "' +
                String(candId).replace(/\\/g, '\\\\').replace(/"/g, '\\"') +
                '" && ativo = true',
            ) || 0,
          )
        } catch (_) {
          filhosDaFilhaCount = 0
        }
        if (filhosDaFilhaCount > 0) {
          continue
        }
        var candNivel = Number(candidata.get('nivel') || 0)
        var candCodigo = String(candidata.get('codigo') || '').trim()
        if (candNivel > melhorNivel || (candNivel === melhorNivel && candCodigo < melhorCodigo)) {
          melhor = candidata
          melhorNivel = candNivel
          melhorCodigo = candCodigo
        }
      }
      filha = melhor
    } catch (resolveErr) {
      console.error('[lancamentos_bloqueio] Erro ao resolver conta totalizadora:', resolveErr)
      filha = null
    }

    if (filha) {
      var filhaId = filha.id
      if (filhaId && filhaId !== resolvedId) {
        e.record.set('conta', filhaId)
        console.log(
          '[lancamentos_bloqueio] Conta totalizadora resolvida para filha analítica:',
          resolvedId,
          '→',
          filhaId,
        )
      }
    } else {
      throw new BadRequestError(
        'Conta totalizadora (possui subcontas ativas) não pode receber valores. Selecione uma conta analítica.',
      )
    }
  }

  return e.next()
}, 'lancamentos')
