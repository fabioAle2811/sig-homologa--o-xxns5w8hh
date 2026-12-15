// Migracao 0443: corrige `reajuste_pct` da PRIMEIRA linha de cada serie historica.
//
// DEFEITO QUE CORRIGE (06/12/2026, na importacao da 0442):
//   A primeira linha de cada produto ficou com reajuste_pct = 0. Isso e MENTIRA:
//   nao existe preco anterior, entao o reajuste e DESCONHECIDO, nao zero.
//   Mesma lei do CMV: `null` = nao sei, NUNCA 0. Zero tem significado proprio
//   ("o preco nao mudou") e um consumidor que some os reajustes contaria a
//   primeira alta como se ela nao existisse.
//
// COMO IDENTIFICA: para cada produto importado, a linha com a MENOR
// vigencia_inicio e a primeira da serie.
//
// IDEMPOTENTE: so toca registros cujo reajuste_pct ainda seja 0 (nao mexe em
// linha que ja esteja nula nem em qualquer outra origem).
migrate((app) => {
  var colecao = null
  try {
    colecao = app.findCollectionByNameOrId('produto_precos')
  } catch (_) {
    return // colecao nao existe: nada a fazer
  }

  var todas = []
  try {
    todas = app.findRecordsByFilter(
      'produto_precos',
      "motivo = 'SERIE_HISTORICA_IMPORTADA'",
      '',
      0,
      0,
    )
  } catch (err) {
    console.error('[0443] falha ao listar:', err)
    return
  }

  // menor vigencia_inicio por produto
  var primeiraPorProduto = {}
  for (var i = 0; i < todas.length; i++) {
    var r = todas[i]
    var pid = r.getString('produto_id')
    var ini = r.getString('vigencia_inicio')
    if (!pid || !ini) continue
    var atual = primeiraPorProduto[pid]
    if (!atual || ini < atual.ini) {
      primeiraPorProduto[pid] = { ini: ini, id: r.id }
    }
  }

  var corrigidos = 0
  var jaNulos = 0
  var chaves = Object.keys(primeiraPorProduto)

  for (var k = 0; k < chaves.length; k++) {
    var alvoId = primeiraPorProduto[chaves[k]].id
    try {
      var rec = app.findRecordById('produto_precos', alvoId)
      var valor = rec.get('reajuste_pct')

      // Só age onde ainda está 0 (o erro). Null já está certo; outro valor não é meu.
      if (valor === null || valor === undefined || valor === '') {
        jaNulos++
        continue
      }
      if (Math.abs(Number(valor)) > 0.0000001) {
        continue // não é zero: não é o defeito da importação
      }

      rec.set('reajuste_pct', null)
      app.save(rec)
      corrigidos++
    } catch (err) {
      console.error('[0443] falha em ' + alvoId + ': ' + err)
    }
  }

  console.log('[0443] primeiras linhas: corrigidas=' + corrigidos + ' ja nulas=' + jaNulos)
})
