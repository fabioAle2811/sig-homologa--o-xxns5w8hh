// Endpoint: GET /backend/v1/plano-contas/espelhos-divergentes
// STEP 3 & STEP 4: Relatório read-only de contas N4 analíticas cujo item vinculado (SKU ou Produto)
// possui código diferente do código da conta.
// Retorna account_id, account_code, item_id, item_code e account_name de cada par divergente.
// Não corrige nada automaticamente.
// Auth: Superuser / Admin / Service token (padrão dos endpoints vizinhos sob /backend/v1/).

routerAdd('GET', '/backend/v1/plano-contas/espelhos-divergentes', (e) => {
  try {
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
      console.warn('[guard_codigo_espelho] Acesso negado ao relatorio de espelhos divergentes.')
      return e.json(403, {
        success: false,
        error: 'Acesso restrito a superusuário ou administrador.',
      })
    }

    // Buscar todas as contas N4 com origem_id preenchido (inclui ativas e inativas da base)
    var perPage = 500
    var page = 1
    var todasContas = []

    while (true) {
      var batch = []
      try {
        batch = $app.findRecordsByFilter(
          'plano_contas_itens',
          "nivel = 4 && origem_id != ''",
          'codigo',
          perPage,
          (page - 1) * perPage,
        )
      } catch (errB) {
        console.error('[guard_codigo_espelho] Erro ao buscar contas N4 com origem_id:', errB)
        return e.json(500, { success: false, error: 'Erro ao consultar contas.' })
      }

      if (!batch || batch.length === 0) {
        break
      }

      for (var i = 0; i < batch.length; i++) {
        todasContas.push(batch[i])
      }

      if (batch.length < perPage) {
        break
      }
      page++
    }

    // Cache local de itens consultados por id para não repetir findRecordById
    var skusCache = {}
    var produtosCache = {}

    var divergentes = []

    for (var j = 0; j < todasContas.length; j++) {
      var cRec = todasContas[j]
      var oId = String(
        (cRec.getString ? cRec.getString('origem_id') : cRec.get('origem_id')) || '',
      ).trim()
      if (!oId) continue

      var oTipo = String(
        (cRec.getString ? cRec.getString('origem_tipo') : cRec.get('origem_tipo')) || '',
      ).trim()

      var itemRec = null
      if (oTipo === 'insumo') {
        if (skusCache[oId] !== undefined) {
          itemRec = skusCache[oId]
        } else {
          try {
            itemRec = $app.findRecordById('skus', oId)
          } catch (_) {
            itemRec = null
          }
          skusCache[oId] = itemRec
        }
      } else if (oTipo === 'produto') {
        if (produtosCache[oId] !== undefined) {
          itemRec = produtosCache[oId]
        } else {
          try {
            itemRec = $app.findRecordById('produtos', oId)
          } catch (_) {
            itemRec = null
          }
          produtosCache[oId] = itemRec
        }
      } else {
        // Tenta SKU depois Produto
        if (skusCache[oId] !== undefined) {
          itemRec = skusCache[oId]
        } else {
          try {
            itemRec = $app.findRecordById('skus', oId)
          } catch (_) {
            itemRec = null
          }
          skusCache[oId] = itemRec
        }
        if (!itemRec) {
          if (produtosCache[oId] !== undefined) {
            itemRec = produtosCache[oId]
          } else {
            try {
              itemRec = $app.findRecordById('produtos', oId)
            } catch (_) {
              itemRec = null
            }
            produtosCache[oId] = itemRec
          }
        }
      }

      if (!itemRec) {
        continue
      }

      var cCodigo = Number(cRec.get('codigo') || 0)
      var iCodigo = Number(itemRec.get('codigo') || 0)

      if (cCodigo && iCodigo && cCodigo !== iCodigo) {
        var cId = String(cRec.id || '')
        var cNome = String(
          (cRec.getString ? cRec.getString('nome') : cRec.get('nome')) || '',
        ).trim()
        var cAtivo = Boolean(cRec.get('ativo'))

        divergentes.push({
          account_id: cId,
          account_code: cCodigo,
          account_name: cNome,
          account_active: cAtivo,
          item_id: String(itemRec.id || ''),
          item_code: iCodigo,
          item_tipo: oTipo || (itemRec.collectionName === 'skus' ? 'insumo' : 'produto'),
          item_name: String(
            (itemRec.getString
              ? itemRec.getString('item') || itemRec.getString('nome')
              : itemRec.get('item') || itemRec.get('nome')) || '',
          ).trim(),
        })
      }
    }

    console.log('[guard_codigo_espelho] pares_divergentes_existentes=' + divergentes.length)

    return e.json(200, {
      success: true,
      total_divergentes: divergentes.length,
      divergentes: divergentes,
    })
  } catch (errFatal) {
    console.error('[guard_codigo_espelho] Erro fatal no relatorio:', errFatal)
    return e.json(500, {
      success: false,
      error: 'Erro interno ao gerar relatório de espelhos divergentes.',
    })
  }
})
