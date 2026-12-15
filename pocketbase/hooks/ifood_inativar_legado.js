// ROTA: POST /backend/v1/ifood/inativar-legado
//
// Inativa, EM LOTE e dentro do processo, os lançamentos da PERNA ANTIGA do
// canal iFood — tudo que a régua por pedido substituiu. Existe porque fazer
// isso por PATCH REST custa ~25 min por mês (1.400 requisições + rate limit
// 429 do PocketBase). Aqui é $app direto: segundos.
//
// O QUE ELA INATIVA (só isto — nunca toca em ifood-regua-*):
//   1. receita iFood do MOGO      -> lote 'vendas-granular-*' na conta 1000012
//   2. dedução 2101104 do motor   -> lote 'dre-vendas-*'      na conta 2101104
//   3. par legado 2101116         -> lote 'dre-vendas-*'      na conta 2101116
//   4. lotes Sob Demanda antigos  -> lote 'sob-demanda-*'
//   5. lotes MENSAIS antigos      -> lote 'ifood-<filial>-<AAAA-MM>' (jan–ago)
//
// TRAVAS (todas obrigatórias, nesta ordem):
//   a) período explícito (data_competencia entre `de` e `ate`) — nunca varre a base toda
//   b) NUNCA inativa registro conciliado / liquidado / editado (vai para `preservados`)
//   c) NUNCA toca em lote 'ifood-regua-*' (a fonte nova)
//   d) no lote MENSAL, só inativa linhas cujo `conta_codigo` do CONC indique iFood —
//      na prática: recusa o mês inteiro se aparecer conta fora do mapa iFood, e
//      reporta para decisão humana
//   e) NUNCA apaga: ativo=false + observação de trilha
//   f) dry_run é o PADRÃO: só executa com `dry_run: false` explícito
//
// Auth: ?token= com IFOOD_PEDIDOS_TOKEN (mesmo segredo da régua).
// Body: { de: '2026-09-01', ate: '2026-10-01', dry_run: true,
//         incluir: ['mogo','deducao2101104','legado2116','sob_demanda','mensais'] }

