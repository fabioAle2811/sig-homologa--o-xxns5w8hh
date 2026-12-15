// Server-side route: POST /api/backend/v1/clear-favorecidos
// Apaga TODOS os registros da coleção `fornecedores` em uma única
// operação SQL no banco, evitando o rate-limit (429) do SDK.
// Requer autenticação.
routerAdd(
  'POST',
  '/backend/v1/clear-favorecidos',
  (e) => {
    const authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { error: 'Não autenticado' })
    }

    const db = $app.db()

    let count = 0
    try {
      count = Number($app.countRecords('fornecedores') || 0)
    } catch (_) {}

    let deleted = false
    try {
      db.newQuery('DELETE FROM fornecedores').execute()
      deleted = true
    } catch (_) {}

    return e.json(200, {
      count: count,
      deleted: deleted,
    })
  },
  $apis.requireAuth(),
)
