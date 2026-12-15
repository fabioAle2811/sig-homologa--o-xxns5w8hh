// pocketbase/hooks/lancamentos_vinculo_gate.js
//
// Gate de proteção na coleção "lancamentos":
// Cerca de vínculo duplicado no backend para lançamentos de estoque.
//
// REGRAS DE NEGÓCIO:
// 1. Um lançamento NÃO pode ter sku E produto preenchidos simultaneamente — rejeitar (HTTP 400)
//    qualquer create/update via API HTTP que tente isso, vindo de qualquer caminho.
// 2. A exceção legítima de EDIÇÃO deve continuar possível: quando o usuário edita um lançamento
//    e troca o item vinculado (retirando um e colocando outro na MESMA operação — payload que
//    remove o antigo e grava o novo), o estado final resultante terá apenas um preenchido e é permitido.
//    O que a cerca impede é o estado final com os dois preenchidos simultaneamente.
// 3. O auto-link via conta espelho N4 (em lancamentos_custo_movel.js) continua só preenchendo quando ambos vazios.
// 4. Mensagem de erro em PT-BR:
//    "Um lançamento só pode estar vinculado a um item de estoque (insumo ou produto), nunca aos dois."
//
// JSVM Goja:
// - Callbacks de request isolados.
// - Nenhuma variável/função top-level referenciada dentro dos callbacks.
// - e.next() em todo caminho de sucesso.

onRecordCreateRequest((e) => {
  try {
    var record = e.record
    if (!record) {
      return e.next()
    }

    var skuVal = String(
      (record.getString ? record.getString('sku') : record.get ? record.get('sku') : record.sku) ||
        '',
    ).trim()

    var produtoVal = String(
      (record.getString
        ? record.getString('produto')
        : record.get
          ? record.get('produto')
          : record.produto) || '',
    ).trim()

    if (skuVal && produtoVal) {
      throw new BadRequestError(
        'Um lançamento só pode estar vinculado a um item de estoque (insumo ou produto), nunca aos dois.',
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
    console.error('[lancamentos_vinculo_gate onRecordCreateRequest] erro inesperado:', err)
    throw err
  }

  return e.next()
}, 'lancamentos')

onRecordUpdateRequest((e) => {
  try {
    var record = e.record
    if (!record) {
      return e.next()
    }

    var skuVal = String(
      (record.getString ? record.getString('sku') : record.get ? record.get('sku') : record.sku) ||
        '',
    ).trim()

    var produtoVal = String(
      (record.getString
        ? record.getString('produto')
        : record.get
          ? record.get('produto')
          : record.produto) || '',
    ).trim()

    if (skuVal && produtoVal) {
      throw new BadRequestError(
        'Um lançamento só pode estar vinculado a um item de estoque (insumo ou produto), nunca aos dois.',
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
    console.error('[lancamentos_vinculo_gate onRecordUpdateRequest] erro inesperado:', err)
    throw err
  }

  return e.next()
}, 'lancamentos')
