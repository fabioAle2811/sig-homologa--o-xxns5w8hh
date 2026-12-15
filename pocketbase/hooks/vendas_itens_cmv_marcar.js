// pocketbase/hooks/vendas_itens_cmv_marcar.js
//
// =============================================================================
// MARCAÇÃO DE CMV NO ITEM DE VENDA (Fábio, 10/12/2026)
//
// ROTA: POST /backend/v1/vendas/marcar-cmv
//   ?exec=1  grava · sem a flag = DRY-RUN (só conta e devolve amostra)
//   ?desde=AAAA-MM-DD  limita o recorte (default: tudo)
//
// O QUE FAZ, por linha de `vendas_itens`:
//   1. Decide se a linha é custo (nao_cmv para taxa de entrega/serviço/ajuste)
//   2. Acha o produto de cada sabor (pizza) ou do nome da linha
//   3. Verifica se esse produto tem ficha técnica (produto_insumos)
//   4. Grava cmv_status, cmv_cobertura (0-100) e cmv_detalhe
//
// O CAMPO `sabores` É 100% PARSEÁVEL (medido: 2.967 linhas, zero falha) no
// formato "1/3 - Nome | 1/2 - Nome". IMPORTANTE: existem linhas cuja soma das
// frações NÃO é 1 (ex.: 1/2+1/2+1/3+1/3+1/3 = 5/3) — por isso a cobertura é
// calculada dividindo pelo PESO TOTAL das frações, nunca por denominador fixo.
//
// ESCOPO JSVM: toda a lógica dentro do callback.
// =============================================================================

