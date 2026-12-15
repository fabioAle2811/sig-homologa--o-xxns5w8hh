// 0435_backfill_peso_por_parcela_legado.js
//
// Fecha o estado `null` de `peso_por_parcela` e documenta a grandeza na coleção.
//
// POR QUE (Fábio, 05/12/2026)
//   A migração 0422 criou o campo e marcou o histórico como `false`, mas NADA
//   garantia isso daí em diante: todo lançamento criado por hook — NF-e
//   automática, rateio, liquidação, conciliação, recorrência — nascia com o
//   campo VAZIO. O hook de estoque trata vazio como `false` (não divide), o que
//   é o certo para eles, mas o estado ambíguo é o que permitiu o defeito de
//   04/12: o service descartava a flag da grade, a grade gravava a PARTE e o
//   banco dizia "sou legado" — cada reabertura dividia de novo.
//
// O QUE ESTA MIGRAÇÃO FAZ
//   1. Marca `false` todo lançamento parcelado que ainda está com o campo vazio,
//      que é a semântica real dos criadores por hook hoje:
//        · nfe_auto_receive.js   -> grava a GRANDEZA TOTAL em cada parcela
//        · grade (LancamentoLote) -> grava `true` explicitamente desde 0.0.2211
//      Medido no dia: 806 registros com `num_parcelas > 1` e campo vazio.
//      Os 20 que a régua do `valor_peso_kg` provou estarem com a PARTE já foram
//      marcados `true` no backfill de 04/12 e NÃO são tocados aqui.
//   2. Dá `defaultValue = false` ao campo, para que registro novo criado sem
//      passar pela grade já nasça com semântica declarada em vez de vazio.
//
// POR QUE `false` E NÃO `true`
//   `false` = "peso_total é o TOTAL da linha, o estoque divide por parcelas".
//   É exatamente o que os hooks de criação gravam — o XML traz a quantidade da
//   nota e cada parcela repete o total. Marcar `true` faria o estoque somar N
//   vezes o total.
//
// NÃO TORNA O CAMPO OBRIGATÓRIO
//   `required: true` recusaria todo create de hook que não envie o campo (são
//   ~150 lançamentos por semana vindos de NF-e, rateio e liquidação). O
//   `defaultValue` resolve o mesmo problema sem transformar um campo derivado em
//   pré-requisito de gravação.
//
// IDEMPOTENTE: rodar de novo não encontra nada para marcar.
migrate((app) => {
  const col = app.findCollectionByNameOrId('lancamentos')

  const campo = col.fields.getByName('peso_por_parcela')
  if (!campo) {
    console.log('[0435] campo peso_por_parcela ausente — criando')
    col.fields.add(
      new BoolField({
        name: 'peso_por_parcela',
        presentable: false,
        required: false,
      }),
    )
    app.save(col)
  } else {
    // default declarado: quem cria sem informar já nasce com a semântica antiga
    campo.defaultValue = false
    app.save(col)
    console.log('[0435] defaultValue=false aplicado ao campo')
  }

  // 1) mede antes
  let pendentes = []
  try {
    pendentes = app.findRecordsByFilter(
      'lancamentos',
      'num_parcelas > 1 && peso_por_parcela = null',
      'id',
      20000,
      0,
    )
  } catch (err) {
    console.log('[0435] aviso ao medir pendentes: ' + String(err))
  }
  console.log('[0435] pendentes com campo vazio: ' + pendentes.length)

  // 2) marca false (a semântica dos criadores por hook)
  let marcados = 0
  let falhas = 0
  for (const rec of pendentes) {
    try {
      rec.set('peso_por_parcela', false)
      app.save(rec)
      marcados++
    } catch (err) {
      falhas++
      if (falhas <= 5) {
        console.log('[0435] falha ao marcar ' + rec.id + ': ' + String(err))
      }
    }
  }

  // 3) prova Δ0 no recorte
  let depoisVazios = 0
  let comFlag = 0
  try {
    depoisVazios = app.findRecordsByFilter(
      'lancamentos',
      'num_parcelas > 1 && peso_por_parcela = null',
      'id',
      1,
      0,
    ).length
  } catch (err) {
    console.log('[0435] aviso ao reconferir vazios: ' + String(err))
  }
  try {
    const t = app.findRecordsByFilter(
      'lancamentos',
      'num_parcelas > 1 && peso_por_parcela != null',
      'id',
      20000,
      0,
    )
    comFlag = t.length
  } catch (err) {
    console.log('[0435] aviso ao contar com flag: ' + String(err))
  }

  console.log(
    '[0435] marcados=false: ' +
      marcados +
      ' · falhas: ' +
      falhas +
      ' · ainda vazios: ' +
      depoisVazios +
      ' · com flag declarada: ' +
      comFlag,
  )
})
