/// <reference path="../pb_data/types.d.ts" />

// Rota one-shot: POST /backend/v1/vendas-itens/purge-gemeos
// Deleta TODOS os registros com lote_id ~ 'vitens-spazio-santo-disco-' (lotes gêmeos
// criados por engano em 28/10 — slug 'spazio-santo-disco' em vez do histórico 'spazio').
// Auth: ?token= com VENDAS_ITENS_INGEST_TOKEN. Idempotente.
routerAdd('POST', '/backend/v1/vendas-itens/purge-gemeos', (e) => {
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
  let deletados = 0
  let falhas = 0
  let total = 0
  for (let rodada = 0; rodada < 40; rodada++) {
    let recs = []
    try {
      recs = $app.findRecordsByFilter(
        'vendas_itens',
        "lote_id ~ 'vitens-spazio-santo-disco-'",
        '',
        1000,
        0,
      )
    } catch (errQ) {
      return e.json(500, { error: 'falha ao buscar gêmeos', detalhe: String(errQ) })
    }
    total = total + recs.length
    if (recs.length === 0) break
    if (dryRun) {
      deletados = deletados + recs.length
      break
    }
    for (let i = 0; i < recs.length; i++) {
      try {
        $app.delete(recs[i])
        deletados++
      } catch (errD) {
        falhas++
      }
    }
  }
  return e.json(200, {
    success: true,
    dry_run: dryRun,
    encontrados: total,
    deletados: deletados,
    falhas: falhas,
  })
})
