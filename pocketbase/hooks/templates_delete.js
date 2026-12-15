// Server-side route: POST /backend/v1/templates/delete
// Exclui um template e todos os seus template_itens dependentes em uma única transação atômica,
// evitando rate-limit (HTTP 429) e requisições repetidas via SDK.
//
// Body: { "id": "<template_id>" }
routerAdd(
  'POST',
  '/backend/v1/templates/delete',
  (e) => {
    const authRecord = e.auth
    if (!authRecord) {
      return e.json(401, { message: 'Não autorizado' })
    }

    const info = e.requestInfo()
    const body = info.body || {}
    const templateId = String(body.id || '').trim()

    if (!templateId) {
      return e.json(400, { message: 'ID do template é obrigatório' })
    }

    let templateRecord
    try {
      templateRecord = $app.findRecordById('templates', templateId)
    } catch (_) {
      return e.json(404, { message: 'Template não encontrado' })
    }

    let itensDeleted = 0
    try {
      $app.runInTransaction((txApp) => {
        const txDb = txApp.db()
        const res = txDb
          .newQuery('DELETE FROM template_itens WHERE templateId = {:tid}')
          .bind({ tid: templateId })
          .execute()
        if (res && res.rowsAffected) {
          itensDeleted = res.rowsAffected()
        }

        txApp.delete(templateRecord)
      })
    } catch (err) {
      console.log('[templates_delete] Erro ao excluir template:', String(err))
      return e.json(500, {
        message: 'Falha ao excluir o template',
        error: String(err),
      })
    }

    return e.json(200, {
      success: true,
      id: templateId,
      itensDeleted: itensDeleted,
    })
  },
  $apis.requireAuth(),
)
