// pocketbase/hooks/vendas_ingest_automacao.js
//
// =============================================================================
// CADA MACACO NO SEU GALHO (Fábio, 11/12/2026)
//
// "Quero atualização automática: atualizou venda, entrou na DRE, Vendas em
//  Receitas e itens vendidos nos CMVs (produtos e insumos)."
//
// SEM CRON. O gatilho é o EVENTO. Quando a venda ou o item de venda entra, este
// hook garante duas coisas para AQUELE dia:
//   1) CMV   — o custo do que foi vendido, na conta do item (inline, sem HTTP)
//   2) RECEITA — receita bruta e taxas por modalidade (rota existente, via HTTP)
// A DRE é consequência: ela recalcula da base a cada leitura.
//
// POR QUE O CMV É INLINE E A RECEITA NÃO:
// a consolidação de receita tem 2.000 linhas de régua (desconto, taxa, lote,
// idempotência) — duplicar isso aqui criaria duas réguas que divergem. Já o CMV
// é curto, eu o escrevi hoje e ele é idempotente por dia. Então: CMV inline
// (rápido e sem rede), receita por chamada à rota que já existe.
//
// DEBOUNCE: a ingestão cria vendas em rajada (um dia pode ser 200 registros).
// Sem debounce seriam 200 recálculos do mesmo dia. Aqui roda no máximo 1× por
// dia a cada 60 segundos; as demais chamadas saem imediatamente.
//
// NUNCA BLOQUEIA A VENDA: todo o corpo é try/catch. Se falhar, loga com
// prefixo [automacao] e a venda segue gravada. Erro aqui não é erro do usuário.
//
// ESCOPO JSVM (Goja): NADA pode ficar no topo do arquivo — nem função, nem
// variável. Cada callback carrega a própria cópia da lógica.
// =============================================================================

