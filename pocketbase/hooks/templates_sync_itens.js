// Server-side route: POST /backend/v1/templates/sync-itens
// Sincroniza a lista de itens de um template (criação, atualização e remoção)
// em uma única transação atômica no servidor, eliminando o rate-limit (HTTP 429 "Too Many Requests")
// que ocorria ao disparar dezenas/centenas de requisições individuais pelo SDK do frontend.
//
// Body esperado:
// {
//   "templateId": "<string>",
//   "itens": [
//     {
//       "id"?: "<string>",
//       "skuId": "<string>",
//       "ambienteId"?: "<string|null>",
//       "ordem"?: <number>
//     }
//   ]
// }
//
// Resposta 200:
// {
//   "success": true,
//   "templateId": "<string>",
//   "created": <number>,
//   "updated": <number>,
//   "deleted": <number>,
//   "total": <number>
// }
routerAdd(
  'POST',
  '/backend/v1/templates/sync-itens',
  (e) => {
    // 1. Autenticação
    const authRecord = e.auth
    if (!authRecord) {
      return e.json(401, { message: 'Não autorizado' })
    }

    const info = e.requestInfo()
    const body = info.body || {}
    const templateId = String(body.templateId || '').trim()

    if (!templateId) {
      return e.json(400, { message: 'ID do template é obrigatório' })
    }

    // 2. Validar que o template existe
    try {
      $app.findRecordById('templates', templateId)
    } catch (_) {
      return e.json(404, { message: 'Template não encontrado' })
    }

    const incomingItens = Array.isArray(body.itens) ? body.itens : []
    const templateItensCol = $app.findCollectionByNameOrId('template_itens')

    let createdCount = 0
    let updatedCount = 0
    let deletedCount = 0

    try {
      $app.runInTransaction((txApp) => {
        // a) Buscar todos os itens existentes deste template
        const escapedTmplId = templateId.replace(/'/g, "\\'")
        let existingRecords = []
        try {
          existingRecords = txApp.findRecordsByFilter(
            'template_itens',
            "templateId = '" + escapedTmplId + "'",
            '',
            0,
            0,
          )
        } catch (_) {
          existingRecords = []
        }

        const existingMap = {}
        for (let i = 0; i < existingRecords.length; i++) {
          const rec = existingRecords[i]
          existingMap[rec.id] = rec
        }

        const processedIds = {}

        // b) Processar itens enviados (atualizar ou criar)
        for (let i = 0; i < incomingItens.length; i++) {
          const item = incomingItens[i] || {}
          const skuId = String(item.skuId || '').trim()
          if (!skuId) {
            continue
          }

          const rawId = item.id ? String(item.id).trim() : ''
          const itemAmbienteId =
            item.ambienteId && String(item.ambienteId).trim() !== ''
              ? String(item.ambienteId).trim()
              : null
          const itemOrdem =
            typeof item.ordem === 'number' && !isNaN(item.ordem) ? item.ordem : i + 1

          if (rawId && existingMap[rawId]) {
            // Item existente: verificar se precisa de update
            processedIds[rawId] = true
            const existing = existingMap[rawId]
            const currentAmbienteId = existing.getString('ambienteId') || null
            const currentOrdem = existing.get('ordem')

            const needsUpdate =
              currentAmbienteId !== itemAmbienteId || Number(currentOrdem) !== Number(itemOrdem)

            if (needsUpdate) {
              existing.set('ambienteId', itemAmbienteId)
              existing.set('ordem', itemOrdem)
              txApp.save(existing)
              updatedCount++
            }
          } else {
            // Novo item
            const newRecord = new Record(templateItensCol)
            newRecord.set('templateId', templateId)
            newRecord.set('skuId', skuId)
            newRecord.set('ambienteId', itemAmbienteId)
            newRecord.set('ordem', itemOrdem)
            txApp.save(newRecord)
            createdCount++
          }
        }

        // c) Remover itens que não estão mais presentes na lista enviada
        for (let i = 0; i < existingRecords.length; i++) {
          const rec = existingRecords[i]
          if (!processedIds[rec.id]) {
            txApp.delete(rec)
            deletedCount++
          }
        }
      })
    } catch (err) {
      console.log('[templates_sync_itens] Erro na transação:', String(err))
      return e.json(500, {
        message: 'Falha ao sincronizar itens do template',
        error: String(err),
      })
    }

    return e.json(200, {
      success: true,
      templateId: templateId,
      created: createdCount,
      updated: updatedCount,
      deleted: deletedCount,
      total: incomingItens.length,
    })
  },
  $apis.requireAuth(),
)
