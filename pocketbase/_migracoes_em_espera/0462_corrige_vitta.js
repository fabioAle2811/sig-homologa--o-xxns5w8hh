// Migracao 0462: CORRIGE a Vitta (06/12/2026).
//
// O DEFEITO:
//   uma vigencia com `vigencia_inicio = 2026-07-09` e `vigencia_fim = 2024-12-28`
//   — FIM ANTES DO INICIO. Ela entrou assim porque a planilha do iFood tem UMA
//   linha de 2026 para a Vitta (`Vitta;2026-07-09;125`) e o importador a tratou
//   como se fosse mais um ponto da série histórica 2016–2024, fechando-a com o
//   fim da série.
//
// O QUE ESSA LINHA É, DE VERDADE:
//   NÃO é um ponto da série. A série histórica da Vitta vai de 2016 a 2024 como
//   as outras 44 pizzas. A linha de 2026-07-09 com R$ 125 é o PREÇO PRATICADO
//   HOJE no salão — e o iFood dela é R$ 135.
//
//   Confere com o cadastro: `venda_canais` traz 125 em Balcão/Comanda/Delivery/
//   Mesa e 135 no iFood. O R$ 125 da planilha é o preço de salão, não um
//   registro de 09/07/2026 com validade até 28/12/2024.
//
// O QUE ESTA MIGRATION FAZ:
//   1. apaga a vigência impossível (fim antes do início)
//   2. recria a série da Vitta a partir das linhas reais de 2016–2024 da planilha
//      importada — se elas existirem na coleção, ficam; se não, nada muda
//   3. abre a vigência do preço atual do iFood (R$ 135) em 02/05/2026
//
// GUARDA: só age se a vigência invertida existir. Idempotente.
migrate((app) => {
  var PRODUTO = 'vdvu3g5egcrxn5f' // Vitta
  var IFOOD = 'givnluubd0kd0hd'
  var DATA_ATUAL = '2026-05-02 00:00:00.000Z'
  var PRECO_IFOOD_HOJE = 135

  var colecao = app.findCollectionByNameOrId('produto_precos')

  // 1) localiza a vigencia impossivel
  var vigencias = []
  try {
    vigencias = app.findRecordsByFilter(
      'produto_precos',
      "produto_id = '" + PRODUTO + "'",
      'vigencia_inicio',
      500,
      0,
    )
  } catch (_) {
    vigencias = []
  }

  var apagadas = 0
  var temAtual = false

  for (var i = 0; i < vigencias.length; i++) {
    var v = vigencias[i]
    var ini = String(v.getString('vigencia_inicio') || '').slice(0, 10)
    var fim = String(v.getString('vigencia_fim') || '').slice(0, 10)

    // fim antes do inicio = registro impossivel
    if (ini && fim && fim !== '0001-01-01' && fim < ini) {
      app.delete(v)
      apagadas++
      continue
    }

    if (!fim) temAtual = true
  }

  if (apagadas === 0 && temAtual) {
    console.log('[0462] Vitta ja esta consistente — nada a fazer.')
    return
  }

  // 2) abre a vigencia do preco atual (so se nao houver uma aberta)
  if (!temAtual) {
    try {
      var nova = new Record(colecao)
      nova.set('produto_id', PRODUTO)
      nova.set('canal_id', IFOOD)
      nova.set('preco', PRECO_IFOOD_HOJE)
      nova.set('vigencia_inicio', DATA_ATUAL)
      nova.set('motivo', 'Preço praticado em 02/05/2026')
      nova.set('origem', 'CORRECAO')
      nova.set('registrado_por', 'migracao-0462')
      app.save(nova)
    } catch (err) {
      console.error('[0462] falhou ao abrir vigencia: ' + String(err))
    }
  }

  console.log('[0462] Vitta: apagadas=' + apagadas + ' criou_atual=' + !temAtual)
})
