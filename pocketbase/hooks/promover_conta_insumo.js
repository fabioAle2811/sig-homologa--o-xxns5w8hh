// Server-side route: POST /backend/v1/promover-conta-insumo
// Promove uma conta N4 analítica manual do plano de contas a Insumo (registro em skus),
// vinculando canonicamente sem duplicar o registro N4.
// Requer autenticação ($apis.requireAuth()).
//
// Parâmetros no body JSON:
// - contaId (string, obrigatório): ID do registro em plano_contas_itens
//
// Regras JSVM PocketBase:
// - Nada de escopo top-level referenciado dentro de callbacks de hook
// - Funções utilitárias DENTRO do callback
// - Mensagens de erro em português sem detalhes técnicos

// ============================================================================
// DESATIVADA EM 11/11/2026 — Regra do Tronco (E9, mig 0414).
//
// POR QUE ESTA ROTA MORREU: ela CRIAVA SKU COM CÓDIGO INVENTADO
// (`max+1` dentro da faixa do grupo), violando R3 (o código do item é o código
// da conta) e R1 (só o Plano cria item). Rodou 15 vezes: 15 SKUs com
// `plano_conta_pai` apontando para uma conta N4 — impressão digital exclusiva
// desta rota. Verificado em 11/11: o front NÃO chama esta rota em nenhum ponto
// (Cadastros.tsx, InsumoEditor.tsx, PlanoContas.tsx, services/*.ts).
//
// SUBSTITUTO: POST /backend/v1/plano/garantir-itens (idempotente, reconcilia
// por CÓDIGO) + a criação da conta no Plano, que é quem cria o item.
// O arquivo NÃO é deletado (padrão da casa: desligar com trilha).
// ============================================================================
routerAdd(
  'POST',
  '/backend/v1/promover-conta-insumo',
  (e) => {
    return e.json(410, {
      success: false,
      desativada: true,
      message:
        'Rota desativada pela Regra do Tronco: só o Plano Gerencial de Contas cria item, ' +
        'e o código do item é o código da conta. Crie a conta N4 no Plano — o item nasce junto. ' +
        'Para reconciliar vínculos existentes use POST /backend/v1/plano/garantir-itens.',
    })

    /* eslint-disable no-unreachable */
    var authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { success: false, message: 'Não autenticado.' })
    }

    var toStr = function (v) {
      if (v === null || v === undefined) return ''
      return String(v).trim()
    }

    var ERROR_MSG_VALIDACAO = 'Esta conta já está vinculada ou não pode ser promovida.'

    try {
      var body = e.requestInfo().body || {}
      var contaId = toStr(body.contaId)

      if (!contaId) {
        return e.json(400, {
          success: false,
          message: ERROR_MSG_VALIDACAO,
        })
      }

      // 1. Busca registro N4
      var contaRec = null
      try {
        contaRec = $app.findRecordById('plano_contas_itens', contaId)
      } catch (_) {
        return e.json(400, {
          success: false,
          message: ERROR_MSG_VALIDACAO,
        })
      }

      if (!contaRec) {
        return e.json(400, {
          success: false,
          message: ERROR_MSG_VALIDACAO,
        })
      }

      // Validações N4:
      // - nivel === 4
      // - tipo === 'Analitica'
      // - origem_tipo vazio
      // - origem_id vazio
      var nivel = contaRec.getInt ? contaRec.getInt('nivel') : Number(contaRec.get('nivel'))
      var tipo = toStr(contaRec.getString ? contaRec.getString('tipo') : contaRec.get('tipo'))
      var origemTipo = toStr(
        contaRec.getString ? contaRec.getString('origem_tipo') : contaRec.get('origem_tipo'),
      )
      var origemId = toStr(
        contaRec.getString ? contaRec.getString('origem_id') : contaRec.get('origem_id'),
      )

      if (nivel !== 4 || tipo !== 'Analitica' || origemTipo !== '' || origemId !== '') {
        return e.json(400, {
          success: false,
          message: ERROR_MSG_VALIDACAO,
        })
      }

      var nomeN4 = toStr(contaRec.getString ? contaRec.getString('nome') : contaRec.get('nome'))
      if (!nomeN4) {
        return e.json(400, {
          success: false,
          message: 'Esta conta possui nome inválido e não pode ser promovida.',
        })
      }

      // 2. Resolver dados do grupo pai da N4
      // A N4 tem conta_pai apontando para a N3, conta_pai_codigo, conta_pai_nome
      var n3Parent = null
      var contaPaiId = toStr(
        contaRec.getString ? contaRec.getString('conta_pai') : contaRec.get('conta_pai'),
      )

      if (contaPaiId) {
        try {
          n3Parent = $app.findRecordById('plano_contas_itens', contaPaiId)
        } catch (_) {
          n3Parent = null
        }
      }

      var codGrupo = 0
      var grupoNome = ''
      var codChave = 3000
      var chave = 'CUSTOS VARIAVEIS'

      if (n3Parent) {
        codGrupo = n3Parent.getInt ? n3Parent.getInt('codigo') : Number(n3Parent.get('codigo'))
        grupoNome = toStr(n3Parent.getString ? n3Parent.getString('nome') : n3Parent.get('nome'))
        var n3CodChave = n3Parent.getInt
          ? n3Parent.getInt('chave_contabil')
          : Number(n3Parent.get('chave_contabil'))
        if (n3CodChave) codChave = n3CodChave
        var n3ChaveNome = toStr(
          n3Parent.getString ? n3Parent.getString('chave_nome') : n3Parent.get('chave_nome'),
        )
        if (n3ChaveNome) chave = n3ChaveNome
      } else {
        var rawPaiCodigo = contaRec.getInt
          ? contaRec.getInt('conta_pai_codigo')
          : Number(contaRec.get('conta_pai_codigo'))
        if (rawPaiCodigo) codGrupo = rawPaiCodigo
        var rawPaiNome = toStr(
          contaRec.getString
            ? contaRec.getString('conta_pai_nome')
            : contaRec.get('conta_pai_nome'),
        )
        if (rawPaiNome) grupoNome = rawPaiNome
        var n4CodChave = contaRec.getInt
          ? contaRec.getInt('chave_contabil')
          : Number(contaRec.get('chave_contabil'))
        if (n4CodChave) codChave = n4CodChave
        var n4ChaveNome = toStr(
          contaRec.getString ? contaRec.getString('chave_nome') : contaRec.get('chave_nome'),
        )
        if (n4ChaveNome) chave = n4ChaveNome
      }

      // 3. Buscar mogo_tabela correspondente ao cod_grupo ou grupoNome para obter intervalo [itens_de, itens_ate]
      var mogoGrupo = null
      if (codGrupo) {
        try {
          mogoGrupo = $app.findFirstRecordByData('mogo_tabela', 'cod_grupo', codGrupo)
        } catch (_) {
          mogoGrupo = null
        }
      }
      if (!mogoGrupo && grupoNome) {
        try {
          var escapedGrupo = grupoNome.replace(/'/g, "\\'")
          var foundMogo = $app.findRecordsByFilter(
            'mogo_tabela',
            "grupo = '" + escapedGrupo + "'",
            '',
            1,
            0,
          )
          if (foundMogo && foundMogo.length > 0) {
            mogoGrupo = foundMogo[0]
          }
        } catch (_) {
          mogoGrupo = null
        }
      }

      var minCode = 0
      var maxCode = 999999999

      if (mogoGrupo) {
        var gCodChave = mogoGrupo.getInt
          ? mogoGrupo.getInt('cod_chave')
          : Number(mogoGrupo.get('cod_chave'))
        if (gCodChave) codChave = gCodChave
        var gChave = toStr(
          mogoGrupo.getString ? mogoGrupo.getString('chave') : mogoGrupo.get('chave'),
        )
        if (gChave) chave = gChave
        var gCodGrupo = mogoGrupo.getInt
          ? mogoGrupo.getInt('cod_grupo')
          : Number(mogoGrupo.get('cod_grupo'))
        if (gCodGrupo) codGrupo = gCodGrupo
        var gNome = toStr(
          mogoGrupo.getString ? mogoGrupo.getString('grupo') : mogoGrupo.get('grupo'),
        )
        if (gNome) grupoNome = gNome
        var gItensDe = mogoGrupo.getInt
          ? mogoGrupo.getInt('itens_de')
          : Number(mogoGrupo.get('itens_de'))
        if (gItensDe) minCode = gItensDe
        var gItensAte = mogoGrupo.getInt
          ? mogoGrupo.getInt('itens_ate')
          : Number(mogoGrupo.get('itens_ate'))
        if (gItensAte) maxCode = gItensAte
      } else if (codGrupo) {
        minCode = codGrupo + 1
        maxCode = codGrupo === 3014800 ? 3999999 : codGrupo + 299
      }

      // 4. Calcular próximo código de SKU único sob o grupo (mesma lógica de getNextAvailableCodeForGroup)
      var filterParts = []
      if (codGrupo) filterParts.push('cod_grupo = ' + codGrupo)
      if (grupoNome) {
        filterParts.push("grupo = '" + grupoNome.replace(/'/g, "\\'") + "'")
      }
      if (minCode > 0 && maxCode > 0) {
        filterParts.push('(codigo >= ' + minCode + ' && codigo <= ' + maxCode + ')')
      }

      var filterExpr = filterParts.join(' || ')
      var existingSkusInGroup = []
      try {
        existingSkusInGroup = $app.findRecordsByFilter('skus', filterExpr, '-codigo', 500, 0)
      } catch (fErr) {
        console.error('[promover-conta-insumo] Erro ao buscar SKUs existentes do grupo:', fErr)
        existingSkusInGroup = []
      }

      var validCodes = []
      var usedCodesMap = {}
      for (var sIdx = 0; sIdx < existingSkusInGroup.length; sIdx++) {
        var sk = existingSkusInGroup[sIdx]
        var c = sk.getInt ? sk.getInt('codigo') : Number(sk.get('codigo'))
        if (!isNaN(c) && c >= minCode && (maxCode === 0 || c <= maxCode)) {
          validCodes.push(c)
          usedCodesMap[String(c)] = true
        }
      }

      var nextSkuCodigo = null
      if (validCodes.length === 0) {
        nextSkuCodigo = minCode || (codGrupo ? codGrupo + 1 : 1)
      } else {
        var maxExisting = validCodes[0] // já ordenado -codigo
        for (var vIdx = 0; vIdx < validCodes.length; vIdx++) {
          if (validCodes[vIdx] > maxExisting) {
            maxExisting = validCodes[vIdx]
          }
        }
        var candidate = maxExisting + 1
        if (maxCode > 0 && candidate > maxCode) {
          // Intervalo esgotado: busca primeiro gap livre
          for (var testC = minCode; testC <= maxCode; testC++) {
            if (!usedCodesMap[String(testC)]) {
              candidate = testC
              break
            }
          }
          if (candidate > maxCode) {
            candidate = null
          }
        }
        nextSkuCodigo = candidate
      }

      if (!nextSkuCodigo) {
        return e.json(400, {
          success: false,
          message: 'Não foi possível gerar um código de insumo disponível para este grupo.',
        })
      }

      // Garantir unicidade absoluta do código na coleção skus (evita colisão de índice único)
      var codeCollision = true
      var attempts = 0
      while (codeCollision && attempts < 1000) {
        attempts++
        var existingWithCode = null
        try {
          existingWithCode = $app.findFirstRecordByData('skus', 'codigo', nextSkuCodigo)
        } catch (_) {
          existingWithCode = null
        }
        if (!existingWithCode) {
          codeCollision = false
        } else {
          nextSkuCodigo++
          if (maxCode > 0 && nextSkuCodigo > maxCode) {
            return e.json(400, {
              success: false,
              message: 'Limite de códigos de insumo esgotado para o grupo.',
            })
          }
        }
      }

      // 5. Criar registro na coleção skus com os defaults do createSKU
      var naturezaId = ''
      try {
        var naturezasList = $app.findRecordsByFilter(
          'naturezas',
          'nome = "Insumo" && ativo = true',
          '-created',
          1,
          0,
        )
        if (naturezasList && naturezasList.length > 0) {
          naturezaId = naturezasList[0].id
        }
      } catch (natErr) {
        console.error('[promover-conta-insumo] Erro ao resolver natureza Insumo:', natErr)
        naturezaId = ''
      }

      var skusCol = $app.findCollectionByNameOrId('skus')
      var newSkuRec = new Record(skusCol)
      newSkuRec.set('item', nomeN4)
      newSkuRec.set('codigo', nextSkuCodigo)
      newSkuRec.set('ativo', true)
      newSkuRec.set('plano_conta_pai', contaId)
      newSkuRec.set('cod_grupo', codGrupo)
      newSkuRec.set('grupo', grupoNome)
      newSkuRec.set('cod_chave', codChave)
      newSkuRec.set('chave', chave)
      newSkuRec.set('subgrupo', '')
      newSkuRec.set('fornecedor', [])
      newSkuRec.set('custo', 0)
      newSkuRec.set('estoque_minimo', 0)
      newSkuRec.set('estoque_atual', 0)
      newSkuRec.set('conta_estoque', false)
      newSkuRec.set('fator_conversao_compra', 0)
      newSkuRec.set('fator_correcao', 0)
      newSkuRec.set('fator_conversao_estoque', 0)
      newSkuRec.set('fator_transformacao', 0)
      newSkuRec.set('fator_derivacao', 0)
      newSkuRec.set('destino', [])
      newSkuRec.set('unidade_compra', '')
      newSkuRec.set('unidade_consumo', '')
      newSkuRec.set('unidade_contagem', '')
      if (naturezaId) {
        newSkuRec.set('natureza', naturezaId)
      }

      try {
        $app.save(newSkuRec)
      } catch (skuCreateErr) {
        console.error('[promover-conta-insumo] Falha ao criar SKU:', skuCreateErr)
        return e.json(500, {
          success: false,
          message: 'Não foi possível criar o insumo.',
        })
      }

      var createdSkuId = newSkuRec.id

      // 6. Atualizar a conta N4: origem_tipo = 'insumo' e origem_id = id do novo SKU
      contaRec.set('origem_tipo', 'insumo')
      contaRec.set('origem_id', createdSkuId)

      try {
        $app.save(contaRec)
      } catch (n4UpdateErr) {
        console.error(
          '[promover-conta-insumo] Falha ao atualizar N4 (' +
            contaId +
            ') apos SKU criado (' +
            createdSkuId +
            '):',
          n4UpdateErr,
        )
        return e.json(500, {
          success: false,
          message: 'Insumo criado, mas ocorreu um erro ao atualizar o plano de contas.',
          skuId: createdSkuId,
          contaId: contaId,
        })
      }

      return e.json(200, {
        success: true,
        message: 'Insumo criado e vinculado ao plano de contas.',
        skuId: createdSkuId,
        contaId: contaId,
        codigo: nextSkuCodigo,
      })
    } catch (err) {
      console.error('[promover-conta-insumo] Erro inesperado:', err)
      return e.json(500, {
        success: false,
        message: 'Não foi possível promover a conta.',
      })
    }
  },
  $apis.requireAuth(),
)
/* eslint-enable no-unreachable */
