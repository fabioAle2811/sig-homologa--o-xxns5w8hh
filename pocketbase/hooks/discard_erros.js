// Server-side route: POST /api/backend/v1/discard-erros
// Descarta (deleta) registros de `import_erros` em uma única operação SQL
// (DELETE FROM import_erros WHERE id IN (...)), evitando o rate-limit (429)
// "Too Many Requests" que ocorria ao deletar registro por registro pelo
// SDK no frontend (pb.collection('import_erros').delete(id) em loop).
//
// Recebe { ids: string[] } e retorna { deleted: number } com a quantidade de
// registros apagados. Requer autenticação (mesma regra das coleções).
//
// ⚠ Nota sobre a JSVM do PocketBase (dbx.Query):
//   - `bind(params)` recebe UM objeto de parâmetros nomeados {chave: valor},
//     NÃO argumentos variádicos. Spread `.bind(...cleanIds)` NÃO funciona.
//   - Os placeholders no SQL devem ser nomeados `{:paramName}` — placeholders
//     posicionais `?` NÃO são substituídos por `bind()` (quebrava o handler
//     com erro 500 silencioso, já que não havia nenhum console.log).
//   - `.all(slice)` exige um `arrayOf(new DynamicModel({...}))` pré-alocado e
//     retorna void; ler o seu retorno causa TypeError.
//   Por isso usamos `{:id0}, {:id1}, ...` + `bind({ id0: ..., id1: ... })`.
routerAdd(
  'POST',
  '/backend/v1/discard-erros',
  (e) => {
    console.log('[discard-erros] handler iniciado')
    try {
      const authRecord = e.requestInfo().auth
      if (!authRecord) {
        console.log('[discard-erros] requisição sem auth → 401')
        return e.json(401, { error: 'Não autenticado' })
      }

      const body = e.requestInfo().body || {}
      let ids = body.ids
      if (!Array.isArray(ids)) {
        ids = []
      }
      // Sanitiza: mantém apenas strings não vazias e remove duplicatas.
      const seen = {}
      const cleanIds = []
      for (let i = 0; i < ids.length; i++) {
        const id = String(ids[i] || '').trim()
        if (id.length > 0 && !seen[id]) {
          seen[id] = true
          cleanIds.push(id)
        }
      }

      console.log('[discard-erros] ids recebidos:', ids.length, '| ids válidos:', cleanIds.length)

      if (cleanIds.length === 0) {
        return e.json(200, { deleted: 0 })
      }

      const db = $app.db()

      // Constrói placeholders nomeados `{:id0}, {:id1}, ...` e o objeto de
      // parâmetros correspondente — única forma suportada pela JSVM/dbx.
      const placeholders = []
      const params = {}
      for (let i = 0; i < cleanIds.length; i++) {
        const key = 'id' + i
        placeholders.push('{:' + key + '}')
        params[key] = cleanIds[i]
      }
      const inClause = placeholders.join(', ')

      // Conta quantos dos IDs existem antes de apagar (para retornar ao
      // cliente). `.all()` popula um arrayOf(DynamicModel) e retorna void.
      let before = 0
      try {
        const countSql = 'SELECT COUNT(*) as total FROM import_erros WHERE id IN (' + inClause + ')'
        const result = arrayOf(new DynamicModel({ total: 0 }))
        db.newQuery(countSql).bind(params).all(result)
        if (result && result.length > 0) {
          before = Number(result[0].total) || 0
        }
      } catch (errCount) {
        console.log('[discard-erros] erro no COUNT (fallback: assume todos):', String(errCount))
        // fallback: assume que todos os IDs existiam
        before = cleanIds.length
      }

      console.log('[discard-erros] registros existentes antes do DELETE:', before)

      // Apaga todos de uma vez — operação principal. Placeholders nomeados.
      let deletedOk = false
      try {
        const deleteSql = 'DELETE FROM import_erros WHERE id IN (' + inClause + ')'
        db.newQuery(deleteSql).bind(params).execute()
        deletedOk = true
        console.log('[discard-erros] DELETE em lote OK')
      } catch (errDel) {
        console.log('[discard-erros] erro no DELETE em lote, tentando um a um:', String(errDel))
        // Fallback: itera e apaga um a um (dentro do hook, sem rate-limit).
        // Aqui também usamos placeholder nomeado `{:id}` + bind({ id }).
        let deletedCount = 0
        for (let i = 0; i < cleanIds.length; i++) {
          try {
            db.newQuery('DELETE FROM import_erros WHERE id = {:id}')
              .bind({ id: cleanIds[i] })
              .execute()
            deletedCount++
          } catch (errOne) {
            console.log('[discard-erros] falha ao apagar id', cleanIds[i], ':', String(errOne))
          }
        }
        if (deletedCount > 0) {
          return e.json(200, { deleted: deletedCount })
        }
        return e.json(500, {
          error: 'Falha ao descartar',
          detail: String(errDel),
        })
      }

      return e.json(200, { deleted: before, ok: deletedOk })
    } catch (errTop) {
      // Captura absoluta: nunca deixa o PocketBase gerar o 500 genérico.
      console.log('[discard-erros] erro top-level:', String(errTop))
      return e.json(500, {
        error: 'Erro interno ao descartar',
        detail: String(errTop),
      })
    }
  },
  $apis.requireAuth(),
)
