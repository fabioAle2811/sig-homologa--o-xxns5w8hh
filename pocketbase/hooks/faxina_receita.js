// FAXINA RECEITA — inativa duplicados de receita (out/26 + nov/01–07)
// REGRA: por (documento=np, conta, data_competencia): preservar o mais antigo
// CONCILIADO/LIQUIDADO/EDITADO se existir; senão o mais RECENTE.
// Inativar o resto (ativo=false + observacao trilha). NUNCA apagar.
// Auth: ?token= (segredo FAXINA_RECEITA_TOKEN). Body: {dry_run: bool}
// Criado 08/11/2026 — incidente DRE Receita Bruta inflada (4 camadas).
// v2: agrupamento GLOBAL (coleta tudo numa passada, aplica depois) — o agrupamento
// por página da v1 só via duplicatas dentro da mesma página (694 vs 7.176 esperados).
routerAdd('POST', '/backend/v1/faxina/receita', (e) => {
  const token = e.request.url.query().get('token')
  if (token !== $secrets.get('FAXINA_RECEITA_TOKEN')) {
    return e.json(401, { error: 'Token invalido' })
  }
  let body = {}
  try {
    body = e.requestInfo().body
  } catch (errB) {
    body = {}
  }
  const dryRun = !!(body && body.dry_run)
  const contasRec = ['1000012', '1000005', '1000004', '1000007', '1000002', '1000003', '1000010']
  const contasByCodigo = {}
  try {
    const recs = $app.findRecordsByFilter('plano_contas_itens', 'codigo != ""', '', 2000, 0)
    for (const r of recs) contasByCodigo[String(r.get('codigo'))] = r.id
  } catch (errC) {
    return e.json(500, { error: 'falha ao ler plano_contas_itens — ' + String(errC) })
  }
  const idsRec = contasRec.map((c) => contasByCodigo[c]).filter(Boolean)
  if (idsRec.length !== contasRec.length) {
    return e.json(500, { error: 'contas de receita faltando: ' + JSON.stringify(contasRec) })
  }

  const res = {
    dry_run: dryRun,
    grupos: 0,
    preservados: 0,
    inativados: 0,
    valor_inativado: 0,
    preservados_conciliados: 0,
    erros: [],
  }
  // FASE 1: coletar todos os lancs de receita no período (chaves leves)
  const filt =
    "ativo = true && (lote_id ~ 'vendas-granular-' || lote_id ~ 'assinada-vendas-' || lote_id ~ 'banco-vendas-')"
  const coletados = [] // {id, doc, conta, dc, valor, created, conc, liq, edit}
  let page = 1
  while (true) {
    let rows = []
    try {
      rows = $app.findRecordsByFilter('lancamentos', filt, 'created', 500, (page - 1) * 500)
    } catch (errF) {
      res.erros.push('falha na busca: ' + String(errF))
      break
    }
    if (!rows.length) break
    for (const r of rows) {
      const conta = String(r.get('conta') || '')
      if (!idsRec.includes(conta)) continue
      const dc = String(r.get('data_competencia') || '').slice(0, 10)
      if (dc < '2026-10-01' || dc >= '2026-11-08') continue
      const doc = String(r.get('documento') || '')
      if (!doc) continue
      coletados.push({
        id: r.id,
        doc: doc,
        conta: conta,
        dc: dc,
        filial: String(r.get('filial') || ''),
        valor: Math.round(Number(r.get('valor') || 0) * 100) / 100,
        created: String(r.get('created') || ''),
        conc: r.get('conciliado') === true,
        liq: r.get('liquidado') === true,
        edit: r.get('editado') === true,
      })
    }
    page++
    if (page > 200) break // guard
  }
  // FASE 2: agrupar GLOBAL por (doc, conta, dc) e decidir
  const grupos = {}
  for (const it of coletados) {
    // FIX 08/11: a chave SEM filial colapsou grupos de filiais diferentes (caso
    // R58-003 03/10: SD R$ 381,70 inativado, Spazio R$ 138,05 ficou) — 8 vítimas
    // R$ 1.238,32 restauradas manualmente. A chave agora inclui a filial.
    const key = it.doc + '|' + it.conta + '|' + it.dc + '|' + (it.filial || '')
    if (!grupos[key]) grupos[key] = []
    grupos[key].push(it)
  }
  const inativarIds = []
  for (const key in grupos) {
    const ls = grupos[key]
    if (ls.length < 2) continue
    res.grupos++
    const conc = ls.filter((l) => l.conc || l.liq || l.edit)
    let keep
    if (conc.length > 0) {
      keep = conc.slice().sort((a, b) => (a.created < b.created ? -1 : 1))[0]
      res.preservados_conciliados++
    } else {
      keep = ls.slice().sort((a, b) => (a.created > b.created ? -1 : 1))[0]
    }
    res.preservados++
    for (const l of ls) {
      if (l.id === keep.id) continue
      inativarIds.push(l.id)
      res.inativados++
      res.valor_inativado += l.valor
    }
  }
  // FASE 3: aplicar (inativar)
  if (!dryRun) {
    const col = $app.findCollectionByNameOrId('lancamentos')
    for (const id of inativarIds) {
      try {
        const rec = $app.findRecordById(col, id)
        rec.set('ativo', false)
        rec.set(
          'observacao',
          (
            String(rec.get('observacao') || '') + ' | faxina 08/11: duplicado (np+conta+dia)'
          ).trim(),
        )
        $app.save(rec)
      } catch (errS) {
        res.erros.push('falha ao inativar ' + id + ': ' + String(errS))
      }
    }
  }
  return e.json(200, res)
})
