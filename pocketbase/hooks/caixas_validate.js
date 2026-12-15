// pocketbase/hooks/caixas_validate.js
//
// Hook BEFORE create na coleção "caixas"
//
// REGRA DE NEGÓCIO:
// Não permitir abrir um novo caixa se já existir um caixa com status "aberto" para a mesma filial.
// Rejeita com o erro em PT-BR: "Já existe um caixa aberto para esta filial."

onRecordCreateRequest((e) => {
  var rawFilial = e.record.get('filial')
  var filial = typeof rawFilial === 'string' ? rawFilial.trim() : ''
  var status = (e.record.getString('status') || 'aberto').trim()

  if (filial && status === 'aberto') {
    var existingOpen = null
    try {
      var safeFilial = String(filial).replace(/\\/g, '\\\\').replace(/"/g, '\\"')
      var filterExpr = 'filial = "' + safeFilial + '" && status = "aberto"'
      existingOpen = $app.findFirstRecordByFilter('caixas', filterExpr)
    } catch (_) {
      existingOpen = null
    }

    if (existingOpen) {
      throw new BadRequestError('Já existe um caixa aberto para esta filial.')
    }
  }

  return e.next()
}, 'caixas')
