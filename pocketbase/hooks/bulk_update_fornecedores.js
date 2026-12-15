routerAdd(
  'POST',
  '/backend/v1/fornecedores/bulk-update',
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

    // Allowlist de campos editáveis em massa para fornecedores/favorecidos
    const ALLOWED = [
      'perfis',
      'ativo',
      'tipo_pessoa',
      'documento_padrao',
      'meio_pagamento_padrao',
      'contato2',
    ]

    if (ALLOWED.indexOf(field) === -1) {
      return e.json(400, { error: 'Campo não permitido para edição em massa' })
    }

    let normalized
    if (field === 'ativo') {
      if (typeof value === 'string') {
        normalized = value.toLowerCase() === 'true' || value === 'Ativo'
      } else {
        normalized = Boolean(value)
      }
    } else if (field === 'perfis') {
      if (Array.isArray(value)) {
        normalized = value
          .map(function (v) {
            return String(v)
          })
          .filter(Boolean)
      } else if (typeof value === 'string' && value.trim()) {
        normalized = [value.trim()]
      } else {
        normalized = []
      }
    } else {
      normalized = String(value === null || value === undefined ? '' : value).trim()
    }

    // AUDITORIA: a coleção "fornecedores" não possui campo "owner" (dados compartilhados
    // entre usuários da organização). Equivalente mínimo de segurança: a rota já exige
    // login ($apis.requireAuth) e aqui restringimos a edição em massa a Admin/Gestor.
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
      return e.json(403, { error: 'Sem permissão para edição em massa de fornecedores.' })
    }

    let records
    try {
      records = $app.findRecordsByIds('fornecedores', ids)
    } catch (err) {
      const msg = err && err.message ? err.message : 'erro ao carregar registros'
      return e.json(500, { error: 'Falha ao carregar registros', detail: msg })
    }

    let updated = 0
    const failed = []

    for (let i = 0; i < records.length; i++) {
      const rec = records[i]
      try {
        if (field === 'perfis') {
          // MERGE: ler os perfis atuais do registro e combinar com os novos perfis
          let existingPerfis = []
          try {
            const raw = rec.get('perfis')
            if (Array.isArray(raw)) {
              existingPerfis = raw
                .map(function (v) {
                  return String(v)
                })
                .filter(Boolean)
            } else if (typeof raw === 'string' && raw.trim()) {
              existingPerfis = [raw.trim()]
            }
          } catch (_) {
            existingPerfis = []
          }

          const combinedSet = {}
          const mergedList = []

          for (let j = 0; j < existingPerfis.length; j++) {
            const id = existingPerfis[j]
            if (id && !combinedSet[id]) {
              combinedSet[id] = true
              mergedList.push(id)
            }
          }

          for (let k = 0; k < normalized.length; k++) {
            const id = normalized[k]
            if (id && !combinedSet[id]) {
              combinedSet[id] = true
              mergedList.push(id)
            }
          }

          rec.set('perfis', mergedList)
        } else {
          rec.set(field, normalized)
        }
        $app.save(rec)
        updated++
      } catch (err) {
        const msg = err && err.message ? err.message : 'Erro ao salvar registro'
        failed.push({ id: rec.id, error: msg })
      }
    }

    return e.json(200, { updated: updated, failed: failed })
  },
  $apis.requireAuth(),
)
