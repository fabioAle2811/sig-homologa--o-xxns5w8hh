// Server-side route: POST /backend/v1/consumos-equipe/cancelar
// Cancela um consumo da equipe: marca status=Cancelado e deleta os movs de baixa
// (origem consumo, documento = consumoId) — o after-delete reverte o saldo.
// Permissão: Admin (role) ou admin no módulo consumo_diario.

routerAdd('POST', '/backend/v1/consumos-equipe/cancelar', (e) => {
  try {
    var info = e.requestInfo()
    var body = (info && info.body) || {}
    var auth = info && info.auth ? info.auth : e.auth

    if (!auth) {
      return e.json(401, { sucesso: false, erro: 'Não autorizado. Faça login para continuar.' })
    }

    var userRole = String((auth.getString ? auth.getString('role') : auth.role) || '').trim()
    var isAdminRole = userRole === 'Admin'
    var nivel = ''
    try {
      var permRecord = $app.findFirstRecordByData(
        'permissoes',
        'user',
        auth.id,
        'modulo',
        'consumo_diario',
      )
      if (permRecord) nivel = String(permRecord.getString('nivel') || '').trim()
    } catch (_) {
      nivel = ''
    }

    if (!isAdminRole && nivel !== 'admin') {
      return e.json(403, {
        sucesso: false,
        erro: 'Somente Admin pode cancelar um consumo registrado.',
      })
    }

    var consumoId = String(body.consumo_id || body.id || '').trim()
    if (!consumoId) {
      return e.json(400, { sucesso: false, erro: 'consumo_id é obrigatório.' })
    }

    var consumo = null
    try {
      consumo = $app.findRecordById('consumos_equipe', consumoId)
    } catch (_) {
      consumo = null
    }
    if (!consumo) {
      return e.json(404, { sucesso: false, erro: 'Consumo não encontrado.' })
    }
    if (String(consumo.getString('status') || '') === 'Cancelado') {
      return e.json(200, { sucesso: true, ja_cancelado: true, consumo_id: consumoId })
    }

    // 14/12/2026 — regra Hades "Movimento de estoque não se apaga": as baixas do consumo
    // recebem ESTORNO (sinal contrário, mesma data) em vez de serem apagadas.
    var movsDeletados = 0
    try {
      var movs = $app.findRecordsByFilter(
        'movimentacoes_estoque',
        'origem = "consumo" && documento = {:doc}',
        '',
        500,
        0,
        { doc: consumoId },
      )
      for (var i = 0; i < movs.length; i++) {
        try {
          var movCanE = movs[i]
          // Movimento não se apaga (regra Hades 14/12/2026): estorno com sinal, mesma data.
          var eCnT = movCanE.getString('tipo')
          if (eCnT !== 'ajuste' && eCnT !== 'estorno') {
            var eCnDoc = 'estorno_' + movCanE.id
            var eCnJa = $app.findRecordsByFilter(
              'movimentacoes_estoque',
              'documento = {:d} && tipo = "estorno"',
              '',
              1,
              0,
              { d: eCnDoc },
            )
            if (!eCnJa || eCnJa.length === 0) {
              var eCnQ = Number(movCanE.get('quantidade')) || 0
              var eCnRec = new Record($app.findCollectionByNameOrId('movimentacoes_estoque'))
              eCnRec.set('item_tipo', movCanE.getString('item_tipo'))
              if (movCanE.getString('item_tipo') === 'produto') {
                eCnRec.set('item_produto', movCanE.getString('item_produto'))
              } else {
                eCnRec.set('item_sku', movCanE.getString('item_sku'))
              }
              eCnRec.set('tipo', 'estorno')
              eCnRec.set('origem', movCanE.getString('origem') || 'nfe')
              eCnRec.set('quantidade', eCnT === 'baixa' ? eCnQ : -eCnQ)
              eCnRec.set('filial', movCanE.getString('filial'))
              eCnRec.set('data', movCanE.get('data'))
              eCnRec.set('unidade', movCanE.getString('unidade'))
              eCnRec.set('documento', eCnDoc)
              eCnRec.set(
                'observacao',
                'Estorno do movimento ' +
                  movCanE.id +
                  ' (' +
                  eCnT +
                  ' ' +
                  eCnQ +
                  '): ' +
                  'consumo ' +
                  consumoId +
                  ' cancelado.',
              )
              $app.save(eCnRec)
            }
          }
          movsDeletados++
        } catch (_) {}
      }
    } catch (_) {}

    consumo.set('status', 'Cancelado')
    $app.save(consumo)

    return e.json(200, {
      sucesso: true,
      consumo_id: consumoId,
      movs_deletados: movsDeletados,
    })
  } catch (errGeral) {
    console.error('[consumos_equipe/cancelar] erro inesperado:', errGeral)
    return e.json(500, { sucesso: false, erro: 'Erro inesperado ao cancelar o consumo.' })
  }
})
