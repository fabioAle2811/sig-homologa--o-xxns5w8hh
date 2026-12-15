// Server-side route: POST /backend/v1/contagens/delete
// Exclui uma contagem e TODOS os seus contagem_itens em uma única transação
// atômica, evitando o rate-limit (429) que ocorre quando o frontend dispara
// centenas de DELETEs individuais pelo SDK.
// Requer autenticação (mesma regra das coleções).
//
// Body: { "id": "<contagem_id>" }
routerAdd(
  'POST',
  '/backend/v1/contagens/delete',
  (e) => {
    // a) Authenticate user
    const authRecord = e.auth
    if (!authRecord) {
      return e.json(401, { message: 'Não autorizado' })
    }

    const info = e.requestInfo()
    const body = info.body || {}
    const contagemId = String(body.id || '').trim()

    if (contagemId === '') {
      return e.json(400, { message: 'ID da contagem é obrigatório' })
    }

    // b) Validate that the contagem exists (and capture it before delete)
    let contagemRecord
    try {
      contagemRecord = $app.findFirstRecordByData('contagens', 'id', contagemId)
    } catch (_) {
      return e.json(404, { message: 'Contagem não encontrada' })
    }

    const db = $app.db()

    // c) Atomic deletion: remove all contagem_itens then the contagem itself,
    //    all inside a single transaction. If anything fails, nothing is
    //    committed.
    let itensDeleted = 0
    try {
      $app.runInTransaction((txApp) => {
        // Count related items first (for the response) using the tx app.
        try {
          const contagemItens = txApp.findRecordsByFilter(
            'contagem_itens',
            'contagem = {:cid}',
            '',
            0,
            0,
            { cid: contagemId },
          )
          itensDeleted = contagemItens.length
        } catch (_) {
          itensDeleted = 0
        }

        // Delete all contagem_itens for this contagem in a single SQL statement.
        const txDb = txApp.db()
        txDb
          .newQuery('DELETE FROM contagem_itens WHERE contagem = {:cid}')
          .bind({ cid: contagemId })
          .execute()

        // Delete the contagem record itself.
        txApp.delete(contagemRecord)
      })
    } catch (err) {
      return e.json(500, {
        message: 'Falha ao excluir a contagem',
        error: String(err),
      })
    }

    // d) Return success
    return e.json(200, {
      success: true,
      id: contagemId,
      itensDeleted: itensDeleted,
    })
  },
  $apis.requireAuth(),
)