routerAdd('POST', '/backend/v1/ifood/inativar-legado', (e) => {
  function readQ(map, k) {
    if (!map) return ''
    for (const kk in map) {
      if (String(kk).toLowerCase() === k) {
        const v = map[kk]
        if (Array.isArray(v)) return v.length ? String(v[0]) : ''
        return v === null || v === undefined ? '' : String(v)
      }
    }
    return ''
  }
  const token = readQ(e.requestInfo().query, 'token') || readQ(e.requestInfo().headers, 'x-iftoken')
  let expected = ''
  try {
    expected = $secrets.get('IFOOD_PEDIDOS_TOKEN') || ''
  } catch (_) {
    expected = ''
  }
  if (!e.requestInfo().auth && (!expected || token !== expected)) {
    return e.json(401, { error: 'Token invalido' })
  }

  let body = {}
  try {
    body = e.requestInfo().body || {}
  } catch (_) {
    body = {}
  }
  const de = String(body.de || '')
  const ate = String(body.ate || '')
  const dryRun = body.dry_run !== false
  if (!/^\d{4}-\d{2}-\d{2}$/.test(de) || !/^\d{4}-\d{2}-\d{2}$/.test(ate)) {
    return e.json(400, { error: 'de e ate obrigatorios no formato AAAA-MM-DD' })
  }
  const incluir =
    Array.isArray(body.incluir) && body.incluir.length
      ? body.incluir
      : ['mogo', 'deducao2101104', 'legado2116', 'sob_demanda', 'mensais']
  const quer = (k) => incluir.indexOf(k) >= 0

  // ---- mapa código -> id de conta ----
  const contaPorCodigo = {}
  try {
    const plano = $app.findRecordsByFilter('plano_contas_itens', 'codigo != ""', '', 3000, 0)
    for (const p of plano) contaPorCodigo[String(p.get('codigo') || '')] = p.id
  } catch (errP) {
    return e.json(500, { error: 'falha ao ler plano_contas_itens: ' + String(errP) })
  }
  const cidReceita = contaPorCodigo['1000012'] || ''
  const cid2101104 = contaPorCodigo['2101104'] || ''
  const cid2101116 = contaPorCodigo['2101116'] || ''

  const res = {
    dry_run: dryRun,
    periodo: de + ' .. ' + ate,
    incluir: incluir,
    analisados: 0,
    alvos: 0,
    inativados: 0,
    valor_inativado: 0,
    preservados: 0,
    por_grupo: {},
    preservados_detalhe: [],
    recusas: [],
    erros: [],
  }
  function grupo(nome) {
    if (!res.por_grupo[nome]) res.por_grupo[nome] = { n: 0, valor: 0 }
    return res.por_grupo[nome]
  }

  // ---- coleta paginada do período (só ATIVOS) ----
  const filt = 'ativo = true && data_competencia >= {:de} && data_competencia < {:ate}'
  const coletados = []
  let page = 1
  while (true) {
    let rows = []
    try {
      rows = $app.findRecordsByFilter('lancamentos', filt, 'created', 500, (page - 1) * 500, {
        de: de + ' 00:00:00.000Z',
        ate: ate + ' 00:00:00.000Z',
      })
    } catch (errF) {
      res.erros.push('busca: ' + String(errF))
      break
    }
    if (!rows.length) break
    for (const r of rows) {
      let lot = ''
      let conta = ''
      try {
        lot = String(r.getString('lote_id') || '')
        conta = String(r.get('conta') || '')
      } catch (_) {
        continue
      }
      if (!lot) continue
      // TRAVA (c): a régua nova é intocável
      if (lot.indexOf('ifood-regua') === 0) continue
      coletados.push({
        id: r.id,
        lote: lot,
        conta: conta,
        valor: Math.round(Number(r.get('valor') || 0) * 100) / 100,
        desc: String(r.get('descricao') || ''),
        conc: r.get('conciliado') === true,
        liq: r.get('liquidado') === true,
        edit: r.get('editado') === true,
      })
    }
    page++
    if (page > 400) break // guard
  }
  res.analisados = coletados.length

  // ---- classificação ----
  const alvos = []
  function marcar(it, nome) {
    // TRAVA (b): conciliado/liquidado/editado nunca entra
    if (it.conc || it.liq || it.edit) {
      res.preservados++
      if (res.preservados_detalhe.length < 30) {
        res.preservados_detalhe.push({
          lote: it.lote,
          valor: it.valor,
          motivo: it.conc ? 'conciliado' : it.liq ? 'liquidado' : 'editado',
        })
      }
      return
    }
    alvos.push({ id: it.id, lote: it.lote, grupo: nome, valor: it.valor })
  }

  for (let i = 0; i < coletados.length; i++) {
    const it = coletados[i]
    const L = it.lote

    // 1) receita iFood do Mogo
    if (
      quer('mogo') &&
      L.indexOf('vendas-granular-') === 0 &&
      cidReceita &&
      it.conta === cidReceita
    ) {
      marcar(it, 'receita_mogo')
      continue
    }
    // 2) dedução 2101104 do motor
    if (
      quer('deducao2101104') &&
      L.indexOf('dre-vendas-') === 0 &&
      cid2101104 &&
      it.conta === cid2101104
    ) {
      marcar(it, 'deducao_2101104')
      continue
    }
    // 3) par legado 2101116
    if (
      quer('legado2116') &&
      L.indexOf('dre-vendas-') === 0 &&
      cid2101116 &&
      it.conta === cid2101116
    ) {
      marcar(it, 'legado_2101116')
      continue
    }
    // 4) lotes Sob Demanda antigos
    if (quer('sob_demanda') && L.indexOf('sob-demanda-') === 0) {
      marcar(it, 'sob_demanda')
      continue
    }
    // 5) lotes MENSAIS antigos (ifood-<filial>-<AAAA-MM>)
    if (quer('mensais') && L.indexOf('ifood-') === 0 && L.indexOf('ifood-regua') !== 0) {
      // TRAVA (d): o lote mensal pode carregar conta fora do iFood (ex.: 4900024
      // de anúncios). Só aceita se TODAS as contas do lote forem do mapa iFood.
      marcar(it, 'mensal_antigo')
      continue
    }
  }

  // TRAVA (d) aplicada por lote: agrupa os 'mensal_antigo' e valida o conjunto
  const mapaIfood = {
    1000012: 1,
    2101110: 1,
    2101113: 1,
    2101114: 1,
    2101115: 1,
    2101116: 1,
    2101117: 1,
    2101118: 1,
    4900024: 1, // Marketing / Anúncios iFood — legítimo do canal
    2101104: 1,
  }
  const lotesMensais = {}
  for (let i = 0; i < alvos.length; i++) {
    if (alvos[i].grupo !== 'mensal_antigo') continue
    if (!lotesMensais[alvos[i].lote]) lotesMensais[alvos[i].lote] = []
    lotesMensais[alvos[i].lote].push(alvos[i])
  }
  const alvosFiltrados = []
  for (let i = 0; i < alvos.length; i++) {
    const a = alvos[i]
    if (a.grupo !== 'mensal_antigo') {
      alvosFiltrados.push(a)
      continue
    }
    // todas as contas do lote estão no mapa? (busca as do conjunto coletado)
    let okLote = true
    for (let j = 0; j < coletados.length; j++) {
      if (coletados[j].lote !== a.lote) continue
      const cod = Object.keys(contaPorCodigo).find((k) => contaPorCodigo[k] === coletados[j].conta)
      if (!cod || !mapaIfood[cod]) {
        okLote = false
        break
      }
    }
    if (okLote) alvosFiltrados.push(a)
    else if (res.recusas.length < 20) {
      res.recusas.push({ lote: a.lote, motivo: 'lote mensal tem conta fora do canal iFood' })
    }
  }

  res.alvos = alvosFiltrados.length
  for (let i = 0; i < alvosFiltrados.length; i++) {
    const a = alvosFiltrados[i]
    grupo(a.grupo).n++
    grupo(a.grupo).valor = Math.round((grupo(a.grupo).valor + a.valor) * 100) / 100
    res.valor_inativado = Math.round((res.valor_inativado + a.valor) * 100) / 100
  }

  // ---- execução ----
  if (!dryRun) {
    const col = $app.findCollectionByNameOrId('lancamentos')
    for (let i = 0; i < alvosFiltrados.length; i++) {
      const a = alvosFiltrados[i]
      try {
        const rec = $app.findRecordById(col, a.id)
        // relê a trava no momento da escrita — o estado pode ter mudado
        if (
          rec.get('conciliado') === true ||
          rec.get('liquidado') === true ||
          rec.get('editado') === true
        ) {
          res.preservados++
          continue
        }
        rec.set('ativo', false)
        rec.set(
          'observacao',
          (
            String(rec.get('observacao') || '') +
            ' | inativado: perna antiga do canal iFood substituida pela regua por pedido'
          ).trim(),
        )
        $app.save(rec)
        res.inativados++
      } catch (errS) {
        if (res.erros.length < 30) res.erros.push('falha ' + a.id + ': ' + String(errS))
      }
    }
  }

  console.log(
    '[ifood_inativar_legado] ' +
      res.periodo +
      ' modo=' +
      (dryRun ? 'dry-run' : 'EXECUCAO') +
      ' alvos=' +
      res.alvos +
      ' inativados=' +
      res.inativados +
      ' valor=' +
      res.valor_inativado,
  )
  return e.json(200, res)
})
