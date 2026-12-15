// Server-side route: GET /backend/v1/estoque/saldo
// Saldo de estoque POR FILIAL derivado do FILME (movimentacoes_estoque) — Decisão 1 do
// debate Inventário×Contagem (02/11) + segmentação por filial (demanda do Fábio 04/11).
//
// Query: ?item_tipo=sku|produto&item_id=<id>&filial=<id|todas>&data=YYYY-MM-DD
// - filial=todas → retorna quebra por filial + total (soma).
// - data default = hoje 23:59:59.999 (posição histórica na data).
// Cálculo: soma sinalizada dos movs até a data (entrada/estorno soma, baixa subtrai,
// ajuste usa saldo_resultante como reposicionamento — mesma régua do Kardex).
// Auth: usuário logado.
//
// 19/12/2026 — CADEIA CORRIDA POR (ITEM, FILIAL):
// o bloco include_movs somava TODAS as filiais numa cadeia única, mesmo com o card
// exibindo a posição de UMA filial. Caso Manteiga 3013111: card 4,987 (SD), Spazio
// 9,987, e o modal mostrava 9,979 = 15,0000 − baixas de uma filial só — um número que
// não existe em nenhuma filial nem no total. Agora a cadeia roda por filial e o
// movimento carrega o saldo da SUA filial. O total continua sendo o que era.
//
// Regras JSVM: helpers inline, try/catch, sem escopo top-level referenciado em callbacks.

