// Migracao 0447: TESTE de hipotese — o campo number converte null em 0?
// Escreve -1 (sentinela impossivel) na primeira linha de UM produto. Se -1
// aparecer, a escrita funciona e o problema era o null. Se continuar 0, a
// escrita nesse campo esta bloqueada e a estrategia muda.
migrate((app) => {
  var alvo = null
  try {
    var lista = app.findRecordsByFilter(
      'produto_precos',
      "motivo = 'SERIE_HISTORICA_IMPORTADA'",
      'vigencia_inicio',
      2000,
      0,
    )
    if (lista && lista.length > 0) alvo = lista[0]
  } catch (err) {
    return
  }
  if (!alvo) return

  try {
    alvo.set('reajuste_pct', -1)
    app.save(alvo)
  } catch (err) {
    return
  }
})
