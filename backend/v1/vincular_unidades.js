// Server-side route: GET /backend/v1/vincular_unidades
// One-time bulk data operation endpoint para vincular unidade_padrao em plano_contas_itens
// Não requer autenticação (one-time operation), idempotent-safe.

routerAdd('GET', '/backend/v1/vincular_unidades', (e) => {
  try {
    let totalProcessed = 0
    let totalUpdated = 0
    let totalSkipped = 0
    let failedUpdates = 0
    const sectionCounts = {}

    const KG_ID = 'di1k4xibsq4x2wc'
    const CX_ID = 'l5vsvvhbxbwix7j'
    const UNID_ID = 'kzc1v8iajckfcez'

    const KG_SECTIONS = [
      'MPP HORTIFRUTI',
      'MPP PROTEINAS',
      'MPP FRIOS & EMBUTIDOS',
      'MPP LATICINIOS',
      'MPP MATERIA-PRIMA',
      'MPP PASTAS',
      'MPP INSUMOS',
    ]

    function mapContaPaiNomeToUnidadeId(nome) {
      if (!nome) return null
      const upper = String(nome).trim().toUpperCase()
      if (!upper) return null

      for (let i = 0; i < KG_SECTIONS.length; i++) {
        if (upper === KG_SECTIONS[i]) {
          return KG_ID
        }
      }

      if (upper === 'MPP EMBALAGENS') {
        return CX_ID
      }

      return UNID_ID
    }

    // Cache de registros pai por id para garantir recuperação rápida e precisa
    const parentCache = {}

    function getContaPaiNome(record) {
      // 1. Tentar record.expanded('conta_pai') (PocketBase Record hook API)
      try {
        if (typeof record.expanded === 'function') {
          const expandedPai = record.expanded('conta_pai')
          if (expandedPai && expandedPai.length > 0) {
            const pNome = expandedPai[0].getString('nome') || expandedPai[0].get('nome')
            if (pNome && String(pNome).trim()) {
              return String(pNome).trim()
            }
          }
        }
      } catch (_) {}

      // 2. Tentar record.expand.conta_pai ou record.conta_pai se for objeto
      try {
        if (record.expand && record.expand.conta_pai) {
          const p = record.expand.conta_pai
          const pNome = (typeof p.getString === 'function' ? p.getString('nome') : p.nome) || ''
          if (pNome && String(pNome).trim()) {
            return String(pNome).trim()
          }
        }
      } catch (_) {}

      try {
        if (record.conta_pai && typeof record.conta_pai === 'object') {
          const p = record.conta_pai
          const pNome = (typeof p.getString === 'function' ? p.getString('nome') : p.nome) || ''
          if (pNome && String(pNome).trim()) {
            return String(pNome).trim()
          }
        }
      } catch (_) {}

      // 3. Tentar conta_pai_nome presente diretamente no registro
      try {
        const directNome = record.getString('conta_pai_nome') || record.get('conta_pai_nome')
        if (directNome && String(directNome).trim()) {
          return String(directNome).trim()
        }
      } catch (_) {}

      // 4. Buscar no banco via conta_pai relation ID com cache
      try {
        const contaPaiId =
          (typeof record.getString === 'function'
            ? record.getString('conta_pai')
            : record.conta_pai) || ''
        const idStr = String(contaPaiId).trim()
        if (idStr) {
          if (parentCache[idStr] !== undefined) {
            return parentCache[idStr]
          }
          try {
            const pRec = $app.findRecordById('plano_contas_itens', idStr)
            if (pRec) {
              const pNome = pRec.getString('nome') || pRec.get('nome') || ''
              const trimmed = String(pNome).trim()
              parentCache[idStr] = trimmed
              return trimmed
            }
          } catch (_) {
            parentCache[idStr] = ''
          }
        }
      } catch (_) {}

      return ''
    }

    const perPage = 50
    let page = 1

    // Buscar todos os registros de plano_contas_itens onde unidade_padrao é null/vazia
    // Processamento sequencial em lotes de 50 registros
    while (true) {
      let batch = []
      try {
        batch = $app.findRecordsByFilter(
          'plano_contas_itens',
          "unidade_padrao = '' || unidade_padrao = null",
          'id',
          perPage,
          (page - 1) * perPage,
        )
      } catch (fetchErr) {
        console.error('[vincular_unidades] Erro ao buscar lote na página ' + page + ':', fetchErr)
        return e.json(500, {
          error: 'Erro ao vincular unidades padrão',
          details:
            fetchErr && fetchErr.message
              ? fetchErr.message
              : typeof fetchErr === 'string'
                ? fetchErr
                : 'Erro ao buscar registros',
        })
      }

      if (!batch || batch.length === 0) {
        break
      }

      for (let i = 0; i < batch.length; i++) {
        const record = batch[i]
        const recId = record.id
        totalProcessed++

        // Verificar se unidade_padrao já está preenchida
        const currentUnidade =
          (typeof record.getString === 'function'
            ? record.getString('unidade_padrao')
            : record.unidade_padrao) || ''
        if (String(currentUnidade).trim() !== '') {
          totalSkipped++
          continue
        }

        const contaPaiNome = getContaPaiNome(record)
        if (!contaPaiNome) {
          // conta_pai null/empty -> skip the record entirely
          totalSkipped++
          continue
        }

        const targetUnidadeId = mapContaPaiNomeToUnidadeId(contaPaiNome)
        if (!targetUnidadeId) {
          totalSkipped++
          continue
        }

        try {
          // Atualizar passando apenas o campo unidade_padrao
          record.set('unidade_padrao', targetUnidadeId)
          $app.save(record)
          totalUpdated++

          const secName = contaPaiNome.toUpperCase()
          sectionCounts[secName] = (sectionCounts[secName] || 0) + 1
        } catch (updateErr) {
          failedUpdates++
          console.error(
            '[vincular_unidades] Falha ao atualizar registro id=' + recId + ':',
            updateErr,
          )
        }
      }

      if (batch.length < perPage) {
        break
      }
      page++
    }

    const sections = []
    const sectionKeys = Object.keys(sectionCounts)
    for (let k = 0; k < sectionKeys.length; k++) {
      const sName = sectionKeys[k]
      sections.push({
        sectionName: sName,
        updatedCount: sectionCounts[sName],
      })
    }

    sections.sort(function (a, b) {
      return b.updatedCount - a.updatedCount
    })

    return e.json(200, {
      totalProcessed: totalProcessed,
      totalUpdated: totalUpdated,
      totalSkipped: totalSkipped,
      failedUpdates: failedUpdates,
      sections: sections,
    })
  } catch (fatalErr) {
    console.error('[vincular_unidades] Erro catastrófico:', fatalErr)
    return e.json(500, {
      error: 'Erro ao vincular unidades padrão',
      details:
        fatalErr && fatalErr.message
          ? fatalErr.message
          : typeof fatalErr === 'string'
            ? fatalErr
            : 'Erro inesperado no servidor',
    })
  }
})
