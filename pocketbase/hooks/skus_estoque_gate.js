// Hooks para proteção de estoque_atual na coleção "skus"
// STEP 1 — GATE DE UPDATE: rejeita escritas HTTP onde estoque_atual foi alterado.
// Mensagem exata: "Estoque Atual só pode ser alterado por movimentações de estoque"
//
// STEP 2 — GATE DE CREATE: rejeita criação HTTP com estoque_atual > 0.
// Mensagem exata: "Estoque inicial deve ser registrado por uma movimentação de abertura no estoque"
//
// Hooks de REQUEST (onRecordUpdateRequest / onRecordCreateRequest) disparam apenas via API HTTP.
// Gravações internas de hooks, endpoints e migrations não disparam hooks de request.
// Erros logados com prefixo do nome do hook.

onRecordUpdateRequest((e) => {
  try {
    const record = e.record
    if (!record) {
      return e.next()
    }

    let oldEstoque = null
    try {
      if (typeof record.original === 'function' && record.original()) {
        const orig = record.original()
        oldEstoque = orig.get ? orig.get('estoque_atual') : orig.estoque_atual
      } else {
        const currentId = record.id || ''
        if (currentId) {
          const existing = $app.findRecordById('skus', currentId)
          if (existing) {
            oldEstoque = existing.get ? existing.get('estoque_atual') : existing.estoque_atual
          }
        }
      }
    } catch (fetchErr) {
      console.warn(
        '[skus_estoque_gate onRecordUpdateRequest] aviso ao ler registro original:',
        fetchErr,
      )
    }

    const newEstoque = record.get ? record.get('estoque_atual') : record.estoque_atual

    // Normalizar para comparação numérica (null/undefined/'' tratados de forma consistente)
    const oldNum =
      oldEstoque === null || oldEstoque === undefined || oldEstoque === ''
        ? null
        : Number(oldEstoque)
    const newNum =
      newEstoque === null || newEstoque === undefined || newEstoque === ''
        ? null
        : Number(newEstoque)

    let alterado = false
    if (oldNum === null && newNum === null) {
      alterado = false
    } else if (oldNum === null || newNum === null) {
      alterado = true
    } else if (Math.abs(oldNum - newNum) > 0.000001) {
      alterado = true
    }

    if (alterado) {
      throw new BadRequestError('Estoque Atual só pode ser alterado por movimentações de estoque')
    }
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    console.error('[skus_estoque_gate onRecordUpdateRequest] erro inesperado:', err)
    throw err
  }

  return e.next()
}, 'skus')

onRecordCreateRequest((e) => {
  try {
    const record = e.record
    if (!record) {
      return e.next()
    }

    const estoqueVal = record.get ? record.get('estoque_atual') : record.estoque_atual
    const estoqueNum = Number(estoqueVal) || 0

    if (estoqueNum > 0) {
      throw new BadRequestError(
        'Estoque inicial deve ser registrado por uma movimentação de abertura no estoque',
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
    console.error('[skus_estoque_gate onRecordCreateRequest] erro inesperado:', err)
    throw err
  }

  return e.next()
}, 'skus')
