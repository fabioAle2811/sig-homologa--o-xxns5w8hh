/// <reference path="../pb_data/types.d.ts" />

// Rota de backfill one-shot: POST /backend/v1/vendas-itens/backfill-filial
// Corrige vendas_itens gravados com filial TEXTO (23-25/10, pós-mig 0312, hook
// vendas_itens_ingest gravava texto) → filial = ID da coleção filiais.
// Auth: ?token= com segredo VENDAS_ITENS_INGEST_TOKEN.
// Idempotente: só toca em registros cujo filial NÃO é um ID válido de filiais.
// Body: { dry_run?: true } → só conta. Resposta: { total_texto, convertidos, falhas, por_lote }

routerAdd('POST', '/backend/v1/vendas-itens/backfill-filial', (e) => {
  const token =
    String(e.requestInfo().headers['x-iftoken'] || '') ||
    String(e.requestInfo().query['token'] || '')
  let expected = ''
  try {
    expected = $secrets.get('VENDAS_ITENS_INGEST_TOKEN') || ''
  } catch (err) {
    expected = ''
  }
  if (!expected || token !== expected) {
    return e.json(401, { error: 'Token inválido' })
  }

  const dryRun = e.requestInfo().body && e.requestInfo().body.dry_run === true

  // mapa texto→ID (nome e nome_fantasia, normalizados)
  const mapa = {}
  let filiais = []
  try {
    filiais = $app.findRecordsByFilter('filiais', '', '', 100, 0)
  } catch (errF) {
    return e.json(500, { error: 'falha ao carregar filiais', detalhe: String(errF) })
  }
  for (const f of filiais) {
    const fid = f.id
    for (const campo of ['nome', 'nome_fantasia']) {
      const n = String(f.get(campo) || '')
        .trim()
        .toLowerCase()
      if (n) mapa[n] = fid
    }
  }
  // Apelido do grupo (Fábio): 'Spazio' → cadastro 'Spazio Santo Disco'
  if (mapa['spazio santo disco'] && !mapa['spazio']) {
    mapa['spazio'] = mapa['spazio santo disco']
  }

  // registros com filial que NÃO é ID válido de filiais
  const idsValidos = {}
  for (const f of filiais) idsValidos[f.id] = true

  let regs = []
  try {
    regs = $app.findRecordsByFilter('vendas_itens', '', '', 0, 0)
  } catch (errR) {
    return e.json(500, { error: 'falha ao ler vendas_itens', detalhe: String(errR) })
  }

  const porLote = {}
  let convertidos = 0
  let falhas = 0
  const erros = []
  for (const r of regs) {
    const atual = String(r.get('filial') || '').trim()
    if (!atual || idsValidos[atual]) continue // já é ID (ou vazio — não toca)
    const fid = mapa[atual.toLowerCase()]
    if (!fid) {
      falhas++
      if (erros.length < 10) erros.push('sem mapa: ' + atual)
      continue
    }
    porLote[String(r.get('lote_id') || '?')] = (porLote[String(r.get('lote_id') || '?')] || 0) + 1
    if (dryRun) {
      convertidos++
      continue
    }
    try {
      r.set('filial', fid)
      $app.save(r)
      convertidos++
    } catch (errS) {
      falhas++
      if (erros.length < 10) erros.push('save falhou ' + r.id + ': ' + String(errS))
    }
  }

  return e.json(200, {
    success: true,
    dry_run: dryRun,
    total_texto: convertidos + falhas,
    convertidos: convertidos,
    falhas: falhas,
    por_lote: porLote,
    erros: erros,
  })
})
