// pocketbase/hooks/compras_necessidade_endpoint.js
//
// GET /backend/v1/compras/necessidade?filial=<id>  — MOTOR DA LISTA DE COMPRAS, fase 1.
//
// Regra Hades "Necessidade de compra por filial (fase 1: fórmula da planilha)":
//   ESTOQUE  = última contagem (Semanal/Mensal, Finalizada/Conferida) da filial
//              + movimentos do filme da filial com dia POSTERIOR ao da contagem;
//              sem contagem: saldo derivado do filme (sinalizado).
//   REGULAR  = max(0, arredonda 1 casa (Mínimo + Dia × dias_cobertura − ESTOQUE))
//   COMPRAR  = 0 se REGULAR = 0 ou REGULAR <= 10% da Econômica; senão max(REGULAR, Econômica)
//   (fórmulas conferidas nas planilhas: Santo Disco 6 dias e 0,10; Spazio 7 dias e 0,12 —
//   dias_cobertura e tolerancia_lote vêm de cada parâmetro)
// CONSUMO REAL (calibração, 14/12/2026): média diária das saídas de consumo dos últimos 28
// dias da filial — baixas de venda (ficha técnica), consumo da equipe e perda, líquidas de
// estornos — na unidade de contagem. Só informa: o cálculo continua usando o "Dia" do
// parâmetro até a fase 2. Item sem ficha técnica não tem baixa de venda e sai 0.
// AGRUPAMENTO: fornecedor do parâmetro > grupo de compra da planilha > fornecedor do cadastro.
// Tudo na UNIDADE DE CONTAGEM do item (a do tablet e da planilha). O filme está na
// unidade de consumo: converte pelo mesmo fator da contagem (contagens_ajuste_estoque):
// unidades iguais → 1; diferentes → FCE se ≠ 1, senão FCCE; fator 0/ausente → 1.
// O inventário (ajuste origem inventario) depois da contagem ancora o saldo.
// Filial sempre por id. Só lê.
// Acesso: Admin ou Gestor logado; chave de sonda (somente leitura) também.

