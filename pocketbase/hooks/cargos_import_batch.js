// Server-side route: POST /backend/v1/import-cargos
// Importação/reimportação dinâmica de cargos com upsert idempotente.
// Recebe JSON body: { "records": [ { "id": "...", "nome": "...", "ativo": true, "ordem": 1 }, ... ] }
// Regras:
// 1. Chave de upsert:
//    - Se `id` fornecido e não vazio: busca por id
//    - Senão: busca por nome (trim, case-insensitive)
// 2. Se existir: atualiza ativo/ordem (e nome normalizado)
// 3. Senão: cria novo registro
// 4. JSVM Goja: todas as funções utilitárias definidas DENTRO do callback.

routerAdd(
  'POST',
  '/backend/v1/import-cargos',
  (e) => {
    var authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { error: 'Não autenticado' })
    }

    var body = e.requestInfo().body || {}
    var records = body.records && Array.isArray(body.records) ? body.records : []

    var deadline = Date.now() + 28000
    var col = $app.findCollectionByNameOrId('cargos')

    var errorsOut = []
    var created = 0
    var updated = 0
    var totalFail = 0

    // Inline helpers (PocketBase JSVM scoping)
    var toStr = function (v) {
      if (v === null || v === undefined) return ''
      var s = String(v).trim()
      if (s === '—' || s === '–' || s === '-') return ''
      return s
    }

    var parseBool = function (v) {
      if (v === undefined || v === null || v === '') return true
      if (typeof v === 'boolean') return v
      var s = String(v).trim().toLowerCase()
      if (
        s === 'true' ||
        s === 'sim' ||
        s === '1' ||
        s === 's' ||
        s === 'yes' ||
        s === 'y' ||
        s === 'ativo'
      ) {
        return true
      }
      if (
        s === 'false' ||
        s === 'não' ||
        s === 'nao' ||
        s === '0' ||
        s === 'n' ||
        s === 'no' ||
        s === 'inativo'
      ) {
        return false
      }
      return true
    }

    var parseNum = function (v, defaultVal) {
      if (defaultVal === undefined) defaultVal = 1
      if (v === null || v === undefined || v === '' || v === '—' || v === '–' || v === '-') {
        return defaultVal
      }
      var s = String(v).trim()
      s = s.replace(/\s/g, '')
      if (s.indexOf(',') !== -1 && s.indexOf('.') !== -1) {
        s = s.replace(/\./g, '').replace(',', '.')
      } else if (s.indexOf(',') !== -1) {
        s = s.replace(',', '.')
      }
      var n = Number(s)
      return isNaN(n) ? defaultVal : n
    }

    // Cache local de cargos existentes para otimizar busca case-insensitive
    var existingByName = {}
    try {
      var allExisting = $app.findRecordsByFilter('cargos', '', 'ordem,nome', 1000, 0)
      if (Array.isArray(allExisting)) {
        for (var k = 0; k < allExisting.length; k++) {
          var rec = allExisting[k]
          var nomeKey = (rec.getString('nome') || '').trim().toLowerCase()
          if (nomeKey && !existingByName[nomeKey]) {
            existingByName[nomeKey] = rec
          }
        }
      }
    } catch (_) {}

    for (var i = 0; i < records.length; i++) {
      if (Date.now() > deadline) {
        errorsOut.push({
          rowIndex: i + 1,
          nome: '',
          reason: 'Tempo limite de processamento excedido para o lote (28s).',
        })
        totalFail++
        continue
      }

      var row = records[i] || {}
      var rowIndex = i + 1
      var rawId = toStr(row.id)
      var rawNome = toStr(row.nome !== undefined ? row.nome : row.item)

      if (!rawNome) {
        errorsOut.push({
          rowIndex: rowIndex,
          nome: '',
          reason: 'Nome do cargo é obrigatório.',
        })
        totalFail++
        continue
      }

      try {
        var existing = null
        if (rawId) {
          try {
            existing = $app.findRecordById('cargos', rawId)
          } catch (_) {}
        }

        if (!existing) {
          var keyLower = rawNome.toLowerCase()
          if (existingByName[keyLower]) {
            existing = existingByName[keyLower]
          } else {
            try {
              // Fallback se não pegou no cache
              var found = $app.findRecordsByFilter('cargos', 'nome ~ {:nome}', '', 10, 0, {
                nome: rawNome,
              })
              if (Array.isArray(found)) {
                for (var f = 0; f < found.length; f++) {
                  if ((found[f].getString('nome') || '').trim().toLowerCase() === keyLower) {
                    existing = found[f]
                    break
                  }
                }
              }
            } catch (_) {}
          }
        }

        var targetRec = existing || new Record(col)
        var isUpdate = !!existing

        targetRec.set('nome', rawNome)
        targetRec.set('ativo', parseBool(row.ativo))
        targetRec.set('ordem', parseNum(row.ordem, 1))

        $app.save(targetRec)

        // Atualiza cache em memória para próximos itens do mesmo lote
        existingByName[rawNome.toLowerCase()] = targetRec

        if (isUpdate) {
          updated++
        } else {
          created++
        }
      } catch (err) {
        var reason = err && err.message ? err.message : 'Falha ao salvar registro.'
        errorsOut.push({
          rowIndex: rowIndex,
          nome: rawNome,
          reason: reason,
        })
        totalFail++
      }
    }

    if (records.length > 0 && created === 0 && updated === 0 && totalFail === records.length) {
      return e.json(500, {
        totalReceived: records.length,
        created: 0,
        updated: 0,
        errors: errorsOut,
      })
    }

    return e.json(200, {
      totalReceived: records.length,
      created: created,
      updated: updated,
      errors: errorsOut,
    })
  },
  $apis.requireAuth(),
)
