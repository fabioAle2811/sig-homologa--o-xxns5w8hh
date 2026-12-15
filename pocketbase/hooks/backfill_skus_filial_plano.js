// Server-side route: POST /backend/v1/backfill-skus-filial-plano
// Backfill one-time idempotente para preencher filial_id e plano_conta_pai em SKUs ativos.
// Requer autenticação ($apis.requireAuth()) e papel admin/dono (verificado no handler).

routerAdd(
  'POST',
  '/backend/v1/backfill-skus-filial-plano',
  (e) => {
    try {
      // AUTORIZAÇÃO: exige login e papel de administrador/dono
      var authRecord = e.requestInfo().auth
      if (!authRecord) {
        return e.json(401, { error: 'Não autenticado.' })
      }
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
        return e.json(403, { error: 'Sem permissão para executar o backfill.' })
      }

      // STEP 1 — Encontrar filial Matriz GSD
      let matrizGsdId = null
      try {
        const filiais = $app.findRecordsByFilter(
          'filiais',
          "nome ~ 'Matriz GSD' && ativa = true",
          '',
          0,
          0,
        )
        if (filiais && filiais.length > 0) {
          // Encontrar o registro que contém 'Matriz GSD' (case-insensitive)
          for (let i = 0; i < filiais.length; i++) {
            const f = filiais[i]
            const nomeFilial = (f.getString('nome') || '').trim().toLowerCase()
            if (nomeFilial.includes('matriz gsd')) {
              matrizGsdId = f.id
              break
            }
          }
        }
      } catch (errFilial) {
        console.error('[backfill-skus-filial-plano] Erro ao buscar filial Matriz GSD:', errFilial)
      }

      if (!matrizGsdId) {
        return e.json(400, {
          error: 'Filial Matriz GSD nao encontrada. Crie a filial antes de rodar o backfill.',
        })
      }

      // STEP 2 — Construir mapa de lookup de plano_contas_itens onde nivel == 3
      const planoContasMap = {}
      try {
        const planoItens = $app.findRecordsByFilter('plano_contas_itens', 'nivel = 3', '', 0, 0)
        for (let i = 0; i < planoItens.length; i++) {
          const item = planoItens[i]
          const cod = item.get('codigo')
          if (cod !== null && cod !== undefined && cod !== '') {
            planoContasMap[String(cod)] = item.id
          }
        }
      } catch (errPlano) {
        console.error(
          '[backfill-skus-filial-plano] Erro ao buscar plano_contas_itens nivel 3:',
          errPlano,
        )
        return e.json(500, {
          error: 'Erro interno ao consultar itens do Plano de Contas.',
        })
      }

      // STEP 3 — Processar SKUs onde ativo é true
      let activeSkus = []
      try {
        activeSkus = $app.findRecordsByFilter('skus', 'ativo = true', 'codigo', 0, 0)
      } catch (errSkus) {
        console.error('[backfill-skus-filial-plano] Erro ao buscar skus ativos:', errSkus)
        return e.json(500, {
          error: 'Erro interno ao consultar SKUs ativos.',
        })
      }

      let totalProcessed = 0
      let filledFilial = 0
      let filledPlano = 0
      let alreadyHasFilial = 0
      let alreadyHasPlano = 0
      let planoNotFound = 0
      let updated = 0
      let skipped = 0
      const errors = []

      for (let i = 0; i < activeSkus.length; i++) {
        const skuRecord = activeSkus[i]
        totalProcessed++

        const skuCodigo = skuRecord.get('codigo')
        const skuCodGrupo = skuRecord.get('cod_grupo')

        try {
          let changed = false

          // a. Verificar se filial_id já está preenchido
          const currentFilialId = skuRecord.getString('filial_id')
          if (currentFilialId && currentFilialId.trim() !== '') {
            alreadyHasFilial++
          } else {
            skuRecord.set('filial_id', matrizGsdId)
            filledFilial++
            changed = true
          }

          // b. Verificar se plano_conta_pai já está preenchido
          const currentPlanoContaPai = skuRecord.getString('plano_conta_pai')
          if (currentPlanoContaPai && currentPlanoContaPai.trim() !== '') {
            alreadyHasPlano++
          } else {
            const codGrupoKey =
              skuCodGrupo !== null && skuCodGrupo !== undefined ? String(skuCodGrupo) : ''
            const matchingPlanoId = codGrupoKey ? planoContasMap[codGrupoKey] : null

            if (matchingPlanoId) {
              skuRecord.set('plano_conta_pai', matchingPlanoId)
              filledPlano++
              changed = true
            } else {
              console.warn(
                '[backfill-skus-filial-plano] Plano de contas nivel 3 nao encontrado para SKU codigo=' +
                  skuCodigo +
                  ', cod_grupo=' +
                  skuCodGrupo,
              )
              planoNotFound++
            }
          }

          // c. Se filial_id OU plano_conta_pai foi alterado, salvar o registro via SDK do Skip Cloud
          if (changed) {
            $app.save(skuRecord)
            updated++
          } else {
            // d. Se nenhum dos dois campos precisou ser alterado
            skipped++
          }
        } catch (itemErr) {
          let motivo = 'Erro ao atualizar SKU.'
          if (itemErr && itemErr.message) {
            motivo = itemErr.message
          } else if (typeof itemErr === 'string') {
            motivo = itemErr
          }
          console.error(
            '[backfill-skus-filial-plano] Falha no SKU codigo=' + skuCodigo + ':',
            itemErr,
          )
          errors.push({
            codigo: skuCodigo,
            motivo: motivo,
          })
        }
      }

      const summary =
        'Backfill concluido: ' +
        filledFilial +
        ' filiais preenchidas, ' +
        filledPlano +
        ' planos preenchidos, ' +
        errors.length +
        ' erros.'

      return e.json(200, {
        totalProcessed: totalProcessed,
        filledFilial: filledFilial,
        filledPlano: filledPlano,
        alreadyHasFilial: alreadyHasFilial,
        alreadyHasPlano: alreadyHasPlano,
        planoNotFound: planoNotFound,
        updated: updated,
        skipped: skipped,
        errors: errors,
        summary: summary,
      })
    } catch (fatalErr) {
      console.error('[backfill-skus-filial-plano fatal error]', fatalErr)
      return e.json(500, {
        error: 'Erro interno ao executar o backfill de SKUs para filial e plano de contas.',
      })
    }
  },
  $apis.requireAuth(),
)
