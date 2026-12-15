onRecordUpdateRequest((e) => {
  try {
    const currentId = e.record.getId()
    const existing = $app.findRecordById('mogo_tabela', currentId)

    const newCodGrupo = e.record.get('cod_grupo')
    const oldCodGrupo = existing.get('cod_grupo')
    if (
      newCodGrupo !== null &&
      oldCodGrupo !== null &&
      Number(newCodGrupo) !== Number(oldCodGrupo)
    ) {
      throw new BadRequestError(
        'O código do grupo não pode ser alterado após a criação. Exclua o grupo e crie um novo se necessário.',
      )
    }

    const newCodChave = e.record.get('cod_chave')
    const oldCodChave = existing.get('cod_chave')
    if (
      newCodChave !== null &&
      oldCodChave !== null &&
      Number(newCodChave) !== Number(oldCodChave)
    ) {
      throw new BadRequestError('A chave contábil não pode ser alterada após a criação.')
    }

    const itensDe = Number(e.record.get('itens_de'))
    const itensAte = Number(e.record.get('itens_ate'))
    const codGrupo = Number(e.record.get('cod_grupo'))
    const codChave = Number(e.record.get('cod_chave'))

    if (itensDe >= itensAte) {
      throw new BadRequestError('O início da faixa deve ser menor que o fim.')
    }

    if (itensDe !== codGrupo + 1) {
      throw new BadRequestError(
        'O início da faixa deve ser o código do grupo mais 1 (ex: se o grupo é ' +
          codGrupo +
          ', o início deve ser ' +
          (codGrupo + 1) +
          ').',
      )
    }

    // Check collision with cod_grupo and overlap with sibling records in the same cod_chave
    let siblings = []
    try {
      const filter =
        'cod_chave = ' + codChave + " && id != '" + currentId.replace(/'/g, "\\'") + "'"
      siblings = $app.findRecordsByFilter('mogo_tabela', filter, 'cod_grupo', 0, 0)
    } catch (err) {
      console.error(
        '[mogo_tabela onRecordUpdateRequest] erro ao buscar irmãos para overlap check',
        err,
      )
      siblings = []
    }

    // 1. Validação rigorosa: itens_ate deve ser estritamente menor que o cod_grupo de qualquer outro grupo com cod_grupo maior
    for (let i = 0; i < siblings.length; i++) {
      const sib = siblings[i]
      const sibCodGrupo = Number(sib.get('cod_grupo'))
      const sibGrupo = sib.getString('grupo') || String(sibCodGrupo)

      if (sibCodGrupo > codGrupo && itensAte >= sibCodGrupo) {
        throw new BadRequestError(
          'O fim da faixa invadiu o código identificador do grupo seguinte ' +
            sibGrupo +
            '. O limite deve ser ' +
            (sibCodGrupo - 1) +
            '.',
        )
      }
    }

    // 2. Validação de overlap de faixas de itens
    for (let i = 0; i < siblings.length; i++) {
      const sib = siblings[i]
      const sibDe = Number(sib.get('itens_de'))
      const sibAte = Number(sib.get('itens_ate'))
      const sibGrupo = sib.getString('grupo') || sib.get('cod_grupo')

      if (itensDe <= sibAte && itensAte >= sibDe) {
        throw new BadRequestError(
          'A faixa informada invade o grupo ' + sibGrupo + '. Ajuste o código inicial ou final.',
        )
      }
    }
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    console.error('[mogo_tabela onRecordUpdateRequest unexpected error]', err)
    throw err
  }

  return e.next()
}, 'mogo_tabela')

onRecordDeleteRequest((e) => {
  try {
    const codGrupo = Number(e.record.get('cod_grupo'))

    let linkedSkus = []
    try {
      linkedSkus = $app.findRecordsByFilter('skus', 'cod_grupo = ' + codGrupo, '', 0, 0)
    } catch (err) {
      console.error('[mogo_tabela onRecordDeleteRequest] erro ao buscar skus vinculados', err)
      linkedSkus = []
    }

    if (linkedSkus.length > 0) {
      throw new BadRequestError(
        'Este grupo possui ' +
          linkedSkus.length +
          ' insumo(s) vinculado(s). Reclassifique todos os insumos para outro grupo antes de excluí-lo.',
      )
    }
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    console.error('[mogo_tabela onRecordDeleteRequest unexpected error]', err)
    throw err
  }

  return e.next()
}, 'mogo_tabela')

onRecordUpdate((e) => {
  try {
    // 1. Depth guard contra loops infinitos
    const currentDepth = Number(e.get('__mogo_depth') || 0)
    if (currentDepth >= 3) {
      console.warn(
        '[mogo_tabela onRecordUpdate] Limite de profundidade recursiva atingido (depth=' +
          currentDepth +
          ') para id=' +
          (e.record ? e.record.getId() : 'desconhecido') +
          '. Abortando recálculo em cascata.',
      )
      return e.next()
    }

    // 2. Otimização do recálculo: só executar se a faixa realmente mudou
    let rangeChanged = true
    try {
      const orig = e.record.original()
      if (orig) {
        const oldDe = Number(orig.get('itens_de'))
        const oldAte = Number(orig.get('itens_ate'))
        const newDe = Number(e.record.get('itens_de'))
        const newAte = Number(e.record.get('itens_ate'))
        if (oldDe === newDe && oldAte === newAte) {
          rangeChanged = false
        }
      }
    } catch (_) {
      rangeChanged = true
    }

    if (!rangeChanged) {
      return e.next()
    }

    // 3. Recálculo das faixas com fail-open
    try {
      const codChave = Number(e.record.get('cod_chave'))
      let siblings = []
      try {
        siblings = $app.findRecordsByFilter(
          'mogo_tabela',
          'cod_chave = ' + codChave,
          'itens_de',
          0,
          0,
        )
      } catch (err) {
        console.error(
          '[mogo_tabela onRecordUpdate] erro ao buscar irmãos para recálculo de faixa',
          err,
        )
        siblings = []
      }

      // Ordenação por itens_de para recálculo de faixas
      siblings.sort((a, b) => Number(a.get('itens_de')) - Number(b.get('itens_de')))

      for (let i = 0; i < siblings.length - 1; i++) {
        const current = siblings[i]
        const next = siblings[i + 1]

        // A fórmula de recálculo: o itens_ate do grupo anterior deve ser igual ao cod_grupo do próximo grupo menos 1 (next.cod_grupo - 1)
        const nextCodGrupo = Number(next.get('cod_grupo'))
        const expectedItensAte = nextCodGrupo - 1
        const currentItensAte = Number(current.get('itens_ate'))

        if (currentItensAte !== expectedItensAte) {
          current.set('itens_ate', expectedItensAte)
          const currentItensDe = Number(current.get('itens_de'))
          current.set('limite_itens', expectedItensAte - currentItensDe + 1)
          try {
            $app.save(current)
          } catch (saveErr) {
            console.error(
              '[mogo_tabela onRecordUpdate] erro ao salvar ajuste de faixa para id=' +
                current.getId(),
              saveErr,
            )
          }
        }
      }
    } catch (recalcErr) {
      console.error(
        '[mogo_tabela onRecordUpdate] erro no recálculo em cascata (fail-open)',
        recalcErr,
      )
    }
  } catch (err) {
    console.error('[mogo_tabela onRecordUpdate unexpected error]', err)
  }

  return e.next()
}, 'mogo_tabela')

onRecordCreate((e) => {
  try {
    // 1. Depth guard contra loops infinitos
    const currentDepth = Number(e.get('__mogo_depth') || 0)
    if (currentDepth >= 3) {
      console.warn(
        '[mogo_tabela onRecordCreate] Limite de profundidade recursiva atingido (depth=' +
          currentDepth +
          ') para id=' +
          (e.record ? e.record.getId() : 'desconhecido') +
          '. Abortando recálculo em cascata.',
      )
      return e.next()
    }

    // 2. Recálculo das faixas com fail-open
    try {
      const codChave = Number(e.record.get('cod_chave'))
      let siblings = []
      try {
        siblings = $app.findRecordsByFilter(
          'mogo_tabela',
          'cod_chave = ' + codChave,
          'itens_de',
          0,
          0,
        )
      } catch (err) {
        console.error(
          '[mogo_tabela onRecordCreate] erro ao buscar irmãos para recálculo de faixa',
          err,
        )
        siblings = []
      }

      // Ordenação por itens_de para recálculo de faixas
      siblings.sort((a, b) => Number(a.get('itens_de')) - Number(b.get('itens_de')))

      for (let i = 0; i < siblings.length - 1; i++) {
        const current = siblings[i]
        const next = siblings[i + 1]

        // A fórmula de recálculo: o itens_ate do grupo anterior deve ser igual ao cod_grupo do próximo grupo menos 1 (next.cod_grupo - 1)
        const nextCodGrupo = Number(next.get('cod_grupo'))
        const expectedItensAte = nextCodGrupo - 1
        const currentItensAte = Number(current.get('itens_ate'))

        if (currentItensAte !== expectedItensAte) {
          current.set('itens_ate', expectedItensAte)
          const currentItensDe = Number(current.get('itens_de'))
          current.set('limite_itens', expectedItensAte - currentItensDe + 1)
          try {
            $app.save(current)
          } catch (saveErr) {
            console.error(
              '[mogo_tabela onRecordCreate] erro ao salvar ajuste de faixa para id=' +
                current.getId(),
              saveErr,
            )
          }
        }
      }
    } catch (recalcErr) {
      console.error(
        '[mogo_tabela onRecordCreate] erro no recálculo em cascata (fail-open)',
        recalcErr,
      )
    }
  } catch (err) {
    console.error('[mogo_tabela onRecordCreate unexpected error]', err)
  }

  return e.next()
}, 'mogo_tabela')