routerAdd('GET', '/backend/v1/estoque/saldo', (e) => {
  try {
    var info = e.requestInfo()
    var auth = info && info.auth ? info.auth : e.auth
    if (!auth) {
      return e.json(401, { sucesso: false, erro: 'Não autorizado. Faça login para continuar.' })
    }

    var q = info.query || {}
    var itemTipo = String(q.item_tipo || '').trim()
    var itemId = String(q.item_id || '').trim()
    var filialParam = String(q.filial || 'todas').trim()
    var dataParam = String(q.data || '').trim()

    if (!itemId || (itemTipo !== 'sku' && itemTipo !== 'produto')) {
      return e.json(400, {
        sucesso: false,
        erro: 'Informe item_tipo (sku|produto) e item_id.',
      })
    }

    var dataFim = ''
    if (/^\d{4}-\d{2}-\d{2}$/.test(dataParam)) {
      dataFim = dataParam + ' 23:59:59.999Z'
    } else {
      dataFim = new Date().toISOString().replace('Z', '').split('.')[0]
      // garantir fim do dia de hoje
      try {
        var dNow = new Date()
        dataFim =
          dNow.getFullYear() +
          '-' +
          ('0' + (dNow.getMonth() + 1)).slice(-2) +
          '-' +
          ('0' + dNow.getDate()).slice(-2) +
          ' 23:59:59.999Z'
      } catch (_) {}
    }

    var filialLower = filialParam.toLowerCase()
    var campo = itemTipo === 'sku' ? 'item_sku' : 'item_produto'
    var filtro = campo + ' = {:item} && data <= {:dataFim}'
    var params = { item: itemId, dataFim: dataFim }
    if (filialLower !== 'todas' && filialParam !== '') {
      filtro += ' && filial = {:filial}'
      params.filial = filialParam
    }

    var movs = []
    try {
      movs = $app.findRecordsByFilter('movimentacoes_estoque', filtro, 'data,created', 0, 0, params)
    } catch (errMovs) {
      console.error('[estoque/saldo] erro ao buscar movs:', errMovs)
      return e.json(500, { sucesso: false, erro: 'Erro ao consultar o filme de estoque.' })
    }

    // Sinal: entrada/estorno/correcao somam, baixa subtrai, ajuste reposiciona.
    // `quantidade` é SEMPRE positiva no filme, exceto correcao (com sinal).
    // FASE 3 (14/12/2026) — regra Hades "Corte do inventário": o ajuste de origem
    // inventario é ÂNCORA da filial; movimento não-inventário com dia <= dia da âncora
    // é ABSORVIDO (não move saldo). Mesma régua de /estoque/saldos-filial.
    var porFilial = {}
    var ancoraFilial = {}
    var absorvidos = {}
    var total = 0
    for (var i = 0; i < movs.length; i++) {
      var m = movs[i]
      var tipo = String(m.getString('tipo') || '').trim()
      var origemMov = String(m.getString('origem') || '').trim()
      var qtd = Number(m.get('quantidade')) || 0
      var fil = String(m.getString('filial') || 'sem_filial')
      var sRes = m.get('saldo_resultante')
      var diaMov = String(m.getString('data') || '').slice(0, 10)

      if (!porFilial[fil]) porFilial[fil] = 0

      if (tipo === 'ajuste' && origemMov === 'inventario') {
        porFilial[fil] = sRes !== null && sRes !== undefined && sRes !== '' ? Number(sRes) || 0 : 0
        ancoraFilial[fil] = diaMov
        continue
      }
      if (ancoraFilial[fil] && diaMov && diaMov <= ancoraFilial[fil]) {
        absorvidos[m.id] = true
        continue
      }

      if (tipo === 'entrada' || tipo === 'estorno' || tipo === 'correcao') {
        porFilial[fil] += qtd
      } else if (tipo === 'baixa') {
        porFilial[fil] -= qtd
      } else if (tipo === 'ajuste') {
        // ajuste legado (anterior a 14/12): reposicionamento absoluto
        if (sRes !== null && sRes !== undefined && sRes !== '') {
          porFilial[fil] = Number(sRes) || 0
        } else {
          porFilial[fil] -= qtd
        }
      }
    }

    var includeMovs = String(q.include_movs || '').trim() === '1'
    var saldosMov = {}
    if (includeMovs) {
      // CADEIA CORRIDA POR FILIAL (19/12/2026).
      // Cada movimento recebe o saldo acumulado DA SUA FILIAL até ele, na ordem
      // cronológica (data, created). Nunca a soma de todas as filiais: isso fazia o
      // modal do Kardex exibir um saldo que não existe.
      var acumPorFilial = {}
      var ancoraCadeia = {}
      for (var k = 0; k < movs.length; k++) {
        var mk = movs[k]
        var tk = String(mk.getString('tipo') || '').trim()
        var ok = String(mk.getString('origem') || '').trim()
        var qk = Number(mk.get('quantidade')) || 0
        var srk = mk.get('saldo_resultante')
        var fk = String(mk.getString('filial') || 'sem_filial')
        var dk = String(mk.getString('data') || '').slice(0, 10)

        if (acumPorFilial[fk] === undefined || acumPorFilial[fk] === null) acumPorFilial[fk] = 0

        if (tk === 'ajuste' && ok === 'inventario') {
          acumPorFilial[fk] = srk !== null && srk !== undefined && srk !== '' ? Number(srk) || 0 : 0
          ancoraCadeia[fk] = dk
        } else if (ancoraCadeia[fk] && dk && dk <= ancoraCadeia[fk]) {
          // absorvido pelo inventário: a linha aparece, o saldo não muda
        } else if (tk === 'entrada' || tk === 'estorno' || tk === 'correcao') {
          acumPorFilial[fk] += qk
        } else if (tk === 'baixa') {
          acumPorFilial[fk] -= qk
        } else if (tk === 'ajuste') {
          if (srk !== null && srk !== undefined && srk !== '') {
            acumPorFilial[fk] = Number(srk) || 0
          } else {
            acumPorFilial[fk] -= qk
          }
        }
        saldosMov[mk.id] = Math.round(acumPorFilial[fk] * 1000) / 1000
      }
    }

    var filiais = []
    for (var f in porFilial) {
      var saldoArred = Math.round(porFilial[f] * 1000) / 1000
      filiais.push({ filial: f, saldo: saldoArred })
      total += saldoArred
    }

    // Se filialParam for específica (diferente de 'todas'), o total retornado
    // deve ser exatamente o saldo daquela filial, e não a soma (que coincide quando
    // o filtro de movs já restringiu, mas preserva a semântica de filial única).
    var totalFinal = Math.round(total * 1000) / 1000
    if (filialLower !== 'todas' && filialParam !== '') {
      if (porFilial[filialParam] !== undefined) {
        totalFinal = Math.round(porFilial[filialParam] * 1000) / 1000
      } else {
        totalFinal = 0
      }
    }

    var respPayload = {
      sucesso: true,
      item_tipo: itemTipo,
      item_id: itemId,
      data: dataFim,
      filiais: filiais,
      total: totalFinal,
      movs_considerados: movs.length,
      cadeia_por_filial: true,
      absorvidos_pelo_corte: Object.keys(absorvidos),
    }
    if (includeMovs) {
      respPayload.saldos_mov = saldosMov
    }

    return e.json(200, respPayload)
  } catch (errGeral) {
    console.error('[estoque/saldo] erro inesperado:', errGeral)
    return e.json(500, { sucesso: false, erro: 'Erro inesperado ao calcular o saldo.' })
  }
})
