// Server-side route: POST /api/backend/v1/bulk-update-skus
// Atualização em lote de SKUs: recebe um array de IDs, um campo e um valor,
// e aplica o UPDATE a todos os registros correspondentes no servidor (em uma
// única requisição), disparando os eventos de realtime individuais de cada
// registro atualizado via $app.save(record).
//
// Body esperado:
//   { ids: string[], field: string, value: any }
// `field` deve ser um dos: natureza, sub_natureza, destino, grupo, marca, ativo, fornecedor, item_pai, fator_derivacao
// (campos únicos como Código e Item são propositadamente excluídos).
//
// Resposta 200:
//   { updated: number, failed: [{ id, error }] }
routerAdd(
  'POST',
  '/backend/v1/bulk-update-skus',
  (e) => {
    const authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { error: 'Não autenticado' })
    }

    const body = e.requestInfo().body || {}
    const ids = Array.isArray(body.ids) ? body.ids : []
    const field = String(body.field || '')
    const value = body.value

    if (ids.length === 0) {
      return e.json(400, { error: 'Nenhum ID fornecido' })
    }

    // allowlist de campos editáveis em massa (exclui campos únicos)
    const ALLOWED = [
      'natureza',
      'sub_natureza',
      'destino',
      'grupo',
      'marca',
      'ativo',
      'fornecedor',
      'item_pai',
      'fator_derivacao',
    ]
    // 16/12/2026: conta_estoque saiu — Controla Estoque é definido no Plano de Contas
    // (estoque_controla_espelho_plano.js); o item só espelha a conta.
    if (field === 'conta_estoque') {
      return e.json(400, {
        error: 'Controla Estoque é definido no Plano de Contas. Altere na conta de cada item.',
      })
    }
    if (ALLOWED.indexOf(field) === -1) {
      return e.json(400, { error: 'Campo inválido para edição em massa' })
    }

    // normaliza o valor conforme o tipo do campo
    let normalized
    if (field === 'ativo' || field === 'conta_estoque') {
      if (typeof value === 'string') {
        normalized = value.toLowerCase() === 'true' || value === 'Ativo'
      } else {
        normalized = !!value
      }
    } else if (field === 'fornecedor' || field === 'destino') {
      normalized = Array.isArray(value)
        ? value.map(function (v) {
            return String(v)
          })
        : []
    } else if (field === 'fator_derivacao') {
      normalized = Number(value) || 0
    } else if (field === 'item_pai') {
      normalized = value ? String(value) : null
    } else {
      // text / select (including sub_natureza)
      normalized = String(value === null || value === undefined ? '' : value)
    }

    console.log('[bulk-update-skus] handler iniciado', {
      field: field,
      idsCount: ids.length,
      value: value,
    })

    // carrega todos os registros de uma vez via busca por array de IDs
    // (API canônica do PocketBase para buscar por IDs)
    let records
    try {
      records = $app.findRecordsByIds('skus', ids)
    } catch (err) {
      const msg = err && err.message ? err.message : 'erro ao carregar registros'
      console.log('[bulk-update-skus] falha ao carregar registros', { error: msg })
      return e.json(500, { error: 'Falha ao carregar registros', detail: msg })
    }

    // AUDITORIA: a coleção "skus" não possui campo "owner" (dados compartilhados entre
    // usuários da organização). Equivalente mínimo de segurança: a rota já exige login
    // ($apis.requireAuth) e aqui restringimos a edição em massa a Admin/Gestor/superusuário.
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
      return e.json(403, { error: 'Sem permissão para edição em massa de produtos.' })
    }

    console.log('[bulk-update-skus] registros carregados', {
      carregados: records.length,
      esperados: ids.length,
    })

    let updated = 0
    const failed = []

    for (let i = 0; i < records.length; i++) {
      const rec = records[i]
      try {
        rec.set(field, normalized)
        $app.save(rec)
        updated++
      } catch (err) {
        const msg = err && err.message ? err.message : 'erro ao salvar'
        failed.push({ id: rec.id, error: msg })
      }
    }

    console.log('[bulk-update-skus] resultado final', {
      updated: updated,
      failedCount: failed.length,
      failed: failed,
    })

    return e.json(200, { updated: updated, failed: failed })
  },
  $apis.requireAuth(),
)
