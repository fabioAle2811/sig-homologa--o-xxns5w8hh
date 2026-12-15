// Hooks para a coleção "skus"
// 1. onRecordUpdateRequest: impede alteração do campo "codigo" após a criação
// 2. onRecordCreateRequest: valida que o "codigo" está dentro da faixa do grupo em "mogo_tabela"
// 3. onRecordDeleteRequest: impede exclusão de SKU que tenha SKUs filhos (derivados via item_pai)

onRecordUpdateRequest((e) => {
  try {
    const currentId = e.record.id || (typeof e.record.getId === 'function' ? e.record.getId() : '')
    let oldCodigo = null

    try {
      if (typeof e.record.original === 'function' && e.record.original()) {
        oldCodigo = e.record.original().get('codigo')
      } else if (currentId) {
        const existing = $app.findRecordById('skus', currentId)
        if (existing) {
          oldCodigo = existing.get('codigo')
        }
      }
    } catch (_) {
      if (currentId) {
        try {
          const existing = $app.findRecordById('skus', currentId)
          if (existing) {
            oldCodigo = existing.get('codigo')
          }
        } catch (_) {}
      }
    }

    const newCodigo = e.record.get('codigo')

    if (
      newCodigo !== null &&
      newCodigo !== undefined &&
      oldCodigo !== null &&
      oldCodigo !== undefined &&
      Number(newCodigo) !== Number(oldCodigo)
    ) {
      throw new BadRequestError('O código do item não pode ser alterado após a criação.')
    }
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    console.error('[skus onRecordUpdateRequest unexpected error]', err)
    throw err
  }

  return e.next()
}, 'skus')

onRecordCreateRequest((e) => {
  try {
    // 1. Guard rule: reject creation if natureza is not "Insumo"
    const naturezaVal = e.record.get('natureza')
    let isInsumo = false

    if (naturezaVal) {
      // Check if it's the direct text 'Insumo'
      if (naturezaVal === 'Insumo') {
        isInsumo = true
      } else {
        // Resolve relation ID from 'naturezas' collection
        try {
          const natRecord = $app.findRecordById('naturezas', String(naturezaVal))
          if (natRecord && natRecord.getString('nome') === 'Insumo') {
            isInsumo = true
          }
        } catch (_) {
          // If not found by ID, maybe check if string matches
        }
      }
    }

    if (!isInsumo) {
      throw new BadRequestError(
        'Este item não é um insumo. Produtos devem ser cadastrados na página de Produtos.',
      )
    }

    const codGrupo = Number(e.record.get('cod_grupo'))
    const codigo = Number(e.record.get('codigo'))

    let grupoRecord = null
    try {
      grupoRecord = $app.findFirstRecordByData('mogo_tabela', 'cod_grupo', codGrupo)
    } catch (_) {
      grupoRecord = null
    }

    if (!grupoRecord) {
      throw new BadRequestError(
        'O grupo informado não existe no Plano de Contas. Verifique o código do grupo.',
      )
    }

    const itensDe = Number(grupoRecord.get('itens_de'))
    const itensAte = Number(grupoRecord.get('itens_ate'))
    const grupoNome = grupoRecord.getString('grupo') || String(codGrupo)

    if (isNaN(codigo) || codigo < itensDe || codigo > itensAte) {
      throw new BadRequestError(
        'O código ' +
          codigo +
          ' está fora da faixa do grupo ' +
          grupoNome +
          '. A faixa válida é de ' +
          itensDe +
          ' a ' +
          itensAte +
          '.',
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
    console.error('[skus onRecordCreateRequest unexpected error]', err)
    throw err
  }

  return e.next()
}, 'skus')

onRecordDeleteRequest((e) => {
  try {
    const currentId = e.record.id || (typeof e.record.getId === 'function' ? e.record.getId() : '')

    if (currentId) {
      let childRecords = []
      try {
        const filter = "item_pai = '" + currentId.replace(/'/g, "\\'") + "'"
        childRecords = $app.findRecordsByFilter('skus', filter, '', 0, 0)
      } catch (err) {
        console.error('[skus onRecordDeleteRequest] erro ao buscar SKUs filhos', err)
        childRecords = []
      }

      const count = childRecords.length
      if (count > 0) {
        throw new BadRequestError(
          'Este item possui ' +
            count +
            ' item(ns) derivado(s) vinculado(s). Remova ou reclassifique os itens derivados antes de excluí-lo.',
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
    console.error('[skus onRecordDeleteRequest unexpected error]', err)
    throw err
  }

  return e.next()
}, 'skus')