routerAdd('POST', '/backend/v1/vendas/marcar-cmv', (e) => {
  try {
    const info = e.requestInfo() || {}
    const query = info.query || {}

    const lerFlag = function (v) {
      if (v === undefined || v === null) return false
      if (Array.isArray(v)) v = v.length ? v[0] : ''
      const s = String(v).trim().toLowerCase()
      return s === '1' || s === 'true' || s === 'sim' || s === 'yes'
    }
    const lerTexto = function (v) {
      if (v === undefined || v === null) return ''
      if (Array.isArray(v)) v = v.length ? v[0] : ''
      return String(v).trim()
    }

    const exec = lerFlag(query.exec)
    const desde = lerTexto(query.desde)

    // ---------- 1) normalização de nome ----------
    const norm = function (s) {
      let x = String(s || '')
        .trim()
        .toUpperCase()
      // remove acentos (faixa declarada explicitamente; JSVM não tem normalize)
      const de = 'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ'
      const para = 'AAAAAEEEEIIIIOOOOOUUUUCN'
      let out = ''
      for (let i = 0; i < x.length; i++) {
        const ch = x.charAt(i)
        const pos = de.indexOf(ch)
        out += pos >= 0 ? para.charAt(pos) : ch
      }
      out = out.replace(/[^A-Z0-9 ]+/g, ' ')
      out = out.replace(/\s+/g, ' ')
      return out.trim()
    }

    // ---------- 2) catálogo ----------
    const produtos = $app.findRecordsByFilter('produtos', 'ativo = true', '', 0, 0)
    const prodPorNome = {}
    const prodPorId = {}
    for (let i = 0; i < produtos.length; i++) {
      const p = produtos[i]
      prodPorId[p.id] = p
      const k = norm(p.getString('nome'))
      if (k) {
        if (!prodPorNome[k]) prodPorNome[k] = []
        prodPorNome[k].push(p)
      }
    }

    // ficha técnica: conta linhas por produto
    const ficha = $app.findRecordsByFilter('produto_insumos', '', '', 0, 0)
    const ftPorProduto = {}
    for (let i = 0; i < ficha.length; i++) {
      const f = ficha[i]
      let pid = f.getString('produto_id')
      if (!pid) pid = f.getString('produto')
      if (pid) ftPorProduto[pid] = (ftPorProduto[pid] || 0) + 1
    }

    const temFt = function (produtoId) {
      return (ftPorProduto[produtoId] || 0) > 0
    }

    // ---------- 3) quais linhas NÃO são custo ----------
    const ehNaoCmv = function (nome) {
      const n = norm(nome)
      if (!n) return true
      if (n.indexOf('TAXA') === 0) return true
      if (n.indexOf('AJUSTE') === 0) return true
      if (n === 'MIX' || n === 'ENTREGA') return true
      if (n.indexOf('CORNICCIONE') === 0) return true
      return false
    }

    // ---------- 4) parser de sabores ----------
    // "1/3 - Escarola Speciale | 1/3 - CalaCheese"
    const parseSabores = function (texto) {
      const out = []
      if (!texto) return out
      const partes = String(texto).split('|')
      for (let i = 0; i < partes.length; i++) {
        const p = partes[i].trim()
        const m = p.match(/^(\d+)\s*\/\s*(\d+)\s*-\s*(.+)$/)
        if (m) {
          const num = Number(m[1])
          const den = Number(m[2])
          if (den > 0 && num > 0) {
            out.push({ fracao: num / den, nome: m[3].trim() })
            continue
          }
        }
        if (p) out.push({ fracao: 1, nome: p })
      }
      return out
    }

    // ---------- 5) avaliação de uma linha ----------
    const avaliarLinha = function (item) {
      const nomeLinha = item.getString('produto') || ''
      const saboresTxt = item.getString('sabores') || ''

      if (ehNaoCmv(nomeLinha)) {
        return { status: 'nao_cmv', cobertura: 100, detalhe: 'linha não é custo' }
      }

      const sabores = parseSabores(saboresTxt)

      // Caminho A: linha de pizza com sabores
      if (sabores.length > 0) {
        let pesoTotal = 0
        let pesoCoberto = 0
        const semFt = []
        const semProduto = []

        for (let i = 0; i < sabores.length; i++) {
          const s = sabores[i]
          pesoTotal += s.fracao
          const chave = norm(s.nome)
          const cands = prodPorNome[chave] || []
          if (cands.length === 0) {
            semProduto.push(s.nome)
            continue
          }
          let algumComFt = false
          for (let j = 0; j < cands.length; j++) {
            if (temFt(cands[j].id)) {
              algumComFt = true
              break
            }
          }
          if (algumComFt) {
            pesoCoberto += s.fracao
          } else {
            semFt.push(s.nome)
          }
        }

        const cobertura = pesoTotal > 0 ? Math.round((pesoCoberto / pesoTotal) * 1000) / 10 : 0

        let status = 'ok'
        if (cobertura <= 0) {
          status = semProduto.length === sabores.length ? 'sem_produto' : 'sem_ft'
        } else if (cobertura < 100) {
          status = 'sem_ft'
        }

        let detalhe = ''
        if (semFt.length > 0) detalhe += 'sem FT: ' + semFt.join(', ')
        if (semProduto.length > 0) {
          if (detalhe) detalhe += ' · '
          detalhe += 'sem produto: ' + semProduto.join(', ')
        }
        if (detalhe.length > 290) detalhe = detalhe.substring(0, 290)

        return { status: status, cobertura: cobertura, detalhe: detalhe }
      }

      // Caminho B: linha comum, resolve pelo nome
      const chave = norm(nomeLinha)
      const cands = prodPorNome[chave] || []
      if (cands.length === 0) {
        return {
          status: 'sem_produto',
          cobertura: 0,
          detalhe: 'sem produto: ' + nomeLinha.substring(0, 60),
        }
      }
      for (let j = 0; j < cands.length; j++) {
        if (temFt(cands[j].id)) {
          return { status: 'ok', cobertura: 100, detalhe: '' }
        }
      }
      return {
        status: 'sem_ft',
        cobertura: 0,
        detalhe: 'sem FT: ' + nomeLinha.substring(0, 60),
      }
    }

    // ---------- 6) recorte ----------
    let filtro = ''
    if (desde) filtro = 'data >= "' + desde + ' 00:00:00.000Z"'
    const itens = $app.findRecordsByFilter('vendas_itens', filtro, '', 0, 0)

    // ---------- 7) avalia ----------
    const resumo = {}
    const porStatusValor = {}
    const filaSemFt = {}
    const avaliados = []

    for (let i = 0; i < itens.length; i++) {
      const it = itens[i]
      const r = avaliarLinha(it)
      const valor = Number(it.get('valor') || 0)
      resumo[r.status] = (resumo[r.status] || 0) + 1
      porStatusValor[r.status] = (porStatusValor[r.status] || 0) + valor

      if (r.status === 'sem_ft' || r.status === 'sem_produto') {
        const nome = it.getString('produto') || ''
        const k = nome
        if (!filaSemFt[k]) filaSemFt[k] = { nome: nome, linhas: 0, valor: 0 }
        filaSemFt[k].linhas += 1
        filaSemFt[k].valor += valor
      }

      avaliados.push({ id: it.id, r: r })
    }

    // fila ordenada por valor
    const fila = Object.keys(filaSemFt)
      .map(function (k) {
        return filaSemFt[k]
      })
      .sort(function (a, b) {
        return b.valor - a.valor
      })
      .slice(0, 25)

    if (!exec) {
      return e.json(200, {
        success: true,
        dry_run: true,
        linhas_avaliadas: itens.length,
        por_status: resumo,
        valor_por_status: porStatusValor,
        fila_sem_cmv: fila,
        aviso: 'Nada foi gravado. Use ?exec=1 para marcar.',
      })
    }

    // ---------- 8) grava ----------
    let gravados = 0
    let erros = 0
    for (let i = 0; i < avaliados.length; i++) {
      const a = avaliados[i]
      try {
        const rec = $app.findRecordById('vendas_itens', a.id)
        rec.set('cmv_status', a.r.status)
        rec.set('cmv_cobertura', a.r.cobertura)
        rec.set('cmv_detalhe', a.r.detalhe || '')
        $app.save(rec)
        gravados += 1
      } catch (err) {
        erros += 1
        if (erros <= 5) {
          console.error('[marcar_cmv] falha em ' + a.id + ': ' + String(err))
        }
      }
    }

    return e.json(200, {
      success: true,
      dry_run: false,
      linhas_avaliadas: itens.length,
      gravados: gravados,
      erros: erros,
      por_status: resumo,
      valor_por_status: porStatusValor,
      fila_sem_cmv: fila,
    })
  } catch (err) {
    console.error('[marcar_cmv] erro geral: ' + String(err))
    return e.json(500, { success: false, mensagem: String(err) })
  }
})
