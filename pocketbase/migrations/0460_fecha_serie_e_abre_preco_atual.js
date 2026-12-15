// Migracao 0460: FECHA a serie historica em 02/05/2026 e abre a vigencia do
// preco ATUAL. Corrige a invencao que eu mesmo fiz em 06/12.
//
// O DEFEITO (achado pelo Fabio):
//   a serie importada da planilha termina em 27/12/2024, com o preco da epoca.
//   Eu FECHEI aquela vigencia em 28/12/2024 ("a lacuna e declarada") — e a tela
//   desenhava um "vao sombreado" entre o fim da serie e o preco atual, como se
//   ali tivesse acontecido alguma alteracao. Nao aconteceu: os dados so param.
//
// O QUE E VERDADE, E ESTA E A CORRECAO:
//   o preco de 27/12/2024 CONTINUOU VALENDO ate 02/05/2026, quando passou a
//   valer o preco atual. Nao e inferencia: o produto tem um preco hoje e a
//   ultima mudanca registrada foi aquele valor.
//
//   ANTES:  vigencia 27/12/2024 -> 28/12/2024  (1 dia, e depois "nada")
//   DEPOIS: vigencia 27/12/2024 -> 02/05/2026  (valia ate o preco mudar)
//         + vigencia 02/05/2026 -> ABERTA      (o preco de hoje, registrado)
//
// A partir daqui a serie CONTEM o preco atual como vigencia de verdade, e a
// tela (opcao A) le o preco atual DA VIGENCIA MAIS RECENTE — uma fonte so.
//
// DADOS: 37 produtos, o preco do canal iFood e o reajuste calculado sobre o
// ultimo preco da serie. Um caso fica de fora e e tratado na 0461 (Vitta, cuja
// vigencia tem data INVERTIDA e precisa de decisao).
//
// IDEMPOTENTE: so age na vigencia fechada artificialmente em 2024-12-28.
migrate((app) => {
  var DADOS =
    'sz3c041wz54i78r,123.00,6.96;yxicn9ek271ieb9,112.00,5.66;zw3ms38lftd57m2,122.00,6.09;gd9o9kl6tek0ks8,134.00,5.51;mpmqvki3wpsrrkx,116.00,6.42;4purs9kxhzowfdq,125.00,5.93;jha1zfp80dpw6wl,126.00,5.88;8adc7tkwz4izivr,132.00,6.45;ews2e69qf51a7m4,126.00,5.88;uconojxtngh9bo3,123.00,6.03;fal8mq1gbew31ge,128.00,5.79;tfq0h33mgw5ni40,135.00,6.3;2niff57o8vrd3fx,109.00,5.83;7nqva5el29fk06r,112.00,5.66;ovns8diijmpios4,118.00,7.27;vxxclamktkha0bs,123.00,6.03;7k09ow5fb85j0o9,124.00,6.9;ka8gyi7ovkx4mel,92.00,8.24;tv6ss1a0gn1vsd2,112.00,7.69;hbddwfp9h400mlk,128.00,5.79;4id6j7ix3c7j24u,113.00,6.6;b17g85nfqjiovje,94.00,8.05;lciu5gyqfr63ybx,126.00,5.88;uynbhxwcipzmdsu,112.00,6.67;y894ubb2owxl8l1,127.00,4.1;cqrotlqekcqll2b,109.00,5.83;ou44wb0x35mhz4v,108.00,6.93;xhnff35928ur5fz,116.00,6.42;5qazja99ll6qdob,112.00,6.67;eeqmanj7onp2270,148.00,6.47;titzqf6ulq9a9s4,111.00,7.77;w3ymdc8hrsoazz2,111.00,7.77;10gikv2y7a2qqtv,112.00,5.66;3ebm2idrkv2nej7,124.00,6.9;9ksfol4nvpegw6y,116.00,6.42;vi0cmhusj0y8l0f,135.00,3.85;omi42sf3yj8njuk,131.00,7.38'.split(
      ';',
    )

  var DATA_ATUAL = '2026-05-02 00:00:00.000Z'

  var colecao = app.findCollectionByNameOrId('produto_precos')

  var fechadas = 0
  var abertas = 0
  var puladas = 0

  for (var i = 0; i < DADOS.length; i++) {
    var p = DADOS[i].split(',')
    var vid = p[0]
    var precoAtual = parseFloat(p[1])
    var reajuste = parseFloat(p[2])

    var anterior = null
    try {
      anterior = app.findRecordById('produto_precos', vid)
    } catch (_) {
      anterior = null
    }
    if (!anterior) {
      puladas++
      continue
    }

    // guarda: so toca se realmente esta fechada no dia falso
    var fim = String(anterior.getString('vigencia_fim') || '')
    if (fim.slice(0, 10) !== '2024-12-28') {
      puladas++
      continue
    }

    var produtoId = anterior.getString('produto_id')
    var canalId = anterior.getString('canal_id')

    // 1) a vigencia antiga passou a valer ate 02/05/2026
    anterior.set('vigencia_fim', DATA_ATUAL)
    app.save(anterior)
    fechadas++

    // 2) abre a vigencia do preco atual (se ja existir uma aberta, nao duplica)
    var jaAberta = false
    try {
      var existentes = app.findRecordsByFilter(
        'produto_precos',
        "produto_id = '" + produtoId + "' && canal_id = '" + canalId + "' && vigencia_fim = ''",
        '',
        10,
        0,
      )
      jaAberta = existentes && existentes.length > 0
    } catch (_) {
      jaAberta = false
    }

    if (jaAberta) continue

    try {
      var nova = new Record(colecao)
      nova.set('produto_id', produtoId)
      nova.set('canal_id', canalId)
      nova.set('preco', precoAtual)
      nova.set('vigencia_inicio', DATA_ATUAL)
      nova.set('reajuste_pct', reajuste)
      nova.set('motivo', 'Preco praticado em 02/05/2026')
      nova.set('origem', 'CORRECAO')
      nova.set('registrado_por', 'migracao-0460')
      app.save(nova)
      abertas++
    } catch (err) {
      console.error('[0460] falhou abrir vigencia de ' + produtoId + ': ' + String(err))
    }
  }

  console.log('[0460] fechadas=' + fechadas + ' abertas=' + abertas + ' puladas=' + puladas)
})
