// Migracao 0446: corrige `reajuste_pct` da PRIMEIRA linha de cada serie historica.
//
// CONTEXTO — por que existem 0443, 0444, 0445 e agora esta:
//   Nenhuma das anteriores funcionou e cada uma falhou por um motivo DIFERENTE:
//   0443 e 0444: findRecordsByFilter com limit/max=0 devolve ZERO registros no
//      PocketBase (nao significa "sem limite"). O loop nunca rodou.
//   0445: diagnostico que nunca chegou ao log — o worker persiste os logs de
//      migration em outro canal.
//   Esta roda o loop com limite explicito e sem depender de log para se provar.
//
// DEFEITO REAL (medido, 06/12): 49 linhas com reajuste_pct = 0, sendo
//   45 delas a PRIMEIRA linha de cada serie -> ali zero e MENTIRA (nao existe
//   preco anterior: o reajuste e DESCONHECIDO) e vira null.
//   4 delas sao LEGITIMAS: em 4 produtos o preco repetiu em 2023-10-03
//     (95->95, 76->76, 72->72, 92->92). Ali zero e VERDADE (nao subiu) e
//     NAO pode ser tocado.
//
// COMO DISTINGUE: so corrige a linha que e, ao mesmo tempo, a de menor
// vigencia_inicio E tem reajuste_pct = 0. Se a primeira linha de um produto tem
// reajuste diferente de zero, nada acontece com aquele produto.
//
// IDEMPOTENTE: rodar de novo nao encontra mais nada.
migrate((app) => {
  var todas = []
  try {
    // LIMITE EXPLICITO (nao 0): 0 devolve vazio no PocketBase.
    todas = app.findRecordsByFilter(
      'produto_precos',
      "motivo = 'SERIE_HISTORICA_IMPORTADA'",
      'vigencia_inicio',
      100000,
      0,
    )
  } catch (err) {
    return
  }

  if (!todas || todas.length === 0) return

  // primeira linha de cada produto (menor vigencia_inicio)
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
  var corrigidos = 0
  var jaNulo = 0
  var naoZero = 0

  for (var k = 0; k < chaves.length; k++) {
    var alvoId = primeira[chaves[k]].id
    try {
      var rec = app.findRecordById('produto_precos', alvoId)
      var v = rec.get('reajuste_pct')

      if (v === null || v === undefined || v === '') {
        jaNulo++
        continue
      }
      if (Math.abs(Number(v)) > 0.0000001) {
        naoZero++
        continue
      }

      rec.set('reajuste_pct', null)
      app.save(rec)
      corrigidos++
    } catch (err) {
      // segue: um registro ruim nao pode abortar a serie inteira
    }
  }
})
