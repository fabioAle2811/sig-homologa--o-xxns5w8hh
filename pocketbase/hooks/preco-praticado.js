// Server-side route: GET /backend/v1/preco-praticado
// Feature: Auditoria de Preços Praticados (somente leitura)
// Calcula preço praticado médio por produto x canal a partir de vendas_itens do período.

routerAdd(
  'GET',
  '/backend/v1/preco-praticado',
  (e) => {
    try {
      const info = e.requestInfo()
      const query = info.query || {}

      let dias = parseInt(query.dias, 10)
      if (isNaN(dias) || (dias !== 7 && dias !== 30 && dias !== 90)) {
        dias = 30
      }

      const filialParam = query.filial ? String(query.filial).trim() : ''

      // ------------------------------------------------------------------
      // Resolução de filial (opcional)
      // ------------------------------------------------------------------
      let filialId = ''
      let filialNome = ''
      if (filialParam && filialParam !== 'Todas') {
        try {
          const recF = $app.findRecordById('filiais', filialParam)
          if (recF) {
            filialId = recF.id
            filialNome = recF.getString('nome') || ''
          }
        } catch (_) {}

        if (!filialId) {
          try {
            const recsF = $app.findRecordsByFilter(
              'filiais',
              'nome = {:n} || nome_fantasia = {:n}',
              '',
              1,
              0,
              { n: filialParam },
            )
            if (recsF && recsF.length > 0) {
              filialId = recsF[0].id
              filialNome = recsF[0].getString('nome') || ''
            }
          } catch (_) {}
        }
      }

      // ------------------------------------------------------------------
      // Janela de datas (dias passados até hoje)
      // ------------------------------------------------------------------
      const now = new Date()
      const cutoff = new Date(now.getTime() - dias * 24 * 60 * 60 * 1000)
      const dataInicioStr = cutoff.toISOString().slice(0, 10)
      const dataFimStr = now.toISOString().slice(0, 10)
      const deStr = dataInicioStr + ' 00:00:00.000Z'
      const ateStr = dataFimStr + ' 23:59:59.999Z'

      // ------------------------------------------------------------------
      // Canais em cadastros: tipo='canal'
      // IDs reais em uso confirmados:
      // Mesa: mzz1l97hn6uyiox, Balcão: 2r3tknryrmquty9, Delivery: 6iebr4hgpy8bbf3,
      // Comanda: icwxyks47hanb97, iFood: givnluubd0kd0hd
      // ------------------------------------------------------------------
      const CANAL_IDS = {
        mesa: 'mzz1l97hn6uyiox',
        balcao: '2r3tknryrmquty9',
        delivery: '6iebr4hgpy8bbf3',
        comanda: 'icwxyks47hanb97',
        ifood: 'givnluubd0kd0hd',
      }

      const canalMapByName = {}
      try {
        const canaisRecs = $app.findRecordsByFilter('cadastros', 'tipo = "canal"', '', 0, 0)
        for (let c = 0; c < canaisRecs.length; c++) {
          const cr = canaisRecs[c]
          const cNome = String(cr.getString('nome') || '').trim()
          if (!cNome) continue
          const norm = cNome
            .normalize('NFKD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
          if (cr.getBool('ativo') || !canalMapByName[norm]) {
            canalMapByName[norm] = cr.id
          }
        }
      } catch (_) {}

      // ------------------------------------------------------------------
      // Cabeçalhos de vendas do período para resolução do canal
      // ------------------------------------------------------------------
      let filterVendas = 'data >= {:de} && data <= {:ate} && ativo = true'
      const paramsVendas = { de: deStr, ate: ateStr }
      if (filialId) {
        filterVendas += ' && filial = {:fId}'
        paramsVendas.fId = filialId
      }

      const vendasRecs = $app.findRecordsByFilter('vendas', filterVendas, '', 0, 0, paramsVendas)
      const vendaByNumeroPedido = {}
      const vendaByIdPed = {}

      for (let v = 0; v < vendasRecs.length; v++) {
        const vr = vendasRecs[v]
        const idPed = String(vr.getString('id_ped') || '').trim()
        const np = String(vr.getString('numero_pedido') || '').trim()
        const fil = String(vr.getString('filial') || '').trim()
        const dStr = String(vr.getString('data') || '').slice(0, 10)
        const canal = String(vr.getString('canal') || '').trim()
        const canalDetalhe = String(vr.getString('canal_detalhe') || '').trim()

        const infoVenda = {
          canal: canal,
          canal_detalhe: canalDetalhe,
        }

        if (idPed) {
          vendaByIdPed[idPed] = infoVenda
        }
        if (np) {
          if (fil) {
            vendaByNumeroPedido[fil + '|' + np] = infoVenda
          }
          if (dStr) {
            vendaByNumeroPedido[dStr + '|' + np] = infoVenda
          }
          if (!vendaByNumeroPedido[np]) {
            vendaByNumeroPedido[np] = infoVenda
          }
        }
      }

      // ------------------------------------------------------------------
      // Catálogo de produtos e depara_mogo para casamento
      // ------------------------------------------------------------------
      const produtosAll = $app.findRecordsByFilter('produtos', '', '', 0, 0)
      const produtoById = {}
      const produtoByCodigo = {}
      for (let p = 0; p < produtosAll.length; p++) {
        const prod = produtosAll[p]
        produtoById[prod.id] = prod
        const cod = Number(prod.get('codigo'))
        if (cod) {
          if (!produtoByCodigo[cod] || prod.getBool('ativo')) {
            produtoByCodigo[cod] = prod
          }
        }
      }

      // depara_mogo: preferir confiabilidade 'exato'
      const deparaAll = $app.findRecordsByFilter('depara_mogo', 'ativo = true', '', 0, 0)
      const deparaByNome = {}
      for (let d = 0; d < deparaAll.length; d++) {
        const dep = deparaAll[d]
        const nm = String(dep.getString('nome_mogo') || '').trim()
        if (!nm) continue
        const conf = String(dep.getString('confiabilidade') || '')
          .trim()
          .toLowerCase()
        const cod = Number(dep.get('codigo_plano'))
        if (!cod) continue

        const existing = deparaByNome[nm]
        if (!existing) {
          deparaByNome[nm] = { codigo_plano: cod, confiabilidade: conf }
        } else if (existing.confiabilidade !== 'exato' && conf === 'exato') {
          deparaByNome[nm] = { codigo_plano: cod, confiabilidade: conf }
        }
      }

      // ------------------------------------------------------------------
      // Busca de vendas_itens do período
      // ------------------------------------------------------------------
      let filterItens = 'data >= {:de} && data <= {:ate}'
      const paramsItens = { de: deStr, ate: ateStr }
      if (filialId || filialNome) {
        if (filialId && filialNome) {
          filterItens += ' && (filial = {:fId} || filial = {:fNome})'
          paramsItens.fId = filialId
          paramsItens.fNome = filialNome
        } else {
          filterItens += ' && filial = {:f}'
          paramsItens.f = filialId || filialNome
        }
      }

      const itensRecs = $app.findRecordsByFilter('vendas_itens', filterItens, '', 0, 0, paramsItens)

      // ------------------------------------------------------------------
      // Agregação produto x canal
      // Casamento em ordem estrita:
      // (1) se produto_id está preenchido, use-o;
      // (2) senão, depara_mogo por nome_mogo exato -> codigo_plano = produtos.codigo;
      // (3) não-casados e taxas caem fora naturalmente.
      // ------------------------------------------------------------------
      let itensExcluidos = 0
      const produtosAgregados = {}

      for (let i = 0; i < itensRecs.length; i++) {
        const item = itensRecs[i]
        const rawProdId = String(item.getString('produto_id') || '').trim()
        const textoProduto = String(item.getString('produto') || '').trim()
        const grupo = String(item.getString('grupo') || '').trim()

        // Exclusão prévia óbvia de taxas
        if (
          /^(taxa de servico|taxa de entrega|taxa|entrega)/i.test(textoProduto) &&
          !grupo &&
          !rawProdId
        ) {
          itensExcluidos++
          continue
        }

        let resolvedProd = null

        // (1) produto_id preenchido
        if (rawProdId && produtoById[rawProdId]) {
          resolvedProd = produtoById[rawProdId]
        }

        // (2) depara_mogo por nome_mogo exato
        if (!resolvedProd && textoProduto && deparaByNome[textoProduto]) {
          const codPlano = deparaByNome[textoProduto].codigo_plano
          if (codPlano && produtoByCodigo[codPlano]) {
            resolvedProd = produtoByCodigo[codPlano]
          }
        }

        // (3) Não casou em nenhum dos dois -> excluído
        if (!resolvedProd) {
          itensExcluidos++
          continue
        }

        // Resolução de canal do cabeçalho da venda
        const idPed = String(item.getString('id_ped') || '').trim()
        const np = String(item.getString('numero_pedido') || '').trim()
        const fil = String(item.getString('filial') || '').trim()
        const dStr = String(item.getString('data') || '').slice(0, 10)

        let vendaInfo = null
        if (idPed && vendaByIdPed[idPed]) {
          vendaInfo = vendaByIdPed[idPed]
        } else if (fil && np && vendaByNumeroPedido[fil + '|' + np]) {
          vendaInfo = vendaByNumeroPedido[fil + '|' + np]
        } else if (dStr && np && vendaByNumeroPedido[dStr + '|' + np]) {
          vendaInfo = vendaByNumeroPedido[dStr + '|' + np]
        } else if (np && vendaByNumeroPedido[np]) {
          vendaInfo = vendaByNumeroPedido[np]
        }

        if (!vendaInfo || !vendaInfo.canal) {
          itensExcluidos++
          continue
        }

        let canalId = ''
        const canalSelect = vendaInfo.canal.trim()
        const canalDetalhe = (vendaInfo.canal_detalhe || '').trim()

        if (canalSelect.toLowerCase() === 'delivery' && canalDetalhe.toLowerCase() === 'ifood') {
          canalId = CANAL_IDS.ifood
        } else {
          const norm = canalSelect
            .normalize('NFKD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
          canalId = CANAL_IDS[norm] || canalMapByName[norm] || ''
        }

        if (!canalId) {
          itensExcluidos++
          continue
        }

        const qtd = Number(item.get('quantidade')) || 0
        const valor = Number(item.get('valor')) || 0
        if (qtd <= 0) {
          itensExcluidos++
          continue
        }

        const pId = resolvedProd.id
        if (!produtosAgregados[pId]) {
          produtosAgregados[pId] = {
            id: pId,
            codigo: resolvedProd.get('codigo'),
            nome: resolvedProd.getString('nome') || '',
            categoria: resolvedProd.getString('categoria') || '',
            preco_venda: Number(resolvedProd.get('preco_venda')) || 0,
            venda_canais: resolvedProd.get('venda_canais') || [],
            receita_total: 0,
            quantidade_total: 0,
            canais: {},
          }
        }

        const pa = produtosAgregados[pId]
        pa.receita_total += valor
        pa.quantidade_total += qtd

        if (!pa.canais[canalId]) {
          pa.canais[canalId] = {
            canal_id: canalId,
            soma_valor: 0,
            soma_quantidade: 0,
            preco_praticado: 0,
            quantidade: 0,
            receita: 0,
          }
        }

        const ca = pa.canais[canalId]
        ca.soma_valor += valor
        ca.soma_quantidade += qtd
      }

      // ------------------------------------------------------------------
      // Calcular preços médios praticados e estatísticas
      // ------------------------------------------------------------------
      let paresCasados = 0
      let paresSinalizados = 0
      const listaProdutos = []

      const pKeys = Object.keys(produtosAgregados)
      for (let k = 0; k < pKeys.length; k++) {
        const prodData = produtosAgregados[pKeys[k]]
        const canaisObj = {}
        const cKeys = Object.keys(prodData.canais)

        for (let c = 0; c < cKeys.length; c++) {
          const cId = cKeys[c]
          const cData = prodData.canais[cId]
          const precoMedio =
            cData.soma_quantidade > 0
              ? Math.round((cData.soma_valor / cData.soma_quantidade) * 100) / 100
              : 0

          canaisObj[cId] = {
            canal_id: cId,
            preco_praticado: precoMedio,
            quantidade: Math.round(cData.soma_quantidade * 100) / 100,
            receita: Math.round(cData.soma_valor * 100) / 100,
          }

          paresCasados++

          // Verificar delta contra preço da tabela do canal (venda_canais)
          let precoTabela = 0
          if (Array.isArray(prodData.venda_canais)) {
            const entry = prodData.venda_canais.find((e) => e && e.canal_id === cId)
            if (entry && typeof entry.preco === 'number' && entry.preco > 0) {
              precoTabela = entry.preco
            }
          }
          if (precoTabela <= 0 && prodData.preco_venda > 0) {
            precoTabela = prodData.preco_venda
          }

          if (precoTabela > 0 && precoMedio > 0) {
            const deltaPct = ((precoMedio - precoTabela) / precoTabela) * 100
            if (deltaPct <= -5) {
              paresSinalizados++
            }
          }
        }

        listaProdutos.push({
          id: prodData.id,
          codigo: prodData.codigo,
          nome: prodData.nome,
          categoria: prodData.categoria,
          preco_venda: prodData.preco_venda,
          venda_canais: prodData.venda_canais,
          receita_total: Math.round(prodData.receita_total * 100) / 100,
          quantidade_total: Math.round(prodData.quantidade_total * 100) / 100,
          canais: canaisObj,
        })
      }

      // Ordenar produtos por receita total decrescente e limitar a top 500
      listaProdutos.sort((a, b) => b.receita_total - a.receita_total)
      const top500 = listaProdutos.slice(0, 500)

      return e.json(200, {
        sucesso: true,
        periodo: {
          dias: dias,
          data_inicio: dataInicioStr,
          data_fim: dataFimStr,
          filial: filialParam || 'Todas',
        },
        resumo: {
          total_produtos: top500.length,
          pares_casados: paresCasados,
          itens_excluidos: itensExcluidos,
          pares_sinalizados: paresSinalizados,
        },
        produtos: top500,
      })
    } catch (err) {
      console.error('[preco-praticado] Erro:', err)
      return e.json(500, {
        sucesso: false,
        mensagem: 'Não foi possível calcular o preço praticado.',
      })
    }
  },
  $apis.requireAuth(),
)