routerAdd('GET', '/backend/v1/compras/necessidade', (e) => {
  try {
    const info = e.requestInfo()
    const auth = info && info.auth ? info.auth : e.auth
    let viaSonda = false
    try {
      const bruto = String($secrets.get('SONDA_CHAVE') || '')
      const partes = bruto.split('|')
      const enviada = String(e.request.header.get('X-Sonda-Chave') || '')
      viaSonda =
        !!partes[0] &&
        partes[0].length >= 32 &&
        enviada === partes[0] &&
        Number(partes[1] || 0) > Date.now()
    } catch (_) {
      viaSonda = false
    }
    if (!auth && !viaSonda) return e.json(401, { sucesso: false, erro: 'Faça login.' })
    if (!viaSonda) {
      const role = String(auth.getString('role') || '').trim()
      if (role !== 'Admin' && role !== 'Gestor') {
        return e.json(403, { sucesso: false, erro: 'Lista de Compras: acesso de Admin ou Gestor.' })
      }
    }

    const q = info.query || {}
    const filialId = String(q.filial || '').trim()
    if (!filialId) return e.json(400, { sucesso: false, erro: 'Informe a filial (id).' })
    let filial = null
    try {
      filial = $app.findRecordById('filiais', filialId)
    } catch (_) {
      return e.json(400, { sucesso: false, erro: 'Filial não existe no cadastro.' })
    }
    if (filial.getBool('sem_estoque_proprio')) {
      return e.json(400, {
        sucesso: false,
        erro: filial.getString('nome') + ' não tem estoque próprio.',
      })
    }

    const r3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000
    // janela de 28 dias inteiros terminando ontem (horário de São Paulo)
    const spAgora = new Date(Date.now() - 3 * 3600 * 1000)
    const diaIso = (dt) => dt.toISOString().slice(0, 10)
    const hoje = diaIso(spAgora)
    const inicio28 = diaIso(new Date(spAgora.getTime() - 28 * 86400000))
    const params = $app.findRecordsByFilter(
      'parametros_reposicao',
      'filial = {:f} && ativo = true',
      '',
      0,
      0,
      { f: filialId },
    )

    const nomesFornecedor = {}
    const nomeFornecedor = (id) => {
      if (!id) return ''
      if (nomesFornecedor[id] !== undefined) return nomesFornecedor[id]
      let n = ''
      try {
        n = $app.findRecordById('fornecedores', id).getString('nome')
      } catch (_) {
        n = ''
      }
      nomesFornecedor[id] = n
      return n
    }

    const itens = []
    let semContagem = 0
    let comCompra = 0
    for (let i = 0; i < params.length; i++) {
      const p = params[i]
      const tipo = p.getString('item_tipo')
      const itemId = tipo === 'produto' ? p.getString('item_produto') : p.getString('item_sku')
      if (!itemId) continue
      const campo = tipo === 'produto' ? 'item_produto' : 'item_sku'
      let item = null
      try {
        item = $app.findRecordById(tipo === 'produto' ? 'produtos' : 'skus', itemId)
      } catch (_) {
        continue
      }

      // fator contagem -> consumo (mesma régua de contagens_ajuste_estoque)
      let fator = 1
      let unidade = ''
      if (tipo === 'sku') {
        const uCont = String(item.getString('unidade_contagem') || '').trim()
        const uCons = String(item.getString('unidade_consumo') || '').trim()
        unidade = uCont || uCons
        if (uCont && uCons && uCont.toUpperCase() !== uCons.toUpperCase()) {
          const fce = Number(item.get('fator_conversao_estoque'))
          const fcce = Number(item.get('fator_conversao_compra'))
          if (fce > 0 && fce !== 1) fator = fce
          else if (fcce > 0) fator = fcce
        }
      }

      // 1. última contagem da filial que traz este item
      let base = null
      let diaBase = ''
      let fonte = 'filme'
      if (tipo === 'sku') {
        try {
          const ci = $app.findRecordsByFilter(
            'contagem_itens',
            'sku = {:s} && contagem.filial = {:f} && (contagem.status = "Finalizada" || contagem.status = "Conferida")',
            '-contagem.data,-created',
            1,
            0,
            { s: itemId, f: filialId },
          )
          if (ci && ci.length > 0) {
            const cont = $app.findRecordById('contagens', ci[0].getString('contagem'))
            base = Number(ci[0].get('estoque_fisico')) || 0
            diaBase = String(cont.getString('dataContagem') || cont.getString('data') || '').slice(
              0,
              10,
            )
            fonte = 'contagem ' + cont.getString('tipo')
          }
        } catch (_) {}
      }

      // 2. movimentos do filme da filial (unidade de consumo)
      const movs = $app.findRecordsByFilter(
        'movimentacoes_estoque',
        campo + ' = {:i} && filial = {:f}',
        'data,created,id',
        0,
        0,
        { i: itemId, f: filialId },
      )
      let delta = 0
      let saldoFilme = 0
      let ancora = ''
      let consumo28 = 0
      for (let k = 0; k < movs.length; k++) {
        const m = movs[k]
        const t = m.getString('tipo')
        const o = m.getString('origem')
        const qm = Number(m.get('quantidade')) || 0
        const d = String(m.getString('data') || '').slice(0, 10)
        const sr = m.get('saldo_resultante')
        let ef = 0
        if (d >= inicio28 && d < hoje) {
          if (t === 'baixa' && o !== 'transferencia') consumo28 += qm
          else if (t === 'estorno' && (o === 'venda' || o === 'consumo' || o === 'perda')) {
            consumo28 -= qm
          } else if (t === 'entrada' && o === 'venda_estorno') consumo28 -= qm
        }
        if (t === 'ajuste' && o === 'inventario') {
          saldoFilme = Number(sr) || 0
          ancora = d
          if (diaBase && d > diaBase) {
            // inventário depois da contagem: passa a ser a base
            base = saldoFilme / fator
            diaBase = d
            delta = 0
            fonte = 'inventário'
          }
          continue
        }
        if (ancora && d && d <= ancora) continue
        if (t === 'entrada' || t === 'estorno' || t === 'correcao') ef = qm
        else if (t === 'baixa') ef = -qm
        else if (t === 'ajuste') {
          saldoFilme =
            sr !== null && sr !== undefined && sr !== '' ? Number(sr) || 0 : saldoFilme - qm
          continue
        }
        saldoFilme += ef
        if (diaBase && d > diaBase) delta += ef
      }

      let estoque = 0
      if (base !== null) {
        estoque = base + delta / fator
      } else {
        estoque = saldoFilme / fator
        semContagem++
      }

      const minimo = Number(p.get('estoque_minimo')) || 0
      const dia = Number(p.get('consumo_dia')) || 0
      const dias = Number(p.get('dias_cobertura')) || 6
      const econ = Number(p.get('lote_economico')) || 0
      const tol = Number(p.get('tolerancia_lote')) > 0 ? Number(p.get('tolerancia_lote')) : 0.1
      const bruto = minimo + dia * dias - estoque
      const regular = bruto <= 0 ? 0 : Math.round(bruto * 10) / 10
      const comprar = regular <= 0 || regular <= econ * tol ? 0 : Math.max(regular, econ)
      const consumoRealDia = consumo28 / 28 / fator
      if (comprar > 0) comCompra++

      let fornId = p.getString('fornecedor')
      if (!fornId && tipo === 'sku') {
        try {
          const lista = item.getStringSlice('fornecedor')
          fornId = lista && lista.length > 0 ? String(lista[0]) : ''
        } catch (_) {
          fornId = item.getString('fornecedor')
        }
      }

      itens.push({
        parametro_id: p.id,
        item_tipo: tipo,
        item_id: itemId,
        codigo: String(item.get('codigo') || ''),
        nome: tipo === 'produto' ? item.getString('nome') : item.getString('item'),
        unidade: unidade,
        fator_contagem: fator,
        fornecedor_id: fornId,
        fornecedor:
          (p.getString('fornecedor') ? nomeFornecedor(p.getString('fornecedor')) : '') ||
          p.getString('grupo_compra') ||
          nomeFornecedor(fornId),
        fornecedor_cadastro: nomeFornecedor(fornId),
        grupo_compra: p.getString('grupo_compra'),
        fonte: base !== null ? fonte : 'sem contagem (saldo do filme)',
        dia_base: base !== null ? diaBase : '',
        estoque_base: base !== null ? r3(base) : null,
        movimento_desde_base: base !== null ? r3(delta / fator) : null,
        estoque: r3(estoque),
        minimo: r3(minimo),
        consumo_dia: r3(dia),
        dias_cobertura: dias,
        lote_economico: r3(econ),
        tolerancia_lote: tol,
        consumo_real_dia: r3(consumoRealDia),
        regular: r3(regular),
        comprar: r3(comprar),
      })
    }

    itens.sort((a, b) => {
      if (a.comprar > 0 && !(b.comprar > 0)) return -1
      if (b.comprar > 0 && !(a.comprar > 0)) return 1
      const fa = (a.fornecedor || 'zzz').toLowerCase()
      const fb = (b.fornecedor || 'zzz').toLowerCase()
      if (fa !== fb) return fa < fb ? -1 : 1
      return a.nome.toLowerCase() < b.nome.toLowerCase() ? -1 : 1
    })

    return e.json(200, {
      sucesso: true,
      filial: { id: filial.id, nome: filial.getString('nome') },
      gerado_em: new Date().toISOString(),
      resumo: {
        parametros: itens.length,
        com_compra: comCompra,
        sem_contagem: semContagem,
      },
      itens: itens,
    })
  } catch (err) {
    return e.json(400, { sucesso: false, erro: 'Falha ao calcular a necessidade: ' + String(err) })
  }
})
