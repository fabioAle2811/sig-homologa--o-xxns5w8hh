// Server-side route: POST /backend/v1/vendas/concilia-ifood
// CONFERÊNCIA N→1 iFood (leitura, não grava nada).
//
// Compara, por mês+filial:
//   A) crédito "Marketplaces (online)" do lote MENSAL (lancamentos lote_id
//      ifood-<slug>-<AAAA-MM>, conta 1000006/1000012) — o que o Portal disse;
//   B) soma das vendas IFood Online do mês (coleção vendas, ativas) — o que
//      o Mogo capturou dia a dia.
// Dif = A - B. Fontes de diferença esperadas: pedidos de competência
// cruzada (últimos dias do mês repassados no mês seguinte), subsídio/vale
// lançado à parte, cancelamentos pós-captura.
//
// Auth: segredo VENDAS_CONSOLIDAR_TOKEN (mesmo token do consolidador).
// Body: { mes: "2026-10" }  → confere o mês nas 2 filiais
routerAdd(
  'POST',
  '/backend/v1/vendas/concilia-ifood',
  (e) => {
    function readVal(map, wantKey) {
      if (!map) return ''
      for (const k in map) {
        if (String(k).toLowerCase() === wantKey) {
          const v = map[k]
          if (v === null || v === undefined) return ''
          if (Array.isArray(v)) return v.length > 0 ? String(v[0]) : ''
          return String(v)
        }
      }
      return ''
    }

    const token =
      readVal(e.requestInfo().headers, 'x-iftoken') || readVal(e.requestInfo().query, 'token')
    let expected = ''
    try {
      expected = $secrets.get('VENDAS_CONSOLIDAR_TOKEN') || ''
    } catch (errS) {
      expected = ''
    }
    if (!expected || token !== expected) {
      return e.json(401, { error: 'Token inválido' })
    }

    const body = e.requestInfo().body || {}
    const mes = String(body.mes || '').trim()
    if (!/^\d{4}-\d{2}$/.test(mes)) {
      return e.json(400, { error: 'mes deve ser YYYY-MM' })
    }
    const ano = mes.slice(0, 4)
    const mm = mes.slice(5, 7)
    const de = mes + '-01'
    // primeiro dia do mês seguinte (exclusivo)
    let anoFim = parseInt(ano, 10)
    let mmFim = parseInt(mm, 10) + 1
    if (mmFim > 12) {
      mmFim = 1
      anoFim += 1
    }
    const ate = anoFim + '-' + String(mmFim).padStart(2, '0') + '-01'

    const filiais = ['Santo Disco', 'Spazio']
    const resultados = []

    for (const filial of filiais) {
      const slug = filial.toLowerCase().replace(/[^a-z0-9]+/g, '-')
      const loteMensal = 'ifood-' + slug + '-' + mes

      // A) lançamentos do lote mensal (todas as contas — reporta por conta)
      let mensais = []
      try {
        mensais = $app.findRecordsByFilter(
          'lancamentos',
          'lote_id = {:l} && ativo = true',
          '',
          100,
          0,
          { l: loteMensal },
        )
      } catch (errL) {
        mensais = []
      }
      const porContaMensal = {}
      let marketplaces = 0
      let temMensal = mensais.length > 0
      for (const r of mensais) {
        const cid = String(r.get('conta') || '')
        const val = Number(r.get('valor') || 0)
        porContaMensal[cid] = (porContaMensal[cid] || 0) + val
        // conta 1000006 Marketplaces (online) OU 1000012 Receita Bruta iFood
        // (1000012 é a conta usada pelo ingest atual)
        porContaMensal['_' + cid] = true
      }

      // resolve qual id é 1000012/1000006
      function contaCodigo(cid) {
        try {
          const recs = $app.findRecordsByFilter('plano_contas_itens', 'id = {:c}', '', 1, 0, {
            c: cid,
          })
          return recs.length > 0 ? String(recs[0].get('codigo') || '') : ''
        } catch (errC) {
          return ''
        }
      }
      for (const r of mensais) {
        const cod = contaCodigo(String(r.get('conta') || ''))
        if (cod === '1000006' || cod === '1000012') marketplaces += Number(r.get('valor') || 0)
      }

      // B) vendas IFood Online do mês
      let vendas = []
      try {
        vendas = $app.findRecordsByFilter(
          'vendas',
          "filial = {:f} && modalidade = 'IFood Online' && (ativo = true || ativo = null) && data >= {:de} && data < {:ate}",
          '',
          5000,
          0,
          { f: filial, de: de + ' 00:00:00.000Z', ate: ate + ' 00:00:00.000Z' },
        )
      } catch (errV) {
        vendas = []
      }
      let somaVendas = 0
      let nVendas = 0
      const porDia = {}
      for (const v of vendas) {
        const val = Number(v.get('valor') || 0)
        somaVendas += val
        nVendas += 1
        const d = String(v.get('data') || '').slice(0, 10)
        porDia[d] = (porDia[d] || 0) + val
      }

      resultados.push({
        filial: filial,
        lote_mensal: loteMensal,
        lote_existe: temMensal,
        marketplaces_mensal: Math.round(marketplaces * 100) / 100,
        ifood_online_vendas: Math.round(somaVendas * 100) / 100,
        n_vendas: nVendas,
        diferenca: Math.round((marketplaces - somaVendas) * 100) / 100,
        por_dia: porDia,
      })
    }

    return e.json(200, { success: true, mes: mes, resultados: resultados })
  },
  // Leitura pura — não cria, não altera, não apaga.
)
