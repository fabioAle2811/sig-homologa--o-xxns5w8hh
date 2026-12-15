// 0422_add_peso_por_parcela.js
//
// Marca a SEMÂNTICA do `peso_total` em lançamentos parcelados (16/11/2026).
//
// POR QUE
//   Até hoje, quando um lançamento tinha N parcelas, o `peso_total` gravado em
//   CADA parcela era o TOTAL da linha, e o hook de estoque dividia por
//   `num_parcelas` ao criar a movimentação. Funcionava, mas a tela mostrava
//   "2 x 1000" onde deveria ver "2 x 500" — o Fábio abria e parecia errado.
//
//   A partir de agora cada parcela grava a SUA parte (`peso_total = total / N`)
//   e o hook não divide mais. É como se trabalha no Excel: a Qtd/Peso é
//   dividida pelas parcelas.
//
//   Como os dados ANTIGOS seguem a regra velha, o hook precisa saber qual
//   regra aplicar. Em vez de adivinhar (a soma das movimentações não serve de
//   árbitro em lote com vários itens — medido 16/11), o lançamento carrega a
//   resposta neste campo:
//
//     peso_por_parcela = true   -> `peso_total` é a parte daquela parcela
//     peso_por_parcela = false  -> `peso_total` é o total (regra antiga, divide)
//
//   Registros existentes ficam `false` (regra antiga). Os novos nascem `true`
//   quando `num_parcelas > 1`.
migrate((app) => {
  const col = app.findCollectionByNameOrId('lancamentos')

  if (!col.fields.getByName('peso_por_parcela')) {
    col.fields.add(
      new BoolField({
        name: 'peso_por_parcela',
        presentable: false,
        required: false,
      }),
    )
    app.save(col)
    console.log('[0422] campo peso_por_parcela criado')
  } else {
    console.log('[0422] campo peso_por_parcela ja existia')
  }

  // Marca explicitamente os existentes como regra antiga (false), para que o
  // hook nunca dependa de campo vazio.
  let marcados = 0
  try {
    const parcelados = app.findRecordsByFilter(
      'lancamentos',
      'num_parcelas >= 2 && peso_por_parcela != false',
      'id',
      10000,
      0,
    )
    for (const rec of parcelados) {
      rec.set('peso_por_parcela', false)
      app.save(rec)
      marcados++
    }
  } catch (err) {
    console.log('[0422] aviso ao marcar legado: ' + String(err))
  }

  console.log(
    '[0422] ' +
      marcados +
      ' lancamento(s) parcelado(s) marcados como regra ANTIGA (peso_total = total da linha)',
  )
})
