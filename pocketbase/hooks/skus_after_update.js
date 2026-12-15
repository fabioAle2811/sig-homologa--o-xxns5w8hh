// Hook AFTER-UPDATE para a coleção "skus"
// Sincroniza alterações de classificação (grupo) para plano_contas_itens e skus.plano_conta_pai

onRecordAfterUpdateSuccess((e) => {
  try {
    const record = e.record
    if (!record) {
      return e.next ? e.next() : undefined
    }

    // 1. Obter o valor atual do grupo
    const newGrupoRaw =
      typeof record.getString === 'function'
        ? record.getString('grupo')
        : record.get
          ? record.get('grupo')
          : record.grupo
    const newGrupo = (newGrupoRaw || '').trim()

    // Obter o valor anterior do grupo através de original()
    let oldGrupoRaw = ''
    try {
      if (typeof record.original === 'function' && record.original()) {
        const orig = record.original()
        oldGrupoRaw =
          typeof orig.getString === 'function'
            ? orig.getString('grupo')
            : orig.get
              ? orig.get('grupo')
              : orig.grupo
      }
    } catch (_) {
      oldGrupoRaw = ''
    }
    const oldGrupo = (oldGrupoRaw || '').trim()

    // Se grupo não foi alterado, sair imediatamente (evita loops infinitos)
    if (newGrupo === oldGrupo) {
      return e.next ? e.next() : undefined
    }

    if (!newGrupo) {
      return e.next ? e.next() : undefined
    }

    // 2. Localizar a nova seção em plano_contas_itens onde nome == newGrupo (case-insensitive) e tipo == "Sintetica"
    let matchingSection = null
    try {
      // Usar filtro PocketBase para buscar tipo = 'Sintetica'
      // O operador ~ em PocketBase é case-insensitive contains, ou = para igualdade
      // Para garantir case-insensitive exact match seguro, buscamos candidatas com tipo = 'Sintetica'
      const escapedGrupo = newGrupo.replace(/'/g, "\\'")
      const filter = "tipo = 'Sintetica' && nome ~ '" + escapedGrupo + "'"
      const candidates = $app.findRecordsByFilter('plano_contas_itens', filter, 'codigo', 50, 0)

      if (candidates && candidates.length > 0) {
        for (let i = 0; i < candidates.length; i++) {
          const cand = candidates[i]
          const candNome = (
            typeof cand.getString === 'function'
              ? cand.getString('nome')
              : cand.get
                ? cand.get('nome')
                : cand.nome || ''
          ).trim()
          if (candNome.toLowerCase() === newGrupo.toLowerCase()) {
            matchingSection = cand
            break
          }
        }
      }

      // Se não encontrou por contains, tentar busca exata direta no filtro
      if (!matchingSection) {
        try {
          const exactFilter = "tipo = 'Sintetica' && nome = '" + escapedGrupo + "'"
          const exactList = $app.findRecordsByFilter(
            'plano_contas_itens',
            exactFilter,
            'codigo',
            1,
            0,
          )
          if (exactList && exactList.length > 0) {
            matchingSection = exactList[0]
          }
        } catch (_) {}
      }
    } catch (queryErr) {
      console.warn(
        '[skus_after_update] Erro ao consultar seção Sintetica em plano_contas_itens:',
        queryErr,
      )
      matchingSection = null
    }

    // 3. Se nenhuma seção correspondente for encontrada, logar aviso e sair
    if (!matchingSection) {
      console.warn(
        '[skus_after_update] Nenhuma seção Sintetica encontrada em plano_contas_itens correspondente ao grupo: "' +
          newGrupo +
          '". Mantendo classificação anterior.',
      )
      return e.next ? e.next() : undefined
    }

    const sectionId =
      matchingSection.id ||
      (typeof matchingSection.getId === 'function' ? matchingSection.getId() : '')
    const sectionNome =
      typeof matchingSection.getString === 'function'
        ? matchingSection.getString('nome')
        : matchingSection.get
          ? matchingSection.get('nome')
          : matchingSection.nome || ''
    const sectionCodigo = matchingSection.get
      ? matchingSection.get('codigo')
      : matchingSection.codigo

    const skuId = record.id || (typeof record.getId === 'function' ? record.getId() : '')

    // 4. Se a seção foi encontrada:
    // a. Atualizar o registro skus: definir plano_conta_pai para o ID da seção encontrada.
    // Passar apenas plano_conta_pai para não alterar outros campos.
    try {
      const currentPlanoPai =
        typeof record.getString === 'function'
          ? record.getString('plano_conta_pai')
          : record.get
            ? record.get('plano_conta_pai')
            : record.plano_conta_pai

      if (currentPlanoPai !== sectionId && skuId) {
        // Carregar o registro fresco para atualizar apenas o campo plano_conta_pai
        const skuToUpdate = $app.findRecordById('skus', skuId)
        if (skuToUpdate) {
          skuToUpdate.set('plano_conta_pai', sectionId)
          $app.save(skuToUpdate)
        }
      }
    } catch (updateSkuErr) {
      console.warn(
        '[skus_after_update] Erro ao atualizar plano_conta_pai no SKU id=' + skuId + ':',
        updateSkuErr,
      )
    }

    // b. Localizar o registro plano_contas_itens onde origem_id == skuId e origem_tipo == 'insumo'
    let espelhoRecord = null
    try {
      if (skuId) {
        const espelhoFilter =
          "origem_tipo = 'insumo' && origem_id = '" + skuId.replace(/'/g, "\\'") + "'"
        const espelhoList = $app.findRecordsByFilter('plano_contas_itens', espelhoFilter, '', 1, 0)
        if (espelhoList && espelhoList.length > 0) {
          espelhoRecord = espelhoList[0]
        }
      }
    } catch (espelhoQueryErr) {
      console.warn(
        '[skus_after_update] Erro ao buscar espelho plano_contas_itens para SKU id=' + skuId + ':',
        espelhoQueryErr,
      )
      espelhoRecord = null
    }

    // c. Se encontrado, atualizar o registro em plano_contas_itens:
    // set conta_pai, conta_pai_nome, conta_pai_codigo. Passar APENAS esses 3 campos.
    if (espelhoRecord) {
      try {
        espelhoRecord.set('conta_pai', sectionId)
        espelhoRecord.set('conta_pai_nome', sectionNome)
        espelhoRecord.set('conta_pai_codigo', sectionCodigo)
        $app.save(espelhoRecord)
      } catch (saveEspelhoErr) {
        console.warn(
          '[skus_after_update] Erro ao atualizar espelho em plano_contas_itens id=' +
            (espelhoRecord.id || '') +
            ':',
          saveEspelhoErr,
        )
      }
    } else {
      // d. Se não encontrado, logar warning e sair silenciosamente
      console.warn(
        '[skus_after_update] Nenhum registro espelho em plano_contas_itens encontrado para SKU id=' +
          skuId +
          ' (origem_tipo=insumo).',
      )
    }
  } catch (err) {
    // 5. Wrap all in try/catch — log and continue, never throw
    console.error('[skus_after_update] Erro inesperado no hook after update:', err)
  }

  return e.next ? e.next() : undefined
}, 'skus')
