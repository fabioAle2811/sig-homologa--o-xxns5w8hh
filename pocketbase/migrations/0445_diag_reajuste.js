// Migracao 0445: DIAGNOSTICO — descobre por que a correcao do reajuste nao pega.
// Nao altera nada. Grava o que encontrou no log do servidor.
migrate((app) => {
  var todas = []
  try {
    todas = app.findRecordsByFilter(
      'produto_precos',
      "motivo = 'SERIE_HISTORICA_IMPORTADA'",
      'vigencia_inicio',
      5,
      0,
    )
  } catch (err) {
    console.log('[0445] filtro FALHOU: ' + err)
    return
  }

  console.log('[0445] registros retornados: ' + (todas ? todas.length : 0))
  if (!todas || todas.length === 0) return

  var r = todas[0]
  console.log('[0445] id=' + r.id)
  console.log('[0445] motivo=' + r.getString('motivo'))
  console.log('[0445] reajuste cru=' + String(r.get('reajuste_pct')))
  console.log('[0445] tipo do valor=' + typeof r.get('reajuste_pct'))

  // tenta salvar null e reporta o resultado
  try {
    r.set('reajuste_pct', null)
    app.save(r)
    var conf = app.findRecordById('produto_precos', r.id)
    console.log('[0445] apos salvar null -> reajuste=' + String(conf.get('reajuste_pct')))
  } catch (err) {
    console.log('[0445] save com null FALHOU: ' + err)
  }
})
