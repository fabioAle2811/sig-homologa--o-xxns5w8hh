// Hooks para a colecao "produto_insumos"
// HOOK 1 — BEFORE-CREATE  (valida tipo/vinculo do componente)
// HOOK 2 — BEFORE-UPDATE  (valida tipo/vinculo do componente)
// HOOK 3 — BEFORE-DELETE  (audita exclusao)
//
// REMOVIDO EM 06/12/2026: os 3 handlers onRecordAfter*Success que escreviam
// `produtos.custo_medio`. Aquele campo era um espelho do custo da ficha, e o
// unico consumo dele (um fallback em src/lib/ficha-tecnica-custo.ts) foi
// removido com Delta 0 medido: 0 de 9 fichas mudavam de custo sem ele.
// O custo agora e SEMPRE resolvido ao vivo a partir dos SKUs, em
// ficha-tecnica-custo.ts. Nao reintroduzir escrita em custo_medio aqui.

onRecordCreateRequest((e) => {
  try {
    const itemTipo = e.record.getString('item_tipo')
    const skuId = e.record.getString('sku_id')
    const produtoComponenteId = e.record.getString('produto_componente_id')
    const produtoId = e.record.getString('produto_id')
    const quantidade = e.record.get('quantidade')

    // 1. Validar que item_tipo é "sku" ou "produto"
    if (itemTipo !== 'sku' && itemTipo !== 'produto') {
      throw new BadRequestError('O tipo do item deve ser sku ou produto.')
    }

    // 2. Se item_tipo é "sku"
    if (itemTipo === 'sku') {
      if (!skuId || skuId.trim() === '') {
        throw new BadRequestError('Informe o insumo vinculado a este componente.')
      }
      if (produtoComponenteId && produtoComponenteId.trim() !== '') {
        throw new BadRequestError(
          'Componentes do tipo sku nao devem ter produto componente vinculado.',
        )
      }
    }

    // 3. Se item_tipo é "produto"
    if (itemTipo === 'produto') {
      if (!produtoComponenteId || produtoComponenteId.trim() === '') {
        throw new BadRequestError('Informe o produto componente vinculado.')
      }
      if (skuId && skuId.trim() !== '') {
        throw new BadRequestError('Componentes do tipo produto nao devem ter insumo vinculado.')
      }
    }

    // 4. Validar que produto_id foi informado
    if (!produtoId || produtoId.trim() === '') {
      throw new BadRequestError('Informe o produto pai.')
    }

    // 5. Buscar produto pai na coleção "produtos"
    let paiRecord = null
    try {
      paiRecord = $app.findRecordById('produtos', produtoId.trim())
    } catch (_) {
      paiRecord = null
    }

    if (!paiRecord) {
      throw new BadRequestError('O produto pai informado nao existe.')
    }

    const tipoPai = paiRecord.getString('tipo')
    if (tipoPai === 'Revenda') {
      throw new BadRequestError(
        'Produtos de revenda nao possuem ficha tecnica. O custo e definido pelo custo de compra.',
      )
    }

    if (tipoPai === 'Producao') {
      // Produtos de produção aceitam insumos (sku) e produtos preparados/sub-produtos (produto)
      if (itemTipo !== 'sku' && itemTipo !== 'produto') {
        throw new BadRequestError(
          'Produtos de producao devem ter insumos (sku) ou produtos preparados em sua ficha tecnica.',
        )
      }
    }

    if (tipoPai === 'Composto') {
      if (itemTipo !== 'produto') {
        throw new BadRequestError(
          'Produtos compostos devem ter outros produtos (tipo produto) em sua ficha tecnica, nao insumos.',
        )
      }
    }

    // 6. Se item_tipo é "produto", validar que não é componente de si mesmo
    if (itemTipo === 'produto' && produtoComponenteId) {
      if (produtoComponenteId.trim() === produtoId.trim()) {
        throw new BadRequestError('Um produto nao pode ser componente de si mesmo.')
      }
    }

    // 7. Validar quantidade positiva (> 0)
    const qtdNum = Number(quantidade)
    if (
      quantidade === null ||
      quantidade === undefined ||
      quantidade === '' ||
      isNaN(qtdNum) ||
      qtdNum <= 0
    ) {
      throw new BadRequestError('A quantidade deve ser maior que zero.')
    }

    // 8. Checar duplicidade em produto_insumos
    try {
      let filter = "produto_id = '" + produtoId.trim().replace(/'/g, "\\'") + "'"
      if (itemTipo === 'sku') {
        filter += " && item_tipo = 'sku' && sku_id = '" + skuId.trim().replace(/'/g, "\\'") + "'"
      } else {
        filter +=
          " && item_tipo = 'produto' && produto_componente_id = '" +
          produtoComponenteId.trim().replace(/'/g, "\\'") +
          "'"
      }
      const existing = $app.findRecordsByFilter('produto_insumos', filter, '', 1, 0)
      if (existing && existing.length > 0) {
        throw new BadRequestError('Este componente ja existe na ficha tecnica deste produto.')
      }
    } catch (err) {
      if (
        err instanceof BadRequestError ||
        (err && err.name === 'BadRequestError') ||
        (err && err.status === 400)
      ) {
        throw err
      }
      console.error('[produto_insumos onRecordCreateRequest check duplicate error]', err)
    }
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    console.error('[produto_insumos onRecordCreateRequest unexpected error]', err)
    throw err
  }

  return e.next()
}, 'produto_insumos')

onRecordUpdateRequest((e) => {
  try {
    const currentId = e.record.id || ''
    let oldRecord = null

    try {
      if (typeof e.record.original === 'function' && e.record.original()) {
        oldRecord = e.record.original()
      } else if (currentId) {
        oldRecord = $app.findRecordById('produto_insumos', currentId)
      }
    } catch (_) {
      if (currentId) {
        try {
          oldRecord = $app.findRecordById('produto_insumos', currentId)
        } catch (_) {}
      }
    }

    if (oldRecord) {
      const oldProdutoId = oldRecord.getString('produto_id')
      const newProdutoId = e.record.getString('produto_id')
      if ((oldProdutoId || '') !== (newProdutoId || '')) {
        throw new BadRequestError(
          'O produto pai nao pode ser alterado. Exclua o componente e crie um novo se necessario.',
        )
      }

      const oldItemTipo = oldRecord.getString('item_tipo')
      const newItemTipo = e.record.getString('item_tipo')
      if ((oldItemTipo || '') !== (newItemTipo || '')) {
        throw new BadRequestError('O tipo do item nao pode ser alterado apos a criacao.')
      }

      const oldSkuId = oldRecord.getString('sku_id')
      const newSkuId = e.record.getString('sku_id')
      if ((oldSkuId || '') !== (newSkuId || '')) {
        throw new BadRequestError('O insumo vinculado nao pode ser alterado apos a criacao.')
      }

      const oldProdutoComp = oldRecord.getString('produto_componente_id')
      const newProdutoComp = e.record.getString('produto_componente_id')
      if ((oldProdutoComp || '') !== (newProdutoComp || '')) {
        throw new BadRequestError(
          'O produto componente vinculado nao pode ser alterado apos a criacao.',
        )
      }
    }

    // Validar quantidade positiva (> 0)
    const quantidade = e.record.get('quantidade')
    const qtdNum = Number(quantidade)
    if (
      quantidade === null ||
      quantidade === undefined ||
      quantidade === '' ||
      isNaN(qtdNum) ||
      qtdNum <= 0
    ) {
      throw new BadRequestError('A quantidade deve ser maior que zero.')
    }
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    console.error('[produto_insumos onRecordUpdateRequest unexpected error]', err)
    throw err
  }

  return e.next()
}, 'produto_insumos')

onRecordDeleteRequest((e) => {
  try {
    const currentId = e.record.id || ''
    const produtoId = e.record.getString('produto_id')
    const itemTipo = e.record.getString('item_tipo')
    const componenteId =
      itemTipo === 'sku'
        ? e.record.getString('sku_id')
        : e.record.getString('produto_componente_id')

    console.log(
      '[produto_insumos onRecordDeleteRequest audit]',
      JSON.stringify({
        id: currentId,
        produto_id: produtoId,
        item_tipo: itemTipo,
        componente_id: componenteId,
        timestamp: new Date().toISOString(),
      }),
    )
  } catch (err) {
    console.error('[produto_insumos onRecordDeleteRequest unexpected error]', err)
  }

  return e.next()
}, 'produto_insumos')
