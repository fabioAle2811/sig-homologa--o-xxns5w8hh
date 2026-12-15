// Hooks para a coleção "produtos"
// HOOK 1 — BEFORE-CREATE
// HOOK 2 — BEFORE-UPDATE
// HOOK 3 — BEFORE-DELETE

onRecordCreateRequest((e) => {
  try {
    const codigo = e.record.get('codigo')
    const tipo = e.record.getString('tipo')
    const fornecedor = e.record.getString('fornecedor')
    const custoCompra = e.record.get('custo_compra')
    const unidadeCompra = e.record.getString('unidade_compra')
    const origem = e.record.getString('origem')
    const filialId = e.record.getString('filial_id')
    const filialOrigemId = e.record.getString('filial_origem_id')
    const planoContaPai = e.record.getString('plano_conta_pai')
    const precoVenda = e.record.get('preco_venda')

    // 1. codigo inteiro positivo
    const codigoNum = Number(codigo)
    if (isNaN(codigoNum) || !Number.isInteger(codigoNum) || codigoNum <= 0) {
      throw new BadRequestError('O codigo do produto deve ser um numero inteiro positivo.')
    }

    // 2. codigo não pode já existir em produtos
    let existingProduto = null
    try {
      existingProduto = $app.findFirstRecordByData('produtos', 'codigo', codigoNum)
    } catch (_) {
      existingProduto = null
    }

    if (existingProduto) {
      throw new BadRequestError('O codigo informado ja existe. Use outro codigo.')
    }

    // 3. tipo deve ser "Producao", "Revenda" ou "Composto"
    const validTipos = ['Producao', 'Revenda', 'Composto']
    if (!validTipos.includes(tipo)) {
      throw new BadRequestError('O tipo deve ser Producao, Revenda ou Composto.')
    }

    // 4. Validação baseada no tipo
    if (tipo === 'Revenda') {
      // fornecedor NAO e exigido aqui (12/12/2026): o produto espelho nasce do
      // Plano Gerencial de Contas ("Nova Conta") SEM dado de compra — o
      // formulario do Plano nem tem campo de fornecedor. Dado comercial vive no
      // editor do produto, onde e preenchido depois (fluxo ja existente). Igual
      // ao custo_compra, ja liberado (media movel das compras).

      // custo_compra NAO e exigido aqui (11/12/2026): e calculado
      // automaticamente pelas compras vinculadas (media movel de 4 meses),
      // então um produto novo de revenda nasce sem custo e o salvar não pode
      // travar por isso.

      // unidade de compra NAO e exigida aqui (12/12/2026), pelo mesmo motivo do
      // fornecedor: o caminho do Plano cria o espelho sem dado de compra e a
      // unidade é preenchida depois no editor do produto.

      // Validar existência da relação em unidades_medida (só se informada)
      if (unidadeCompra && unidadeCompra.trim() !== '') {
        let unidadeRecord = null
        try {
          unidadeRecord = $app.findRecordById('unidades_medida', unidadeCompra.trim())
        } catch (_) {
          unidadeRecord = null
        }
        if (!unidadeRecord) {
          throw new BadRequestError('A unidade de compra selecionada nao e valida.')
        }
      }
    } else {
      // Producao ou Composto
      if (fornecedor && fornecedor.trim() !== '') {
        throw new BadRequestError(
          'Produtos de producao ou compostos nao devem ter fornecedor direto. O fornecedor vive no nivel do insumo.',
        )
      }

      if (
        tipo === 'Composto' &&
        custoCompra !== null &&
        custoCompra !== undefined &&
        custoCompra !== '' &&
        Number(custoCompra) > 0
      ) {
        throw new BadRequestError(
          'Produtos de producao ou compostos nao tem custo de compra direto. O custo e calculado pela ficha tecnica.',
        )
      }
    }

    // 5. Validação de origem e filial_origem_id
    if (origem === 'Transferencia') {
      if (!filialOrigemId || filialOrigemId.trim() === '') {
        throw new BadRequestError(
          'A filial de origem deve ser informada para produtos de transferencia.',
        )
      }
      if (filialOrigemId.trim() === (filialId || '').trim()) {
        throw new BadRequestError(
          'A filial de origem deve ser diferente da filial de destino para produtos de transferencia.',
        )
      }
    } else if (origem === 'Interno' || origem === 'Externo') {
      if (filialOrigemId && filialOrigemId.trim() !== '') {
        throw new BadRequestError('Produtos internos ou externos nao devem ter filial de origem.')
      }
    }

    // 6. plano_conta_pai obrigatório e validação com plano_contas_itens
    if (!planoContaPai || planoContaPai.trim() === '') {
      throw new BadRequestError('O produto deve estar vinculado a uma conta do Plano de Contas.')
    }

    let contaPaiRecord = null
    try {
      contaPaiRecord = $app.findRecordById('plano_contas_itens', planoContaPai.trim())
    } catch (_) {
      contaPaiRecord = null
    }

    if (!contaPaiRecord) {
      throw new BadRequestError(
        'O produto deve ser vinculado a uma conta Sintetica de nivel 3 do Plano de Contas.',
      )
    }

    const paiNivel = Number(contaPaiRecord.get('nivel'))
    const paiTipo = contaPaiRecord.getString('tipo')
    if (paiNivel !== 3 || paiTipo !== 'Sintetica') {
      throw new BadRequestError(
        'O produto deve ser vinculado a uma conta Sintetica de nivel 3 do Plano de Contas.',
      )
    }

    // 7. preco_venda opcional; se informado, não pode ser negativo ou NaN
    if (precoVenda !== null && precoVenda !== undefined && precoVenda !== '') {
      const precoNum = Number(precoVenda)
      if (isNaN(precoNum) || precoNum < 0) {
        throw new BadRequestError('O preco de venda nao pode ser negativo.')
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
    console.error('[produtos onRecordCreateRequest unexpected error]', err)
    throw err
  }

  return e.next()
}, 'produtos')

onRecordUpdateRequest((e) => {
  try {
    const currentId = e.record.id || ''
    let oldRecord = null

    try {
      if (typeof e.record.original === 'function' && e.record.original()) {
        oldRecord = e.record.original()
      } else if (currentId) {
        oldRecord = $app.findRecordById('produtos', currentId)
      }
    } catch (_) {
      if (currentId) {
        try {
          oldRecord = $app.findRecordById('produtos', currentId)
        } catch (_) {}
      }
    }

    if (oldRecord) {
      const oldCodigo = oldRecord.get('codigo')
      const newCodigo = e.record.get('codigo')
      if (
        newCodigo !== null &&
        newCodigo !== undefined &&
        oldCodigo !== null &&
        oldCodigo !== undefined &&
        Number(newCodigo) !== Number(oldCodigo)
      ) {
        throw new BadRequestError('O codigo do produto nao pode ser alterado apos a criacao.')
      }

      const oldTipo = oldRecord.getString('tipo')
      const newTipo = e.record.getString('tipo')
      if (oldTipo && newTipo && oldTipo !== newTipo) {
        throw new BadRequestError(
          'O tipo do produto nao pode ser alterado apos a criacao. Exclua e crie um novo se necessario.',
        )
      }

      const oldPlanoPai = oldRecord.getString('plano_conta_pai')
      const newPlanoPai = e.record.getString('plano_conta_pai')
      if ((oldPlanoPai || '') !== (newPlanoPai || '')) {
        throw new BadRequestError(
          'A conta pai do Plano de Contas nao pode ser alterada apos a criacao.',
        )
      }

      const oldFilial = oldRecord.getString('filial_id')
      const newFilial = e.record.getString('filial_id')
      if ((oldFilial || '') !== (newFilial || '')) {
        throw new BadRequestError('A filial do produto nao pode ser alterada apos a criacao.')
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
    console.error('[produtos onRecordUpdateRequest unexpected error]', err)
    throw err
  }

  return e.next()
}, 'produtos')

onRecordDeleteRequest((e) => {
  try {
    const currentId = e.record.id || ''

    if (currentId) {
      let linkedRecords = []
      try {
        const filter = "produto_id = '" + currentId.replace(/'/g, "\\'") + "'"
        linkedRecords = $app.findRecordsByFilter('produto_insumos', filter, '', 0, 0)
      } catch (err) {
        // Coleção ainda não existe ou query falhou -> fail-open
        linkedRecords = []
      }

      const count = linkedRecords ? linkedRecords.length : 0
      if (count > 0) {
        throw new BadRequestError(
          'Este produto possui itens vinculados em sua ficha tecnica. Remova os vinculos antes de exclui-lo.',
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
    console.error('[produtos onRecordDeleteRequest unexpected error]', err)
    throw err
  }

  return e.next()
}, 'produtos')
