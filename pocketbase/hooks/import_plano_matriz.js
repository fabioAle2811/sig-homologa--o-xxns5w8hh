// Server-side route: POST /backend/v1/import-plano-matriz
// Endpoint de importação/upsert em lote da Matriz do Plano de Contas na coleção "plano_contas_itens"
// Idempotente: atualiza registros existentes pelo "codigo" ou cria novos.

routerAdd('POST', '/backend/v1/import-plano-matriz', (e) => {
  try {
    let body = {}
    try {
      body = e.requestInfo().body || {}
    } catch (errBody) {
      console.warn('[import-plano-matriz] Falha ao extrair body com requestInfo():', errBody)
    }

    const planoArray = body.plano

    if (!Array.isArray(planoArray)) {
      return e.json(400, {
        error: 'Formato inválido. O campo "plano" deve ser um array de contas.',
      })
    }

    const planoCol = $app.findCollectionByNameOrId('plano_contas_itens')

    // 2a. Sort received array by nivel ascending (level 2 first, then 3, then 4)
    // so parents are processed before children.
    const items = planoArray.slice().sort((a, b) => {
      const nivelA = Number(a && a.nivel != null ? a.nivel : 0)
      const nivelB = Number(b && b.nivel != null ? b.nivel : 0)
      return nivelA - nivelB
    })

    let totalProcessed = 0
    let totalCreated = 0
    let totalUpdated = 0
    let totalSkipped = 0
    let totalFailed = 0
    const errors = []

    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      totalProcessed++

      const rawCodigo = item ? item.codigo : null
      const codigoNum = Number(rawCodigo)

      if (isNaN(codigoNum) || codigoNum <= 0) {
        totalFailed++
        errors.push(
          'Código inválido (' + String(rawCodigo) + '): o código deve ser um número positivo.',
        )
        continue
      }

      try {
        const rawNivel = item ? item.nivel : null
        const nivelNum = Number(rawNivel) || 0

        const rawNome = item && item.nome != null ? String(item.nome).trim() : ''
        const rawGrupo = item && item.grupo != null ? String(item.grupo).trim() : ''
        const rawChaveNome = item && item.chave_nome != null ? String(item.chave_nome).trim() : ''
        const chaveContabilNum = Number(item ? item.chave_contabil : 0) || 0
        const contaPaiCodigoNum =
          item && item.conta_pai_codigo != null && item.conta_pai_codigo !== ''
            ? Number(item.conta_pai_codigo)
            : null
        const contaPaiNomeStr =
          item && item.conta_pai_nome != null ? String(item.conta_pai_nome).trim() : ''

        // Normalize natureza: if contains accented letters like "Custo Variável", replace with "Custo Variavel"
        let naturezaStr = item && item.natureza != null ? String(item.natureza).trim() : ''
        if (naturezaStr) {
          naturezaStr = naturezaStr
            .replace(/á|à|ã|â|ä/gi, 'a')
            .replace(/é|è|ê|ë/gi, 'e')
            .replace(/í|ì|î|ï/gi, 'i')
            .replace(/ó|ò|õ|ô|ö/gi, 'o')
            .replace(/ú|ù|û|ü/gi, 'u')
            .replace(/ç/gi, 'c')
        }

        // Normalize tipo: select accepts "Sintetica" and "Analitica"
        // normalize "Analítica"/"analitica" -> "Analitica", "Sintética"/"sintetica" -> "Sintetica"
        // Default to "Analitica" for nivel 4 and "Sintetica" otherwise.
        let tipoStr = ''
        const rawTipo = item && item.tipo != null ? String(item.tipo).trim().toLowerCase() : ''
        const cleanTipo = rawTipo
          .replace(/á|à|ã|â|ä/g, 'a')
          .replace(/é|è|ê|ë/g, 'e')
          .replace(/í|ì|î|ï/g, 'i')

        if (cleanTipo === 'analitica') {
          tipoStr = 'Analitica'
        } else if (cleanTipo === 'sintetica') {
          tipoStr = 'Sintetica'
        } else {
          tipoStr = nivelNum === 4 ? 'Analitica' : 'Sintetica'
        }

        // Resolve parent relation:
        // query plano_contas_itens where codigo equals conta_pai_codigo
        let contaPaiRecordId = ''
        if (contaPaiCodigoNum !== null && !isNaN(contaPaiCodigoNum) && contaPaiCodigoNum > 0) {
          try {
            const parentRec = $app.findFirstRecordByData(
              'plano_contas_itens',
              'codigo',
              contaPaiCodigoNum,
            )
            if (parentRec) {
              contaPaiRecordId = parentRec.id
            }
          } catch (errParent) {
            console.warn(
              '[import-plano-matriz] Conta pai codigo=' +
                contaPaiCodigoNum +
                ' nao encontrada para o registro codigo=' +
                codigoNum,
            )
          }
        }

        // If nivel is 4, determine origem_tipo and origem_id:
        // check produtos where codigo = record.codigo
        // if not found, check skus where codigo = record.codigo
        // if not found in either, origem_tipo = "manual", origem_id = ""
        let origemTipo = 'manual'
        let origemId = ''

        if (nivelNum === 4) {
          let foundProduto = null
          try {
            foundProduto = $app.findFirstRecordByData('produtos', 'codigo', codigoNum)
          } catch (_) {
            foundProduto = null
          }

          if (foundProduto) {
            origemTipo = 'produto'
            origemId = foundProduto.id
          } else {
            let foundSku = null
            try {
              foundSku = $app.findFirstRecordByData('skus', 'codigo', codigoNum)
            } catch (_) {
              foundSku = null
            }

            if (foundSku) {
              origemTipo = 'insumo'
              origemId = foundSku.id
            } else {
              origemTipo = 'manual'
              origemId = ''
            }
          }
        }

        // Check if record with same codigo already exists
        let existingRecord = null
        try {
          existingRecord = $app.findFirstRecordByData('plano_contas_itens', 'codigo', codigoNum)
        } catch (_) {
          existingRecord = null
        }

        if (existingRecord) {
          // Update existing
          existingRecord.set('nome', rawNome)
          existingRecord.set('nivel', nivelNum)
          existingRecord.set('tipo', tipoStr)
          existingRecord.set('natureza', naturezaStr)
          existingRecord.set('grupo', rawGrupo)
          existingRecord.set('chave_contabil', chaveContabilNum)
          existingRecord.set('chave_nome', rawChaveNome)
          existingRecord.set('ativo', true)
          existingRecord.set('ordem', codigoNum)

          if (contaPaiRecordId) {
            existingRecord.set('conta_pai', contaPaiRecordId)
          }
          if (contaPaiCodigoNum !== null) {
            existingRecord.set('conta_pai_codigo', contaPaiCodigoNum)
          }
          if (contaPaiNomeStr) {
            existingRecord.set('conta_pai_nome', contaPaiNomeStr)
          }

          if (nivelNum === 4) {
            existingRecord.set('origem_tipo', origemTipo)
            existingRecord.set('origem_id', origemId)
          }

          $app.save(existingRecord)
          totalUpdated++
        } else {
          // Create new record
          const newRecord = new Record(planoCol)
          newRecord.set('codigo', codigoNum)
          newRecord.set('nome', rawNome)
          newRecord.set('nivel', nivelNum)
          newRecord.set('tipo', tipoStr)
          newRecord.set('natureza', naturezaStr)
          newRecord.set('grupo', rawGrupo)
          newRecord.set('chave_contabil', chaveContabilNum)
          newRecord.set('chave_nome', rawChaveNome)
          newRecord.set('ativo', true)
          newRecord.set('ordem', codigoNum)

          if (contaPaiRecordId) {
            newRecord.set('conta_pai', contaPaiRecordId)
          }
          if (contaPaiCodigoNum !== null) {
            newRecord.set('conta_pai_codigo', contaPaiCodigoNum)
          }
          if (contaPaiNomeStr) {
            newRecord.set('conta_pai_nome', contaPaiNomeStr)
          }

          if (nivelNum === 4) {
            newRecord.set('origem_tipo', origemTipo)
            newRecord.set('origem_id', origemId)
          }

          $app.save(newRecord)
          totalCreated++
        }
      } catch (recErr) {
        totalFailed++
        const errMsg =
          recErr && recErr.message
            ? recErr.message
            : typeof recErr === 'string'
              ? recErr
              : 'Erro desconhecido'
        console.error(
          '[import-plano-matriz] Falha ao processar conta codigo=' + codigoNum + ':',
          errMsg,
        )
        errors.push('Código ' + codigoNum + ': ' + errMsg)
      }
    }

    return e.json(200, {
      totalProcessed: totalProcessed,
      totalCreated: totalCreated,
      totalUpdated: totalUpdated,
      totalSkipped: totalSkipped,
      totalFailed: totalFailed,
      errors: errors,
    })
  } catch (fatalErr) {
    console.error('[import-plano-matriz fatal error]', fatalErr)
    return e.json(500, {
      error: 'Erro interno inesperado ao importar o Plano de Contas Matriz.',
    })
  }
})
