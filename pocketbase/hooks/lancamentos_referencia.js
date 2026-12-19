// POST /backend/v1/lancamentos/referencia — referencia de custo/valor de uma linha.
// CUSTO: valor_peso_kg vs mediana das compras do PROPRIO SKU (4 meses fechados).
// VALOR: acumulado do mes da conta vs mediana de 6 meses fechados.
// Regua: borda = max(10%, 2*CV), alerta = max(20%, 4*CV); 10/20 e PISO.
// Guardas 13/11: agrupar por SKU; cortar no ULTIMO MES FECHADO; respeitar o toggle.
// 19/12: amostra SOMA as filiais (a filial e pivo de preferencia, nao filtro).
routerAdd('POST', '/backend/v1/lancamentos/referencia', (e) => {
  try {
    var info = e.requestInfo()
    var auth = info && info.auth ? info.auth : e.auth
    if (!auth) {
      return e.json(401, { message: 'Não autorizado. Faça login para continuar.' })
    }
    var body = info.body || {}
    var MIN_AMOSTRAS_SKU = 3
    var MIN_MESES_CONTA = 4
    var JANELA_SKU_MESES = 4
    var JANELA_CONTA_MESES = 6
    var PISO_BORDA = 0.1
    var PISO_ALERTA = 0.2
    function s(v) {
      return String(v === null || v === undefined ? '' : v).trim()
    }
    function media(lista) {
      if (!lista.length) return 0
      var soma = 0
      for (var i = 0; i < lista.length; i++) soma += lista[i]
      return soma / lista.length
    }
    function mediana(lista) {
      if (!lista.length) return 0
      var copia = lista.slice().sort(function (a, b) {
        return a - b
      })
      var meio = Math.floor(copia.length / 2)
      return copia.length % 2 ? copia[meio] : (copia[meio - 1] + copia[meio]) / 2
    }
    function desvioPadrao(lista) {
      if (lista.length < 2) return 0
      var m = media(lista)
      var acc = 0
      for (var i = 0; i < lista.length; i++) acc += (lista[i] - m) * (lista[i] - m)
      return Math.sqrt(acc / lista.length)
    }
    function arred(v, casas) {
      var f = Math.pow(10, casas)
      return Math.round((Number(v) || 0) * f) / f
    }
    function ultimoMesFechado(agora) {
      var y = agora.getUTCFullYear()
      var m = agora.getUTCMonth() + 1
      m -= 1
      if (m === 0) {
        m = 12
        y -= 1
      }
      return y + '-' + (m < 10 ? '0' + m : '' + m)
    }
    function janelaMeses(fim, n) {
      var partes = fim.split('-')
      var y = Number(partes[0])
      var m = Number(partes[1])
      var out = []
      for (var i = 0; i < n; i++) {
        out.unshift(y + '-' + (m < 10 ? '0' + m : '' + m))
        m -= 1
        if (m === 0) {
          m = 12
          y -= 1
        }
      }
      return out
    }
    function classificar(desvioAbs, borda, alerta) {
      if (desvioAbs >= alerta) return 'alerta'
      if (desvioAbs >= borda) return 'borda'
      return 'normal'
    }
    function reguaDe(valores) {
      var m = media(valores)
      var cv = m > 0 ? desvioPadrao(valores) / m : 0
      return {
        cv: cv,
        borda: Math.max(PISO_BORDA, 2 * cv),
        alerta: Math.max(PISO_ALERTA, 4 * cv),
      }
    }
    var contaId = s(body.conta_id)
    if (!contaId) {
      return e.json(400, {
        message: 'Informe a conta da linha para calcular a referência.',
        motivo: 'conta_id_obrigatorio',
      })
    }
    var itemId = s(body.item_id)
    var itemTipo = s(body.item_tipo)
    var filialId = s(body.filial_id)
    var valorInformado = Number(body.valor || 0)
    if (isNaN(valorInformado)) valorInformado = 0
    var conta = null
    try {
      conta = $app.findRecordById('plano_contas_itens', contaId)
    } catch (err) {
      return e.json(404, {
        message: 'Conta do plano não encontrada.',
        motivo: 'conta_nao_encontrada',
      })
    }
    var contaResumo = {
      id: conta.id,
      codigo: s(conta.getString('codigo')),
      nome: s(conta.getString('nome')),
      comportamento: s(conta.getString('comportamento_item')),
    }
    var apura = conta.get('apura_custo_medio') === true
    var nivelConta = Number(conta.get('nivel') || 0)
    if (!apura) {
      // REGRA DO DONO (19/12/2026): quem apura custo medio e ITEM do Plano = N4.
      // A mensagem diz o NIVEL, senao o operador nao distingue cadastro de dado.
      return e.json(200, {
        sucesso: true,
        referencia: null,
        motivo: 'conta_nao_apura_custo_medio',
        nivel_conta: nivelConta,
        mensagem:
          'Esta conta nao apura custo medio (nivel ' +
          nivelConta +
          '): so item do plano (N4) tem regua. Aponte o item para a N4 dele.',
        conta: contaResumo,
      })
    }
    var agora = new Date()
    var fim = ultimoMesFechado(agora)
    var mesCorrente = (function () {
      var y = agora.getUTCFullYear()
      var m = agora.getUTCMonth() + 1
      return y + '-' + (m < 10 ? '0' + m : '' + m)
    })()
    if (itemTipo === 'sku' && itemId) {
      var mesesSku = janelaMeses(fim, JANELA_SKU_MESES)
      var desdeSku = mesesSku[0] + '-01 00:00:00'
      // AMOSTRA DO ITEM, SOMANDO AS FILIAIS (19/12/2026).
      // A regua era contada POR FILIAL: item com 2 compras em cada filial caia em
      // historico_insuficiente embora tivesse 4 (caso Manteiga 3013111, que mostrava
      // "sem historico" no lote). O preco de compra e do ITEM — a filial e dimensao
      // de LANCAMENTO, nao de referencia. Medido: 11% dos SKUs com 3+ compras no
      // total perdiam a referencia so por esse recorte.
      // O recorte da FILIAL DA LINHA continua sendo calculado e, quando tem amostra
      // suficiente, e o PREFERIDO (SD e Spazio tem patamares de preco distintos).
      var filtroSku =
        'sku = {:sku} && ativo = true && valor_peso_kg > 0 && data_competencia >= {:desde}'
      var compras = []
      try {
        compras = $app.findRecordsByFilter('lancamentos', filtroSku, '-data_competencia', 500, 0, {
          sku: itemId,
          desde: desdeSku,
        })
      } catch (err) {
        compras = []
      }
      var precosTodos = []
      var precosFilial = []
      for (var i = 0; i < compras.length; i++) {
        var v = Number(compras[i].get('valor_peso_kg') || 0)
        if (!(v > 0)) continue
        precosTodos.push(v)
        if (filialId && s(compras[i].getString('filial')) === filialId) precosFilial.push(v)
      }
      var recorte = 'item'
      var precos = precosTodos
      if (filialId && precosFilial.length >= MIN_AMOSTRAS_SKU) {
        precos = precosFilial
        recorte = 'filial'
      }
      if (precos.length < MIN_AMOSTRAS_SKU) {
        return e.json(200, {
          sucesso: true,
          referencia: null,
          motivo: 'historico_insuficiente',
          amostras: precosTodos.length,
          amostras_todas_filiais: precosTodos.length,
          minimo: MIN_AMOSTRAS_SKU,
          nivel_conta: nivelConta,
          mensagem:
            'Historico de ' +
            precosTodos.length +
            ' compra(s) somando as filiais; minimo ' +
            MIN_AMOSTRAS_SKU +
            '.',
          conta: contaResumo,
        })
      }
      var refCusto = mediana(precos)
      var rCusto = reguaDe(precos)
      var statusCusto = 'sem_valor'
      var desvioCusto = null
      if (valorInformado > 0 && refCusto > 0) {
        desvioCusto = (valorInformado - refCusto) / refCusto
        statusCusto = classificar(Math.abs(desvioCusto), rCusto.borda, rCusto.alerta)
      }
      var msgCusto = null
      if (statusCusto === 'alerta') {
        msgCusto = 'Valor fora do padrao deste item: confira antes de salvar.'
      } else if (statusCusto === 'borda') {
        msgCusto = 'Valor acima do padrao deste item.'
      }
      return e.json(200, {
        sucesso: true,
        motor: 'custo',
        referencia: arred(refCusto, 2),
        unidade: 'R$/kg',
        regua: {
          borda: arred(rCusto.borda, 4),
          alerta: arred(rCusto.alerta, 4),
          cv: arred(rCusto.cv, 4),
        },
        amostras: precos.length,
        amostras_todas_filiais: precosTodos.length,
        amostras_filial: precosFilial.length,
        recorte: recorte,
        nivel_conta: nivelConta,
        janela_meses: JANELA_SKU_MESES,
        janela: mesesSku,
        valor_informado: valorInformado > 0 ? valorInformado : null,
        desvio: desvioCusto === null ? null : arred(desvioCusto, 4),
        status: statusCusto,
        mensagem: msgCusto,
        conta: contaResumo,
      })
    }
    var mesesConta = janelaMeses(fim, JANELA_CONTA_MESES)
    // ultimo dia REAL do mes (fim+'-31' capturava 10/11 e 10/12 como outubro)
    var ultimoDiaFim = (function (ym) {
      var p = ym.split('-')
      var yy = Number(p[0])
      var mm = Number(p[1])
      var d = new Date(Date.UTC(yy, mm, 0))
      return ym + '-' + (d.getUTCDate() < 10 ? '0' : '') + d.getUTCDate()
    })(fim)
    var paramsConta = {
      conta: contaId,
      desde: mesesConta[0] + '-01 00:00:00',
      ate: ultimoDiaFim + ' 23:59:59.999Z',
    }
    var filtroConta =
      'conta = {:conta} && ativo = true && valor > 0 && ' +
      'data_competencia >= {:desde} && data_competencia <= {:ate} && ' +
      '(is_rateio_master != true || is_rateio_master = null)'
    if (filialId) {
      filtroConta += ' && filial = {:filial}'
      paramsConta.filial = filialId
    }
    var linhas = []
    try {
      linhas = $app.findRecordsByFilter(
        'lancamentos',
        filtroConta,
        '-data_competencia',
        4000,
        0,
        paramsConta,
      )
    } catch (err) {
      linhas = []
    }
    var porMes = {}
    for (var j = 0; j < linhas.length; j++) {
      var dc = s(linhas[j].getString('data_competencia')).slice(0, 7)
      if (!dc) continue
      porMes[dc] = (porMes[dc] || 0) + Number(linhas[j].get('valor') || 0)
    }
    var totais = []
    for (var k = 0; k < mesesConta.length; k++) {
      if (porMes[mesesConta[k]] !== undefined) totais.push(porMes[mesesConta[k]])
    }
    var paramsCorr = {
      conta: contaId,
      desde: mesCorrente + '-01 00:00:00',
      ateCorr: mesCorrente + '-31 23:59:59.999Z',
    }
    var filtroCorr =
      'conta = {:conta} && ativo = true && valor > 0 && ' +
      'data_competencia >= {:desde} && data_competencia <= {:ateCorr} && ' +
      '(is_rateio_master != true || is_rateio_master = null)'
    if (filialId) {
      filtroCorr += ' && filial = {:filial}'
      paramsCorr.filial = filialId
    }
    var corrente = 0
    try {
      var corr = $app.findRecordsByFilter('lancamentos', filtroCorr, '', 1000, 0, paramsCorr)
      for (var c1 = 0; c1 < corr.length; c1++) {
        corrente += Number(corr[c1].get('valor') || 0)
      }
    } catch (err) {
      corrente = 0
    }
    if (totais.length < MIN_MESES_CONTA) {
      return e.json(200, {
        sucesso: true,
        referencia: null,
        motivo: 'historico_insuficiente',
        meses: totais.length,
        minimo: MIN_MESES_CONTA,
        nivel_conta: nivelConta,
        mensagem:
          'Historico de ' + totais.length + ' mes(es) fechado(s); minimo ' + MIN_MESES_CONTA + '.',
        conta: contaResumo,
      })
    }
    var refConta = mediana(totais)
    var rConta = reguaDe(totais)
    var statusConta = 'sem_valor'
    var desvioConta = null
    // PROJECAO: o que o mes FICARIA se esta linha fosse salva. Sem isso o motor
    // VALOR ignorava o valor digitado e nunca acendia nada (defeito 13/11).
    var projetado = corrente + (valorInformado > 0 ? valorInformado : 0)
    if (projetado > 0 && refConta > 0) {
      desvioConta = (projetado - refConta) / refConta
      statusConta = classificar(Math.abs(desvioConta), rConta.borda, rConta.alerta)
    }
    var msgConta = null
    if (statusConta === 'alerta') {
      msgConta = 'Consumo do mes fora do padrao desta conta: confira antes de salvar.'
    } else if (statusConta === 'borda') {
      msgConta = 'Consumo do mes acima do padrao desta conta.'
    }
    return e.json(200, {
      sucesso: true,
      motor: 'valor',
      referencia: arred(refConta, 2),
      unidade: 'R$/mes',
      acumulado_mes: arred(corrente, 2),
      projetado_mes: arred(projetado, 2),
      regua: {
        borda: arred(rConta.borda, 4),
        alerta: arred(rConta.alerta, 4),
        cv: arred(rConta.cv, 4),
      },
      meses: totais.length,
      nivel_conta: nivelConta,
      janela_meses: JANELA_CONTA_MESES,
      janela: mesesConta,
      desvio: desvioConta === null ? null : arred(desvioConta, 4),
      status: statusConta,
      mensagem: msgConta,
      conta: contaResumo,
    })
  } catch (err) {
    console.error('[lancamentos/referencia] erro:', err)
    return e.json(500, { message: 'Erro ao calcular a referência de custo médio.' })
  }
})