onRecordAfterCreateSuccess((e) => {
  try {
    e.next()

    // ---------- debounce ----------
    const agora = Date.now()
    if (!e.app || !e.app.store) {
      // sem store não há como debouncear: segue (é 1 chamada, não rajada)
    } else {
      const chave = 'automacao_' + String(e.record.getString('data') || '').slice(0, 10)
      const ultima = Number(e.app.store().get(chave) || 0)
      if (agora - ultima < 60000) return
      e.app.store().set(chave, agora)
    }

    const dia = String(e.record.getString('data') || '').slice(0, 10)
    if (!dia) return

    // ---------- CMV do dia, inline ----------
    const norm = function (s) {
      let x = String(s || '')
        .trim()
        .toUpperCase()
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

    const produtos = $app.findRecordsByFilter('produtos', 'ativo = true', '', 0, 0)
    const prodPorNome = {}
    for (let i = 0; i < produtos.length; i++) {
      const k = norm(produtos[i].getString('nome'))
      if (!k) continue
      if (!prodPorNome[k]) prodPorNome[k] = []
      prodPorNome[k].push(produtos[i])
    }

    const skus = $app.findRecordsByFilter('skus', '', '', 0, 0)
    const skuPorId = {}
    for (let i = 0; i < skus.length; i++) skuPorId[skus[i].id] = skus[i]

    const ficha = $app.findRecordsByFilter('produto_insumos', '', '', 0, 0)
    const ftPorProduto = {}
    for (let i = 0; i < ficha.length; i++) {
      const f = ficha[i]
      const pid = String(f.getString('produto_id') || '')
      if (!pid) continue
      if (!ftPorProduto[pid]) ftPorProduto[pid] = []
      ftPorProduto[pid].push(f)
    }

    const cacheCusto = {}
    const custoDoProduto = function (pid, vis, prof) {
      if (cacheCusto[pid] !== undefined) return cacheCusto[pid]
      if (prof === undefined) prof = 0
      if (!vis) vis = {}
      if (vis[pid] || prof > 6) return 0
      vis[pid] = true
      const linhas = ftPorProduto[pid] || []
      let total = 0
      for (let i = 0; i < linhas.length; i++) {
        const l = linhas[i]
        const q = Number(l.get('quantidade') || 0)
        if (!(q > 0)) continue
        if (String(l.getString('item_tipo') || 'sku') === 'produto') {
          const comp = String(l.getString('produto_componente_id') || '')
          if (comp) total += q * custoDoProduto(comp, vis, prof + 1)
        } else {
          const sk = skuPorId[String(l.getString('sku_id') || '')]
          if (sk) total += q * Number(sk.get('custo') || 0)
        }
      }
      delete vis[pid]
      cacheCusto[pid] = total
      return total
    }

    const plano = $app.findRecordsByFilter('plano_contas_itens', '', 'codigo', 0, 0)
    const contaPorCodigo = {}
    for (let i = 0; i < plano.length; i++) {
      const p = plano[i]
      const cod = String(p.getString('codigo') || '').trim()
      if (p.getBool('ativo') && cod) contaPorCodigo[cod] = p
    }

    const PAD = /^(\d+)\s*\/\s*(\d+)\s*-\s*(.+)$/
    const itens = $app.findRecordsByFilter(
      'vendas_itens',
      'data = "' + dia + ' 00:00:00.000Z" && cmv_status = "ok"',
      '',
      0,
      0,
    )

    const buckets = {}
    for (let i = 0; i < itens.length; i++) {
      const it = itens[i]
      const filial = String(it.getString('filial') || '').trim()
      if (!filial) continue
      const qtd = Number(it.get('quantidade') || 0) || 1

      const partes = String(it.getString('sabores') || '').split('|')
      let custoLinha = 0
      let contaId = ''
      let pesoTotal = 0
      const sab = []
      for (let s = 0; s < partes.length; s++) {
        const m = String(partes[s]).trim().match(PAD)
        if (m) {
          const num = Number(m[1])
          const den = Number(m[2])
          if (den > 0 && num > 0) {
            sab.push({ num: num, den: den, nome: m[3].trim() })
            pesoTotal += num / den
          }
        }
      }

      if (sab.length > 0) {
        if (pesoTotal <= 0) pesoTotal = 1
        for (let s = 0; s < sab.length; s++) {
          const fracao = sab[s].num / sab[s].den / pesoTotal
          const cands = prodPorNome[norm(sab[s].nome)] || []
          let melhor = 0
          let melhorProd = null
          for (let c = 0; c < cands.length; c++) {
            const cv = custoDoProduto(cands[c].id)
            if (cv > melhor) {
              melhor = cv
              melhorProd = cands[c]
            }
          }
          if (melhor > 0) {
            custoLinha += fracao * melhor * qtd
            if (!contaId && melhorProd) {
              const conta = contaPorCodigo[String(melhorProd.get('codigo') || '').trim()]
              if (conta) contaId = conta.id
            }
          }
        }
      } else {
        const cands = prodPorNome[norm(it.getString('produto') || '')] || []
        let melhor = 0
        let melhorProd = null
        for (let c = 0; c < cands.length; c++) {
          const cv = custoDoProduto(cands[c].id)
          if (cv > melhor) {
            melhor = cv
            melhorProd = cands[c]
          }
        }
        if (melhor > 0) {
          custoLinha = melhor * qtd
          if (melhorProd) {
            const conta = contaPorCodigo[String(melhorProd.get('codigo') || '').trim()]
            if (conta) contaId = conta.id
          }
        }
      }

      if (custoLinha > 0 && contaId) {
        const comp = dia.slice(0, 7) + '-01 00:00:00.000Z'
        const chave = filial + '|' + contaId
        if (!buckets[chave]) {
          buckets[chave] = { filial: filial, conta: contaId, comp: comp, valor: 0 }
        }
        buckets[chave].valor += custoLinha
      }
    }

    // idempotência: apaga só o cmv-venda DESTE dia
    const antigos = $app.findRecordsByFilter(
      'lancamentos',
      'origem_importacao = "cmv-venda" && data_competencia = "' +
        dia.slice(0, 7) +
        '-01 00:00:00.000Z"',
      '',
      0,
      0,
    )
    for (let i = 0; i < antigos.length; i++) {
      $app.delete(antigos[i])
    }

    const col = $app.findCollectionByNameOrId('lancamentos')
    let criados = 0
    for (const k in buckets) {
      const b = buckets[k]
      const valor = Math.round(b.valor * 100) / 100
      if (!(valor > 0)) continue
      try {
        const rec = new Record(col)
        rec.set('tipo', 'Debito')
        rec.set('natureza', 'Debito')
        rec.set('data', b.comp)
        rec.set('data_competencia', b.comp)
        rec.set('vencimento', b.comp)
        rec.set('valor', valor)
        rec.set('conta', b.conta)
        rec.set('filial', b.filial)
        rec.set('descricao', 'CMV por venda — ' + dia.slice(0, 7))
        rec.set('origem_importacao', 'cmv-venda')
        rec.set('tipo_mov', 'Nao Gera XML')
        rec.set('ativo', true)
        rec.set('validado', true)
        rec.set('liquidado', false)
        rec.set('conciliado', false)
        rec.set('aguardando_aprovacao', false)
        rec.set('qtd', 0)
        rec.set('lote_id', 'cmv-venda-' + b.filial + '-' + dia.slice(0, 7))
        $app.save(rec)
        criados++
      } catch (errR) {
        console.error('[automacao] cmv linha: ' + String(errR))
      }
    }

    // ---------- RECEITA do dia, pela rota que já existe ----------
    let receitaStatus = 'nao executada'
    try {
      let tok = ''
      try {
        tok = $secrets.get('VENDAS_CONSOLIDAR_TOKEN') || ''
      } catch (_t) {
        tok = ''
      }
      let base = ''
      try {
        base = $secrets.get('PB_INSTANCE_URL') || ''
      } catch (_b) {
        base = ''
      }
      base = String(base).replace(/\/+$/, '')
      if (tok && !base) receitaStatus = 'PB_INSTANCE_URL ausente'
      if (tok && base) {
        const res = $http.send({
          url: base + '/backend/v1/vendas/consolidar',
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-iftoken': tok },
          body: JSON.stringify({ dia: dia }),
          timeout: '20s',
        })
        receitaStatus = String(res.status)
      }
    } catch (errV) {
      receitaStatus = 'falhou: ' + String(errV).slice(0, 80)
    }

    console.log('[automacao] ' + dia + ' cmv_lancamentos=' + criados + ' receita=' + receitaStatus)
  } catch (err) {
    console.error('[automacao] falhou: ' + String(err))
  }
}, 'vendas_itens')

// -----------------------------------------------------------------------------
// A venda (cabeçalho) também dispara: há venda que entra sem item no mesmo lote
// (venda por modalidade) e a receita precisa existir mesmo assim.
// -----------------------------------------------------------------------------
onRecordAfterCreateSuccess((e) => {
  try {
    e.next()

    const dia = String(e.record.getString('data') || '').slice(0, 10)
    if (!dia) return

    const chave = 'automacao_rec_' + dia
    const agora = Date.now()
    try {
      const ultima = Number(e.app.store().get(chave) || 0)
      if (agora - ultima < 60000) return
      e.app.store().set(chave, agora)
    } catch (_s) {}

    let tok = ''
    try {
      tok = $secrets.get('VENDAS_CONSOLIDAR_TOKEN') || ''
    } catch (_t) {
      tok = ''
    }
    if (!tok) return

    let base = ''
    try {
      base = $secrets.get('PB_INSTANCE_URL') || ''
    } catch (_b) {
      base = ''
    }
    base = String(base).replace(/\/+$/, '')
    if (!base) throw new Error('PB_INSTANCE_URL ausente: chamada à própria instância cancelada')

    const res = $http.send({
      url: base + '/backend/v1/vendas/consolidar',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-iftoken': tok },
      body: JSON.stringify({ dia: dia }),
      timeout: '20s',
    })
    console.log('[automacao] venda ' + dia + ' receita=' + String(res.status))
  } catch (err) {
    console.error('[automacao] venda falhou: ' + String(err))
  }
}, 'vendas')
