// Server-side route: POST /backend/v1/vendas-itens/ingest
// CRM enriquecimento — ingest de ITENS de pedido (rel 3 Vendas Analítico +
// rel 24 pizzas/sabores + rel 120 entregas) na coleção `vendas_itens`.
//
// Auth: ?token= ou header X-IfToken com segredo VENDAS_ITENS_INGEST_TOKEN.
// Body:
// { filial: "Santo Disco", data: "2026-10-04", itens: [ {
//     numero_pedido: "060975", id_ped: "62899", cliente: "Leandro Ferro",
//     produto: "Grande", quantidade: 1, valor: 89.9,
//     sabores: "1/2 Lusa", grupo: "Fermentação Natural",
//     observacao: "", entregador: "Neto", hora_entrega: "23:19",
//     duracao_min: 17, origem: "rel3" } ],
//   get_lote?: true, delete_lote?: true }
// Idempotência: lote_id = "vitens-<filial-slug>-<data>"; reenvio substitui.
// v2 (2026-10-08): AGREGA duplicados que colidiriam com o índice único
// (lote+pedido+produto+sabores) — o rel 24 às vezes divide o mesmo produto
// em linhas fracionárias no mesmo pedido (ex.: garrafa 2L = 0,33+0,33+0,35).
// Somar quantidade e valor mantém o total correto e satisfaz o índice.
// v3 (2026-10-10): aceita id_ped (rel 3 traz idPed — join determinístico).
routerAdd('POST', '/backend/v1/vendas-itens/ingest', (e) => {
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
    expected = $secrets.get('VENDAS_ITENS_INGEST_TOKEN') || ''
  } catch (err) {
    expected = ''
  }
  if (!expected || token !== expected) {
    return e.json(401, { error: 'Token inválido' })
  }

  const body = e.requestInfo().body || {}
  const filialRecebida = String(body.filial || '').trim()
  const dataStr = String(body.data || '').trim()
  const itens = Array.isArray(body.itens) ? body.itens : []

  // FIX 28/10: filial é RELATION → resolver NOME/slug para ID ANTES de gravar.
  // O hook gravava texto ("Spazio") e a mig 0312 converteu o campo para relation —
  // registros gravados depois sumiram da tela (1.264 itens de 23-25/10).
  let filial = filialRecebida
  const filiaisLista = []
  try {
    const fl = $app.findRecordsByFilter('filiais', '', '', 100, 0)
    for (let fi = 0; fi < fl.length; fi++) filiaisLista.push(fl[fi])
  } catch (errFil) {
    filiaisLista.length = 0
  }
  {
    const idsValidos = {}
    const mapa = {}
    for (let fi = 0; fi < filiaisLista.length; fi++) {
      const f = filiaisLista[fi]
      idsValidos[String(f.id)] = true
      for (const campo of ['nome', 'nome_fantasia']) {
        const n = String(f.get(campo) || '')
          .trim()
          .toLowerCase()
        if (n) mapa[n] = f.id
      }
    }
    // Apelido do grupo (Fábio): 'Spazio' → cadastro 'Spazio Santo Disco'
    if (mapa['spazio santo disco'] && !mapa['spazio']) {
      mapa['spazio'] = mapa['spazio santo disco']
    }
    if (!idsValidos[String(filial)]) {
      const chave = String(filial).toLowerCase()
      filial = mapa[chave] || mapa[chave.replace(/[^a-z0-9]+/g, '-')] || ''
    }
  }
  if (!filial) return e.json(400, { error: 'filial inválida (não resolvível para ID)' })

  // nome canônico da filial (p/ validação e slug do lote) — vem do próprio registro
  let filialNome = filialRecebida
  for (let fi = 0; fi < filiaisLista.length; fi++) {
    if (String(filiaisLista[fi].id) === String(filial)) {
      filialNome = String(filiaisLista[fi].get('nome') || '').trim() || filialRecebida
      break
    }
  }

  // validação: filial JÁ é ID resolvido — aceita o nome canônico do cadastro
  // ('Spazio Santo Disco') OU os apelidos do grupo
  const filiaisValidas = ['Santo Disco', 'Spazio', 'BSide', 'Spazio Santo Disco']
  if (filiaisValidas.indexOf(filialNome) === -1) return e.json(400, { error: 'filial inválida' })
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataStr))
    return e.json(400, { error: 'data deve ser YYYY-MM-DD' })

  // slug HISTÓRICO do lote (vitens-<slug>-<data>): 'Spazio Santo Disco' → 'spazio'
  // (mudar o slug quebraria a idempotência — lotes gêmeos, bug 28/10)
  const slugMap = { 'spazio santo disco': 'spazio', 'santo disco': 'santo-disco', bside: 'bside' }
  const slug =
    slugMap[filialNome.toLowerCase()] || filialNome.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  const loteId = 'vitens-' + slug + '-' + dataStr

  // ---- modo leitura
  if (body.get_lote === true) {
    try {
      const recs = $app.findRecordsByFilter('vendas_itens', 'lote_id = {:l}', '', 5000, 0, {
        l: loteId,
      })
      return e.json(200, { success: true, lote_id: loteId, total: recs.length })
    } catch (err) {
      return e.json(500, { error: 'falha ao ler lote', detalhe: String(err) })
    }
  }
  // ---- modo exclusão
  if (body.delete_lote === true) {
    let removidos = 0
    try {
      const antigos = $app.findRecordsByFilter('vendas_itens', 'lote_id = {:l}', '', 5000, 0, {
        l: loteId,
      })
      for (let j = 0; j < antigos.length; j++) {
        $app.delete(antigos[j])
        removidos++
      }
    } catch (err) {
      return e.json(500, { error: 'falha ao remover lote', detalhe: String(err) })
    }
    return e.json(200, { success: true, lote_id: loteId, removidos: removidos })
  }

  if (itens.length === 0 || itens.length > 5000) {
    return e.json(400, { error: 'itens deve ter entre 1 e 5000 itens' })
  }

  function normalizaNome(s) {
    let out = String(s || '').normalize('NFKD')
    out = out.replace(/[\u0300-\u036f]/g, '')
    out = out.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ')
    return out.replace(/\s+/g, ' ').trim()
  }

  // Resolução de produto_id casando com produtos (nome normalizado ou código)
  const produtoCachePorTexto = {}
  let produtosCacheLista = null

  function resolverProduto(textoProduto) {
    const raw = String(textoProduto || '').trim()
    if (!raw) return ''
    if (produtoCachePorTexto[raw] !== undefined) {
      return produtoCachePorTexto[raw]
    }

    if (produtosCacheLista === null) {
      try {
        produtosCacheLista = $app.findRecordsByFilter('produtos', 'ativo = true', 'id', 0, 0)
      } catch (errP) {
        try {
          produtosCacheLista = $app.findRecordsByFilter('produtos', '', 'id', 0, 0)
        } catch (_) {
          produtosCacheLista = []
        }
      }
    }

    const pNorm = normalizaNome(raw)
    const isNum = /^\d+$/.test(raw)
    const numVal = isNum ? Number(raw) : null

    // 1. Casamento por codigo (quando raw for numérico)
    if (isNum && numVal !== null) {
      const matchesCod = produtosCacheLista.filter((p) => {
        const cod = Number(p.get ? p.get('codigo') : p.codigo)
        return cod === numVal
      })
      if (matchesCod.length === 1) {
        produtoCachePorTexto[raw] = matchesCod[0].id
        return matchesCod[0].id
      }
      if (matchesCod.length > 1) {
        produtoCachePorTexto[raw] = ''
        return ''
      }
    }

    // 2. Casamento por nome normalizado
    if (pNorm) {
      const matchesNome = produtosCacheLista.filter((p) => {
        const nm = String(p.get ? p.get('nome') : p.nome || '')
        return normalizaNome(nm) === pNorm
      })
      if (matchesNome.length === 1) {
        produtoCachePorTexto[raw] = matchesNome[0].id
        return matchesNome[0].id
      }
      if (matchesNome.length > 1) {
        produtoCachePorTexto[raw] = ''
        return ''
      }
    }

    produtoCachePorTexto[raw] = ''
    return ''
  }

  const erros = []
  const preparados = []
  for (let i = 0; i < itens.length; i++) {
    const it = itens[i] || {}
    const produto = String(it.produto || '').trim()
    if (!produto) {
      erros.push('item ' + i + ': produto vazio')
      continue
    }
    const num = (v) => {
      const n = Number(v)
      return isNaN(n) ? 0 : n
    }
    preparados.push({
      numero_pedido: String(it.numero_pedido || '').trim(),
      id_ped: String(it.id_ped || '').trim(),
      cliente: String(it.cliente || '').trim(),
      cliente_norm: normalizaNome(it.cliente),
      produto: produto,
      quantidade: num(it.quantidade),
      valor: num(it.valor),
      sabores: String(it.sabores || '').trim(),
      grupo: String(it.grupo || '').trim(),
      observacao: String(it.observacao || '').trim(),
      entregador: String(it.entregador || '').trim(),
      hora_entrega: String(it.hora_entrega || '').trim(),
      duracao_min:
        it.duracao_min === undefined || it.duracao_min === '' ? null : num(it.duracao_min),
      origem: String(it.origem || '').trim(),
    })
  }
  if (erros.length > 0) return e.json(400, { error: 'validação falhou', erros: erros })

  // ---- AGREGAÇÃO (v2): colisões com o índice único viram UMA linha somada
  const vistos = {}
  const agregados = []
  let itensAgregados = 0
  for (let a = 0; a < preparados.length; a++) {
    const p = preparados[a]
    const chave = p.numero_pedido + '||' + p.produto.toUpperCase() + '||' + p.sabores.toUpperCase()
    if (vistos[chave] !== undefined) {
      const alvo = agregados[vistos[chave]]
      alvo.quantidade = (Number(alvo.quantidade) || 0) + (Number(p.quantidade) || 0)
      // Arredonda frações decorrentes de divisão do rel 24 se muito próximas de inteiro
      if (Math.abs(alvo.quantidade - Math.round(alvo.quantidade)) < 0.02) {
        alvo.quantidade = Math.round(alvo.quantidade)
      }
      alvo.valor = (Number(alvo.valor) || 0) + (Number(p.valor) || 0)
      itensAgregados++
    } else {
      vistos[chave] = agregados.length
      agregados.push(p)
    }
  }

  let substituidos = 0
  let inseridos = 0
  try {
    const col = $app.findCollectionByNameOrId('vendas_itens')
    const antigos = $app.findRecordsByFilter('vendas_itens', 'lote_id = {:l}', '', 5000, 0, {
      l: loteId,
    })
    for (let j = 0; j < antigos.length; j++) {
      $app.delete(antigos[j])
      substituidos++
    }
    for (let k = 0; k < agregados.length; k++) {
      const p = agregados[k]
      const rec = new Record(col)
      rec.set('filial', filial)
      rec.set('data', dataStr + ' 00:00:00.000Z')
      rec.set('numero_pedido', p.numero_pedido)
      if (p.id_ped) rec.set('id_ped', p.id_ped)
      rec.set('cliente', p.cliente)
      rec.set('cliente_norm', p.cliente_norm)
      rec.set('produto', p.produto)
      rec.set('quantidade', p.quantidade)
      rec.set('valor', p.valor)
      rec.set('sabores', p.sabores)
      rec.set('grupo', p.grupo)
      rec.set('observacao', p.observacao)
      rec.set('entregador', p.entregador)
      rec.set('hora_entrega', p.hora_entrega)
      rec.set('duracao_min', p.duracao_min)
      rec.set('origem', p.origem)
      rec.set('lote_id', loteId)
      const pIdResolved = resolverProduto(p.produto)
      if (pIdResolved) {
        rec.set('produto_id', pIdResolved)
      }
      $app.save(rec)
      inseridos++
    }
  } catch (err) {
    return e.json(500, { error: 'falha ao gravar lote', detalhe: String(err) })
  }

  return e.json(200, {
    success: true,
    lote_id: loteId,
    filial: filial,
    data: dataStr,
    inseridos: inseridos,
    substituidos: substituidos,
    itens_agregados: itensAgregados,
  })
})
