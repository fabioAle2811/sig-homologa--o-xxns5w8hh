// Server-side route: POST /backend/v1/vendas/relatorio-itens
// Painel "Itens Vendidos" — espelho do rel 3 do Mogo dentro do SIGGSD.
// Agrega vendas_itens por produto+sabores (combinados) e monta rankings de
// sabores individuais e combinações (pizza 2-3 sabores).
//
// Body: { data_de, data_ate, filial?, grupo? }
//   filial: 'Todas' | 'Santo Disco' | 'Spazio' (nome da filial)
//   grupo:  'Todos' | nome do grupo (ex: 'PIZZAS')
//
// Regra CERBERO: "Relatório de itens — sabores combinados" (mig 0290, origem 0.0.1259)

routerAdd('POST', '/backend/v1/vendas/relatorio-itens', (e) => {
  try {
    const info = e.requestInfo()
    const body = info.body || {}

    const dataDe = body.data_de
    const dataAte = body.data_ate
    const filial = body.filial
    const grupoFiltro = body.grupo
    const filialAtiva = filial && filial !== 'Todas' ? String(filial) : ''

    if (!dataDe || !dataAte) {
      return e.json(400, { message: 'Período inicial e final são obrigatórios.' })
    }

    // ------------------------------------------------------------------
    // Resolução de filial: aceita id do registro OU nome de exibição
    // (vendas_itens guarda id até 22/10/2026 e nome a partir de 23/10/2026).
    // ------------------------------------------------------------------
    let filialResolvedId = ''
    let filialResolvedNome = ''
    let filialResolvedRaw = ''
    if (filial && filial !== 'Todas') {
      const rawFilial = String(filial).trim()
      try {
        // Tenta achar por id
        let rec = null
        try {
          rec = $app.findRecordById('filiais', rawFilial)
        } catch (_) {}

        // Se não achou por id, tenta por nome exato ou nome_fantasia exato
        if (!rec) {
          try {
            let byNome = $app.findRecordsByFilter(
              'filiais',
              'nome = {:val} || nome_fantasia = {:val}',
              '',
              1,
              0,
              { val: rawFilial },
            )
            if (byNome && byNome.length > 0) {
              rec = byNome[0]
            } else if (rawFilial === 'Spazio') {
              // Rótulo colapsado histórico 'Spazio' -> filial 'Spazio Santo Disco'
              byNome = $app.findRecordsByFilter(
                'filiais',
                'nome = "Spazio Santo Disco" || nome_fantasia = "Spazio Santo Disco"',
                '',
                1,
                0,
              )
              if (byNome && byNome.length > 0) {
                rec = byNome[0]
              }
            }
          } catch (_) {}
        }

        if (rec) {
          filialResolvedId = rec.id
          filialResolvedNome = rec.getString('nome') || ''
          // Se o valor cru recebido difere do nome cadastrado (ex: 'Spazio' vs 'Spazio Santo Disco'),
          // guarda também a grafia crua para cobrir linhas recentes onde o texto de filial foi salvo como 'Spazio'
          if (rawFilial !== filialResolvedId && rawFilial !== filialResolvedNome) {
            filialResolvedRaw = rawFilial
          }
        }
      } catch (eRes) {
        console.error('[relatorio-itens] erro ao resolver filial:', eRes)
      }
    }

    // ------------------------------------------------------------------
    // Filtro base: janela de datas (+ filial/grupo opcionais)
    // ------------------------------------------------------------------
    const params = {
      de: String(dataDe) + ' 00:00:00.000Z',
      ate: String(dataAte) + ' 23:59:59.999Z',
    }

    let filter = 'data >= {:de} && data <= {:ate}'

    if (filial && filial !== 'Todas') {
      if (filialResolvedId && filialResolvedNome) {
        if (filialResolvedRaw) {
          filter += ' && (filial = {:filialId} || filial = {:filialNome} || filial = {:filialRaw})'
          params.filialId = filialResolvedId
          params.filialNome = filialResolvedNome
          params.filialRaw = filialResolvedRaw
        } else {
          filter += ' && (filial = {:filialId} || filial = {:filialNome})'
          params.filialId = filialResolvedId
          params.filialNome = filialResolvedNome
        }
      } else {
        filter += ' && filial = {:filial}'
        params.filial = String(filial)
      }
    }
    if (grupoFiltro && grupoFiltro !== 'Todos') {
      filter += ' && grupo = {:grupo}'
      params.grupo = String(grupoFiltro)
    }

    const registros = $app.findRecordsByFilter('vendas_itens', filter, '-data', 0, 0, params)

    // ------------------------------------------------------------------
    // Custos (coluna Custo — pedido do Fábio 22/10):
    //   - Produtos de Produção: custo da FICHA TÉCNICA = Σ(quantidade × custo
    //     líquido do insumo, com Fator de Correção) — mesma fórmula da lib
    //     ficha-tecnica-fc.ts (custo_liquido = custo_bruto ÷ (1 - FC/100)).
    //   - Insumos/Revenda: CUSTO MÉDIO do sku (campo custo; fallback custo_fallback).
    //   Sem fonte de custo => null (coluna mostra "—", nunca subestima calado).
    // ------------------------------------------------------------------
    function normKey(s) {
      const str = String(s || '')
      let out = ''
      let lastSpace = true
      for (let i = 0; i < str.length; i++) {
        const c = str.charCodeAt(i)
        let ch = ''
        if (c >= 97 && c <= 122) ch = String.fromCharCode(c - 32)
        else if (c >= 65 && c <= 90) ch = str.charAt(i)
        else if (c >= 48 && c <= 57) ch = str.charAt(i)
        else if (c === 32 || c === 45) ch = ' '
        if (ch) {
          if (ch === ' ') {
            if (!lastSpace) out += ' '
            lastSpace = true
          } else {
            out += ch
            lastSpace = false
          }
        }
      }
      return out.trim()
    }

    const custoMedioPorNome = {}
    try {
      const skusAll = $app.findRecordsByFilter('skus', 'ativo = true || ativo = false', '', 0, 0)
      for (let s = 0; s < skusAll.length; s++) {
        const sku = skusAll[s]
        const nome = normKey(sku.getString('item') || '')
        if (!nome) continue
        let custo = Number(sku.get('custo') || 0)
        if (custo <= 0) custo = Number(sku.get('custo_fallback') || 0)
        if (custo > 0 && custoMedioPorNome[nome] === undefined) {
          custoMedioPorNome[nome] = custo
        }
      }
    } catch (_) {}

    const produtosPorNome = {}
    try {
      const prodsAll = $app.findRecordsByFilter(
        'produtos',
        'ativo = true || ativo = false',
        '',
        0,
        0,
      )
      for (let p = 0; p < prodsAll.length; p++) {
        const prod = prodsAll[p]
        const nome = normKey(prod.getString('nome') || '')
        if (nome && produtosPorNome[nome] === undefined) {
          produtosPorNome[nome] = {
            id: prod.id,
            tipo: String(prod.getString('tipo') || '').trim(),
          }
        }
      }
    } catch (_) {}

    // Custo de ficha por produto_id (Σ quantidade × custo líquido do sku c/ FC)
    const custoFichaPorProduto = {}
    try {
      const skusById = {}
      try {
        const skusAll2 = $app.findRecordsByFilter('skus', 'ativo = true || ativo = false', '', 0, 0)
        for (let s = 0; s < skusAll2.length; s++) {
          skusAll2[s].__custo = Number(skusAll2[s].get('custo') || 0)
          if (skusAll2[s].__custo <= 0)
            skusAll2[s].__custo = Number(skusAll2[s].get('custo_fallback') || 0)
          skusAll2[s].__fc = Number(skusAll2[s].get('fator_correcao') || 0)
          skusById[skusAll2[s].id] = skusAll2[s]
        }
      } catch (_) {}
      const insumos = $app.findRecordsByFilter('produto_insumos', '', '', 0, 0)
      for (let i = 0; i < insumos.length; i++) {
        const ins = insumos[i]
        const pid = String(ins.getString('produto_id') || '').trim()
        if (!pid) continue
        const itemTipo = String(ins.getString('item_tipo') || '').trim()
        if (itemTipo !== 'sku') continue // componentes compostos: expandir no futuro
        const skuId = String(ins.getString('sku_id') || '').trim()
        const sku = skusById[skuId]
        if (!sku || sku.__custo <= 0) continue
        const qtd = Number(ins.get('quantidade') || 0)
        if (qtd <= 0) continue
        const fc = sku.__fc
        const custoLiq = fc > 0 && fc < 100 ? sku.__custo / (1 - fc / 100) : sku.__custo
        custoFichaPorProduto[pid] = (custoFichaPorProduto[pid] || 0) + qtd * custoLiq
      }
    } catch (_) {}

    function custoFichaPorNome(nome) {
      const prod = produtosPorNome[normKey(nome)]
      if (!prod || prod.tipo !== 'Producao') return null
      const custo = custoFichaPorProduto[prod.id]
      return custo > 0 ? custo : null
    }

    function custoMedioLookup(nome) {
      const c = custoMedioPorNome[normKey(nome)]
      return c > 0 ? c : null
    }

    // Custo unitário de um item vendido:
    //   com sabores: Σ fração × ficha do sabor — só se TODOS os sabores têm ficha
    //   sem sabores: Produção → ficha; senão custo médio do insumo
    function custoUnit(produto, pieces) {
      if (pieces && pieces.length > 0) {
        let somaFrac = 0
        for (let j = 0; j < pieces.length; j++) somaFrac += pieces[j].fracao
        if (somaFrac <= 0) somaFrac = 1
        let total = 0
        for (let j = 0; j < pieces.length; j++) {
          const ficha = custoFichaPorNome(pieces[j].sabor)
          if (ficha === null) return null
          total += (pieces[j].fracao / somaFrac) * ficha
        }
        return total > 0 ? total : null
      }
      const ficha = custoFichaPorNome(produto)
      if (ficha !== null) return ficha
      return custoMedioLookup(produto)
    }

    // ------------------------------------------------------------------
    // Parsing de sabores: '1/2 - Calabresa | 1/2 - Muçarela'
    // ------------------------------------------------------------------
    function parseSabores(s) {
      const out = []
      if (!s) return out
      const parts = String(s).split('|')
      for (let i = 0; i < parts.length; i++) {
        const p = String(parts[i] || '').trim()
        if (!p) continue
        const m = p.match(/^(\d+)\s*\/\s*(\d+)\s*-\s*(.+)$/)
        if (m) {
          const num = Number(m[1])
          const den = Number(m[2])
          out.push({
            fracStr: m[1] + '/' + m[2],
            fracao: den > 0 ? num / den : 1,
            sabor: String(m[3] || '').trim(),
          })
        } else {
          out.push({ fracStr: '', fracao: 1, sabor: p })
        }
      }
      return out
    }

    function normSabor(s) {
      return String(s || '')
        .trim()
        .toUpperCase()
    }

    // Combinação canônica: sabores ordenados alfabeticamente (ordem de pedido não importa)
    function chaveCombinacao(pieces) {
      const norm = []
      for (let i = 0; i < pieces.length; i++) {
        norm.push(normSabor(pieces[i].sabor) + '||' + pieces[i].fracStr)
      }
      norm.sort()
      return norm.join('##')
    }

    function displayCombinacao(pieces) {
      const sorted = []
      for (let i = 0; i < pieces.length; i++) sorted.push(pieces[i])
      sorted.sort(function (a, b) {
        const na = normSabor(a.sabor)
        const nb = normSabor(b.sabor)
        if (na < nb) return -1
        if (na > nb) return 1
        return 0
      })
      const parts = []
      for (let i = 0; i < sorted.length; i++) {
        const p = sorted[i]
        parts.push((p.fracStr && p.fracStr !== '1/1' ? p.fracStr + ' ' : '') + p.sabor)
      }
      return parts.join(' + ')
    }

    // ------------------------------------------------------------------
    // Agregações
    // ------------------------------------------------------------------
    const itensMap = {} // chave: filial|grupo|produto|combinacao
    const saboresMap = {} // chave: sabor norm
    const combosMap = {} // chave: chaveCombinacao

    let totalQtde = 0
    let totalValor = 0
    let pizzasTotal = 0
    let pizzasMultiSabor = 0
    let totalValorProdutos = 0
    let totalQtdeProdutos = 0
    let taxasValor = 0
    let taxasQtde = 0
    const agrupadoMap = {}

    for (let i = 0; i < registros.length; i++) {
      const r = registros[i]
      const produto = String(r.getString('produto') || '').trim()
      const grupo = String(r.getString('grupo') || '').trim()
      const fil = String(r.getString('filial') || '').trim()
      const qtde = Number(r.get('quantidade') || 0)
      const valor = Number(r.get('valor') || 0)
      const pieces = parseSabores(r.getString('sabores'))

      totalQtde += qtde
      totalValor += valor

      // ---- Itens (linha por produto+combinação) ----
      const temSabores = pieces.length > 0
      const combDisplay = temSabores ? displayCombinacao(pieces) : ''
      const combKey = temSabores ? chaveCombinacao(pieces) : ''
      const itemKey = fil + '||' + grupo + '||' + produto + '||' + combKey

      if (!itensMap[itemKey]) {
        itensMap[itemKey] = {
          filial: fil,
          grupo: grupo,
          produto: produto,
          sabores: combDisplay,
          temSabores: temSabores,
          qtde: 0,
          valorTotal: 0,
        }
      }
      itensMap[itemKey].qtde += qtde
      itensMap[itemKey].valorTotal += valor

      // ---- Guia AGRUPADOS (Fábio 21/10): taxas fora; pizzas somadas por sabor ----
      const ehTaxa = /^(taxa|\(entrega\))/i.test(produto) || grupo === 'IFOOD'
      if (ehTaxa) {
        taxasValor += valor
        taxasQtde += qtde
      } else if (temSabores) {
        pizzasTotal += 1
        if (pieces.length >= 2) pizzasMultiSabor += 1

        let somaFrac = 0
        for (let j = 0; j < pieces.length; j++) somaFrac += pieces[j].fracao
        if (somaFrac <= 0) somaFrac = 1

        // Pizzas totalizadas por sabor: fração normalizada soma 1 por pizza
        for (let j = 0; j < pieces.length; j++) {
          const p = pieces[j]
          const saborNome = p.sabor
          const sk = normSabor(saborNome)
          if (!sk) continue
          const fracaoNorm = p.fracao / somaFrac
          if (!agrupadoMap[sk]) {
            agrupadoMap[sk] = { sabor: saborNome, qtde: 0, valor: 0, custoTotal: 0, custoQtde: 0 }
          }
          agrupadoMap[sk].qtde += fracaoNorm * qtde
          agrupadoMap[sk].valor += valor * fracaoNorm
          const cu = custoUnit(produto, pieces)
          if (cu !== null) {
            agrupadoMap[sk].custoTotal += cu * fracaoNorm * qtde
            agrupadoMap[sk].custoQtde += fracaoNorm * qtde
          }
        }
      } else {
        totalValorProdutos += valor
        totalQtdeProdutos += qtde
        const gKey = fil + '||' + grupo + '||' + produto
        if (!agrupadoMap['#PROD#||' + gKey]) {
          agrupadoMap['#PROD#||' + gKey] = {
            produto: produto,
            grupo: grupo,
            filial: fil,
            qtde: 0,
            valor: 0,
            custoTotal: 0,
            custoQtde: 0,
          }
        }
        agrupadoMap['#PROD#||' + gKey].qtde += qtde
        agrupadoMap['#PROD#||' + gKey].valor += valor
        const cu2 = custoUnit(produto, null)
        if (cu2 !== null) {
          agrupadoMap['#PROD#||' + gKey].custoTotal += cu2 * qtde
          agrupadoMap['#PROD#||' + gKey].custoQtde += qtde
        }
      }

      // ---- Rankings de sabores/combinações (guias futuras — mantidos p/ compat) ----
      if (temSabores) {
        let somaFrac = 0
        for (let j = 0; j < pieces.length; j++) somaFrac += pieces[j].fracao
        if (somaFrac <= 0) somaFrac = 1

        for (let j = 0; j < pieces.length; j++) {
          const p = pieces[j]
          const sk = normSabor(p.sabor)
          if (!sk) continue
          if (!saboresMap[sk]) {
            saboresMap[sk] = { sabor: p.sabor, mencoes: 0, equivalentes: 0, valorAtribuido: 0 }
          }
          saboresMap[sk].mencoes += 1
          saboresMap[sk].equivalentes += (p.fracao / somaFrac) * qtde
          saboresMap[sk].valorAtribuido += valor * (p.fracao / somaFrac)
        }

        if (!combosMap[combKey]) {
          combosMap[combKey] = {
            combinacao: combDisplay,
            nSabores: pieces.length,
            tamanhos: {},
            qtde: 0,
            valorTotal: 0,
          }
        }
        combosMap[combKey].qtde += 1
        combosMap[combKey].valorTotal += valor
        const tamKey = produto || '—'
        combosMap[combKey].tamanhos[tamKey] = (combosMap[combKey].tamanhos[tamKey] || 0) + 1
      }
    }

    // ------------------------------------------------------------------
    // CMV T (22/10) — tendência vs janela ANTERIOR de mesmo tamanho.
    // CMV Teórico = Custo ÷ Valor Médio (custo unitário sobre preço médio).
    // Classificação: cresc (subiu >0,5 p.p.) / decresc (caiu >0,5 p.p.) / estavel.
    // ------------------------------------------------------------------
    function parseDiaMs(s) {
      const p = String(s || '').split('-')
      return Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]))
    }
    function pad2(n) {
      return n < 10 ? '0' + n : '' + n
    }
    function diaMsStr(ms) {
      const d = new Date(ms)
      return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate())
    }

    let prevMap = {}
    try {
      const dias = Math.max(
        1,
        Math.round((parseDiaMs(dataAte) - parseDiaMs(dataDe)) / 86400000) + 1,
      )
      const ateAntMs = parseDiaMs(dataDe) - 86400000
      const deAntMs = ateAntMs - (dias - 1) * 86400000
      const prevParams = {
        de: diaMsStr(deAntMs) + ' 00:00:00.000Z',
        ate: diaMsStr(ateAntMs) + ' 23:59:59.999Z',
      }
      let prevFilter = 'data >= {:de} && data <= {:ate}'
      if (filial && filial !== 'Todas') {
        if (filialResolvedId && filialResolvedNome) {
          if (filialResolvedRaw) {
            prevFilter +=
              ' && (filial = {:filialId} || filial = {:filialNome} || filial = {:filialRaw})'
            prevParams.filialId = filialResolvedId
            prevParams.filialNome = filialResolvedNome
            prevParams.filialRaw = filialResolvedRaw
          } else {
            prevFilter += ' && (filial = {:filialId} || filial = {:filialNome})'
            prevParams.filialId = filialResolvedId
            prevParams.filialNome = filialResolvedNome
          }
        } else {
          prevFilter += ' && filial = {:filial}'
          prevParams.filial = String(filial)
        }
      }
      if (grupoFiltro && grupoFiltro !== 'Todos') {
        prevFilter += ' && grupo = {:grupo}'
        prevParams.grupo = String(grupoFiltro)
      }
      const prevRegistros = $app.findRecordsByFilter(
        'vendas_itens',
        prevFilter,
        '-data',
        0,
        0,
        prevParams,
      )
      for (let i = 0; i < prevRegistros.length; i++) {
        const r = prevRegistros[i]
        const produto = String(r.getString('produto') || '').trim()
        const grupo = String(r.getString('grupo') || '').trim()
        const fil = String(r.getString('filial') || '').trim()
        const qtde = Number(r.get('quantidade') || 0)
        const valor = Number(r.get('valor') || 0)
        const pieces = parseSabores(r.getString('sabores'))
        const temSabores = pieces.length > 0
        const ehTaxa = /^(taxa|\(entrega\))/i.test(produto) || grupo === 'IFOOD'
        if (ehTaxa) continue
        if (temSabores) {
          let somaFrac = 0
          for (let j = 0; j < pieces.length; j++) somaFrac += pieces[j].fracao
          if (somaFrac <= 0) somaFrac = 1
          for (let j = 0; j < pieces.length; j++) {
            const p = pieces[j]
            const sk = normSabor(p.sabor)
            if (!sk) continue
            const fracaoNorm = p.fracao / somaFrac
            if (!prevMap[sk]) prevMap[sk] = { qtde: 0, valor: 0, custoTotal: 0, custoQtde: 0 }
            prevMap[sk].qtde += fracaoNorm * qtde
            prevMap[sk].valor += valor * fracaoNorm
            const cu = custoUnit(produto, pieces)
            if (cu !== null) {
              prevMap[sk].custoTotal += cu * fracaoNorm * qtde
              prevMap[sk].custoQtde += fracaoNorm * qtde
            }
          }
        } else {
          const gKey = '#PROD#||' + fil + '||' + grupo + '||' + produto
          if (!prevMap[gKey]) prevMap[gKey] = { qtde: 0, valor: 0, custoTotal: 0, custoQtde: 0 }
          prevMap[gKey].qtde += qtde
          prevMap[gKey].valor += valor
          const cu2 = custoUnit(produto, null)
          if (cu2 !== null) {
            prevMap[gKey].custoTotal += cu2 * qtde
            prevMap[gKey].custoQtde += qtde
          }
        }
      }
    } catch (ePrev) {
      console.error('[relatorio-itens] janela anterior falhou:', ePrev)
      prevMap = {}
    }

    function cmvDe(mapEntry) {
      if (!mapEntry || mapEntry.custoQtde <= 0 || mapEntry.qtde <= 0) return null
      const custo = mapEntry.custoTotal / mapEntry.custoQtde
      const vm = mapEntry.valor / mapEntry.qtde
      if (vm <= 0) return null
      return Math.round((custo / vm) * 1000) / 10
    }

    function cmvLinha(mapEntry, prevKey) {
      const cmv = cmvDe(mapEntry)
      const cmvPrev = cmvDe(prevMap[prevKey])
      let classe = null
      let delta = null
      if (cmv !== null && cmvPrev !== null) {
        delta = Math.round((cmv - cmvPrev) * 10) / 10
        if (delta > 0.5) classe = 'cresc'
        else if (delta < -0.5) classe = 'decresc'
        else classe = 'estavel'
      }
      return { cmv: cmv, cmvClass: classe, cmvPrev: cmvPrev, cmvDelta: delta }
    }

    // ------------------------------------------------------------------
    // Montagem das listas ordenadas
    // ------------------------------------------------------------------
    function mapToList(map, sortFn) {
      const list = []
      for (const k in map) list.push(map[k])
      list.sort(sortFn)
      return list
    }

    const itens = mapToList(itensMap, function (a, b) {
      return b.valorTotal - a.valorTotal
    }).map(function (it) {
      return {
        filial: it.filial,
        grupo: it.grupo,
        produto: it.produto,
        sabores: it.sabores,
        qtde: Math.round(it.qtde * 100) / 100,
        valorTotal: Math.round(it.valorTotal * 100) / 100,
        valorMedio: it.qtde > 0 ? Math.round((it.valorTotal / it.qtde) * 100) / 100 : 0,
      }
    })

    const sabores = mapToList(saboresMap, function (a, b) {
      return b.equivalentes - a.equivalentes
    }).map(function (s) {
      return {
        sabor: s.sabor,
        mencoes: s.mencoes,
        equivalentes: Math.round(s.equivalentes * 100) / 100,
        valorAtribuido: Math.round(s.valorAtribuido * 100) / 100,
      }
    })

    const combinacoes = mapToList(combosMap, function (a, b) {
      return b.qtde - a.qtde
    }).map(function (c) {
      const tams = []
      for (const t in c.tamanhos) tams.push(t + ' ×' + c.tamanhos[t])
      tams.sort()
      return {
        combinacao: c.combinacao,
        nSabores: c.nSabores,
        tamanhos: tams.join(', '),
        qtde: c.qtde,
        valorTotal: Math.round(c.valorTotal * 100) / 100,
      }
    })

    // Guia AGRUPADOS: pizzas por sabor + produtos, ordenado por valor
    const agrupados = mapToList(agrupadoMap, function (a, b) {
      return b.valor - a.valor
    }).map(function (a) {
      if (a.sabor) {
        const cmvInfo = cmvLinha(a, normSabor(a.sabor))
        return {
          tipo: 'pizza_sabor',
          nome: a.sabor,
          grupo: 'PIZZAS',
          filial: filialAtiva || '',
          qtde: Math.round(a.qtde * 100) / 100,
          valorTotal: Math.round(a.valor * 100) / 100,
          custo: a.custoQtde > 0 ? Math.round((a.custoTotal / a.custoQtde) * 100) / 100 : null,
          custoCobertura: a.custoQtde > 0 ? Math.round((a.custoQtde / a.qtde) * 1000) / 10 : 0,
          cmvT: cmvInfo.cmv,
          cmvClass: cmvInfo.cmvClass,
          cmvPrev: cmvInfo.cmvPrev,
          cmvDelta: cmvInfo.cmvDelta,
        }
      }
      const cmvInfo2 = cmvLinha(a, '#PROD#||' + a.filial + '||' + a.grupo + '||' + a.produto)
      return {
        tipo: 'produto',
        nome: a.produto,
        grupo: a.grupo,
        filial: filialAtiva || a.filial,
        qtde: Math.round(a.qtde * 100) / 100,
        valorTotal: Math.round(a.valor * 100) / 100,
        custo: a.custoQtde > 0 ? Math.round((a.custoTotal / a.custoQtde) * 100) / 100 : null,
        custoCobertura: a.custoQtde > 0 ? Math.round((a.custoQtde / a.qtde) * 1000) / 10 : 0,
        cmvT: cmvInfo2.cmv,
        cmvClass: cmvInfo2.cmvClass,
        cmvPrev: cmvInfo2.cmvPrev,
        cmvDelta: cmvInfo2.cmvDelta,
      }
    })

    return e.json(200, {
      periodo: {
        de: String(dataDe),
        ate: String(dataAte),
        filial: filial || 'Todas',
        grupo: grupoFiltro || 'Todos',
      },
      totals: {
        registros: registros.length,
        linhas: itens.length,
        qtde: Math.round(totalQtde * 100) / 100,
        valorTotal: Math.round(totalValor * 100) / 100,
        valorMedio: totalQtde > 0 ? Math.round((totalValor / totalQtde) * 100) / 100 : 0,
        pizzas: pizzasTotal,
        pizzasMultiSabor: pizzasMultiSabor,
        pctMultiSabor:
          pizzasTotal > 0 ? Math.round((pizzasMultiSabor / pizzasTotal) * 1000) / 10 : 0,
        valorProdutos: Math.round(totalValorProdutos * 100) / 100,
        qtdeProdutos: Math.round(totalQtdeProdutos * 100) / 100,
      },
      agrupados: agrupados,
      taxas: { qtde: Math.round(taxasQtde * 100) / 100, valor: Math.round(taxasValor * 100) / 100 },
      itens: itens,
      sabores: sabores,
      combinacoes: combinacoes,
    })
  } catch (err) {
    console.error('[relatorio-itens] Erro ao gerar relatório de itens:', err)
    return e.json(500, { message: 'Nao foi possivel gerar o relatorio de itens.' })
  }
})
