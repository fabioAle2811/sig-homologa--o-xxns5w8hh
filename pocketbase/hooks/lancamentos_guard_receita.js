// pocketbase/hooks/lancamentos_guard_receita.js
//
// Cérbero — guard BEFORE create/update na coleção "lancamentos".
//
// REGRA DE NEGÓCIO (Hades VEND-DEB-RECEITA, mig 0277):
// DADO um lançamento manual (sem lote_id) com tipo/natureza = "Debito" em
// conta do grupo "RECEITAS"
// QUANDO não houver descrição E não houver documento
// ENTÃO bloqueia (400): débito em conta de receita sem identificação distorce
// o DRE (a linha "Receita de Vendas" passa a somar créditos − débitos e fica
// maior que a Receita Bruta — caso real 19/10/2026: R$ 118,50 em 1000010
// Vendas Fiado, sem descrição).
//
// Exceção: lançamento com lote_id (automação — consolidador, ingest iFood)
// passa livre: tem dono e régua próprios. Com descrição OU documento, passa.
//
// Restrição JSVM Goja: NENHUMA função/variável top-level pode ser referenciada
// dentro dos callbacks (pool de VM separado) — toda a lógica vive INLINE no
// corpo de cada callback; e.next() em TODO caminho de sucesso.

onRecordCreateRequest((e) => {
  var tipo = String(e.record.get('tipo') || '').trim()
  var natureza = String(e.record.get('natureza') || '').trim()
  if (tipo !== 'Debito' && natureza !== 'Debito') {
    return e.next()
  }
  var contaId = String(e.record.get('conta') || '').trim()
  if (!contaId) {
    return e.next()
  }
  var conta = null
  try {
    conta = $app.findRecordById('plano_contas_itens', contaId)
  } catch (_) {
    conta = null
  }
  if (
    !conta ||
    String(conta.get('grupo') || '')
      .trim()
      .toUpperCase() !== 'RECEITAS'
  ) {
    return e.next()
  }
  var descricao = String(e.record.get('descricao') || '').trim()
  var documento = String(e.record.get('documento') || '').trim()
  var loteId = String(e.record.get('lote_id') || '').trim()
  if (descricao || documento || loteId) {
    return e.next()
  }
  throw new BadRequestError(
    'Débito em conta de receita exige descrição ou documento — confira se a conta está correta (débito em receita distorce o DRE). Regra VEND-DEB-RECEITA.',
  )
}, 'lancamentos')

onRecordUpdateRequest((e) => {
  var tipo = String(e.record.get('tipo') || '').trim()
  var natureza = String(e.record.get('natureza') || '').trim()
  if (tipo !== 'Debito' && natureza !== 'Debito') {
    return e.next()
  }
  var contaId = String(e.record.get('conta') || '').trim()
  if (!contaId) {
    return e.next()
  }
  var conta = null
  try {
    conta = $app.findRecordById('plano_contas_itens', contaId)
  } catch (_) {
    conta = null
  }
  if (
    !conta ||
    String(conta.get('grupo') || '')
      .trim()
      .toUpperCase() !== 'RECEITAS'
  ) {
    return e.next()
  }
  var descricao = String(e.record.get('descricao') || '').trim()
  var documento = String(e.record.get('documento') || '').trim()
  var loteId = String(e.record.get('lote_id') || '').trim()
  if (descricao || documento || loteId) {
    return e.next()
  }
  throw new BadRequestError(
    'Débito em conta de receita exige descrição ou documento — confira se a conta está correta (débito em receita distorce o DRE). Regra VEND-DEB-RECEITA.',
  )
}, 'lancamentos')
