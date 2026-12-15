// Server-side route: POST /api/backend/v1/clear-inventory
// Apaga TODOS os registros das coleções `skus` e `grupos` em uma única
// operação SQL por tabela, evitando o rate-limit (429) que ocorria ao
// deletar registro por registro pelo SDK no frontend.
// Requer autenticação (mesma regra das coleções).
//
// Nota: a JSVM do PocketBase não possui `db.newQuery(...).one()` — o método
// não existe e fazia o handler lançar erro 500. Para contar usamos o
// método canônico `$app.countRecords()`; para apagar mantemos o
// `DELETE FROM ... .execute()` (válido na JSVM).
routerAdd(
  'POST',
  '/backend/v1/clear-inventory',
  (e) => {
    const authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { error: 'Não autenticado' })
    }

    // AUTORIZAÇÃO: limpeza total só pode ser executada por superusuário ou Admin.
    var isSuper = false
    try {
      isSuper = Boolean(
        authRecord.collectionName === '_superusers' ||
        (typeof authRecord.isSuperuser === 'function' && authRecord.isSuperuser()),
      )
    } catch (_) {}
    var userRole = String(authRecord.getString ? authRecord.getString('role') : '').trim()
    var isAdminRole = userRole === 'admin' || userRole === 'Admin' || userRole === 'Gestor'
    if (!isSuper && !isAdminRole) {
      return e.json(403, {
        error: 'Sem permissão: limpeza total de estoque restrita a administradores.',
      })
    }

    const db = $app.db()

    // Conta antes de apagar (para retornar ao cliente).
    // Cada contagem em seu próprio try/catch: se uma falhar, a outra
    // ainda executa e o DELETE (operação principal) não é afetado.
    let skusCount = 0
    let gruposCount = 0
    try {
      skusCount = Number($app.countRecords('skus') || 0)
    } catch (_) {}
    try {
      gruposCount = Number($app.countRecords('grupos') || 0)
    } catch (_) {}

    // Apaga tudo de uma vez (DELETE FROM sem WHERE) — operação principal.
    // Cada DELETE em seu próprio try/catch para que a falha de uma tabela
    // não impeça a exclusão da outra.
    let skusDeleted = false
    let gruposDeleted = false
    try {
      db.newQuery('DELETE FROM skus').execute()
      skusDeleted = true
    } catch (_) {}
    try {
      db.newQuery('DELETE FROM grupos').execute()
      gruposDeleted = true
    } catch (_) {}

    return e.json(200, {
      skus: skusCount,
      grupos: gruposCount,
      skusDeleted: skusDeleted,
      gruposDeleted: gruposDeleted,
    })
  },
  $apis.requireAuth(),
)
