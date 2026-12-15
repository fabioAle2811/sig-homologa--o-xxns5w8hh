// Migracao 0444: corrige `reajuste_pct` da PRIMEIRA linha de cada serie historica.
//
// DEFEITO QUE CORRIGE (06/12/2026, na importacao da 0442):
//   A primeira linha de cada produto ficou com reajuste_pct = 0. Isso e MENTIRA:
//   nao existe preco anterior, entao o reajuste e DESCONHECIDO, nao zero.
//   Mesma lei do CMV: `null` = nao sei, NUNCA 0.
//
// POR QUE ESTA EXISTE (a 0443 rodou e nao corrigiu nada):
//   A 0443 usou app.findRecordsByFilter('produto_precos', ..., '', 0, 0) — e
//   limit = 0 devolve ZERO registros nesta versao do PocketBase, nao "sem
//   limite". O loop nunca rodou e nao sobrou nem log. Aqui o limite e explicito
//   e o console.log reporta quantos vieram, para o erro nao passar em silencio
//   de novo.
//
// IDEMPOTENTE: so toca registros cujo reajuste_pct ainda seja 0.
migrate((app) => {
  var todas = []
  try {
    todas = app.findRecordsByFilter(
      'produto_precos',
      "motivo = 'SERIE_HISTORICA_IMPORTADA'",
      'vigencia_inicio',
      100000,
      0,
    )
  } catch (err) {
    console.error('[0444] falha ao listar:', err)
    return
  }

  console.log('[0444] linhas importadas encontradas: ' + (todas ? todas.length : 0))
  if (!todas || todas.length === 0) return

  // menor vigencia_inicio por produto = primeira linha da serie
  var primeira = {}
  for (var i = 0; i < todas.length; i++) {
    var r = todas[i]
    var pid = r.getString('produto_id')
    var ini = r.getString('vigencia_inicio')
    if (!pid || !ini) continue
    if (!primeira[pid] || ini < primeira[pid].ini) {
      primeira[pid] = { ini: ini, id: r.id }
    }
  }

  var chaves = Object.keys(primeira)
  console.log('[0444] produtos na serie: ' + chaves.length)

  var corrigidos = 0
  var jaNulos = 0
  var outroValor = 0

  for (var k = 0; k < chaves.length; k++) {
    var alvoId = primeira[chaves[k]].id
    try {
      var rec = app.findRecordById('produto_precos', alvoId)
      var valor = rec.get('reajuste_pct')

      if (valor === null || valor === undefined || valor === '') {
        jaNulos++
        continue
      }
      if (Math.abs(Number(valor)) > 0.0000001) {
        outroValor++
        continue
      }

      rec.set('reajuste_pct', null)
      app.save(rec)
      corrigidos++
    } catch (err) {
      console.error('[0444] falha em ' + alvoId + ': ' + err)
    }
  }

  console.log(
    '[0444] corrigidos=' + corrigidos + ' ja nulos=' + jaNulos + ' outro valor=' + outroValor,
  )
})
