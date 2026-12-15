// 1733000017_normaliza_impacto_repasse
//
// DEFEITO MEDIDO (11/12/2026) em `ifood_fin_events`:
//   o hook gravou `impacto_repasse` como TEXTO BOOLEANO — 'true' / 'false' —
//   mas o resto do sistema (tela, service, questionário de homologação)
//   fala SIM / NAO, que é o vocabulário do arquivo oficial do iFood
//   (coluna `impacto_no_repasse` do CSV de conciliação).
//
// Consequência real: com 28 eventos ativos, 26 com impacto e 2 sem,
// a tela mostrava "todos indeterminados" e o filtro por impacto não
// devolvia nada. O número existia e estava certo; o vocabulário era outro.
//
// CORREÇÃO EM DUAS CAMADAS (a lição do "não aparece na tela"):
//   1) normaliza o DADO aqui (migração) — o que já está gravado;
//   2) o HOOK passa a gravar SIM/NAO — o que vier depois.
// Corrigir só um dos dois dá falso positivo de resolvido.
//
// REGRA DA CASA: não deletar. Só converte o valor do campo.
// Δ0 provado: contagem e soma antes × depois.

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('ifood_fin_events')
    if (!col) throw new Error('Coleção ifood_fin_events não existe.')

    // pré-requisito: só corre campos que aceitem os dois vocabulários
    const todos = app.findRecordsByFilter('ifood_fin_events', '', '', 0, 0)
    let antesSim = 0
    let antesNao = 0
    let antesOutro = 0
    let somaAntes = 0
    for (let i = 0; i < todos.length; i++) {
      const v = String(todos[i].getString('impacto_repasse') || '')
        .trim()
        .toLowerCase()
      somaAntes += Number(todos[i].get('amount') || 0)
      if (v === 'true' || v === 'sim') antesSim++
      else if (v === 'false' || v === 'nao' || v === 'não') antesNao++
      else antesOutro++
    }

    let mudados = 0
    for (let i = 0; i < todos.length; i++) {
      const rec = todos[i]
      const bruto = String(rec.getString('impacto_repasse') || '').trim()
      const low = bruto.toLowerCase()
      let novo = ''
      if (low === 'true') novo = 'SIM'
      else if (low === 'false') novo = 'NAO'
      else if (low === 'sim') novo = 'SIM'
      else if (low === 'nao' || low === 'não') novo = 'NAO'
      else novo = '' // vazio/desconhecido permanece indeterminado

      if (novo !== bruto) {
        rec.set('impacto_repasse', novo)
        app.save(rec)
        mudados++
      }
    }

    // Δ0: contagem e soma do recorte inteiro têm de ser as mesmas
    const depois = app.findRecordsByFilter('ifood_fin_events', '', '', 0, 0)
    let somaDepois = 0
    for (let j = 0; j < depois.length; j++) {
      somaDepois += Number(depois[j].get('amount') || 0)
    }
    const contOk = depois.length === todos.length
    const somaOk = Math.abs(somaDepois - somaAntes) < 0.005

    console.log(
      '[1733000017] registros=' +
        todos.length +
        ' -> ' +
        depois.length +
        ' | mudados=' +
        mudados +
        ' | soma ' +
        somaAntes.toFixed(2) +
        ' -> ' +
        somaDepois.toFixed(2) +
        ' | antes sim/nao/outro=' +
        antesSim +
        '/' +
        antesNao +
        '/' +
        antesOutro,
    )

    if (!contOk || !somaOk) {
      throw new Error(
        'Δ0 FALHOU: contagem ' +
          todos.length +
          '->' +
          depois.length +
          ' soma ' +
          somaAntes.toFixed(2) +
          '->' +
          somaDepois.toFixed(2),
      )
    }
  },
  (app) => {
    // rollback: volta ao vocabulário booleano em texto
    const todos = app.findRecordsByFilter('ifood_fin_events', '', '', 0, 0)
    for (let i = 0; i < todos.length; i++) {
      const v = String(todos[i].getString('impacto_repasse') || '').trim()
      if (v === 'SIM') {
        todos[i].set('impacto_repasse', 'true')
        app.save(todos[i])
      } else if (v === 'NAO') {
        todos[i].set('impacto_repasse', 'false')
        app.save(todos[i])
      }
    }
  },
)
