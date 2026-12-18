/// <reference types="pocketbase" />
// 1733000071_homologacao_limpar_residuo_teste.js — SOMENTE HOMOLOGACAO (17/12/2026)
//
// LIMPA O RESIDUO QUE OS TESTES DEIXARAM NO FILME DE ESTOQUE.
//
// O PROBLEMA: apagar um lancamento ESTORNA o movimento de estoque (nao apaga), e
// `movimentacoes_estoque` tem deleteRule = null — nem Admin apaga pela API. Sem
// limpeza, cada rodada da suite deixa movimento permanente e a homologacao deixa
// de espelhar a producao no Kardex. Medido: 82 movimentos orfaos.
//
// POR QUE AQUI DA CERTO: migracao roda com `app.delete()` direto e NAO dispara hook
// de delete — logo nao gera estorno novo. A guarda de deleteRule e da API, nao do banco.
//
// A ASSINATURA DO RESIDUO (nao apago por data nem por chute):
//   - `entrada` com documento != "" cujo LANCAMENTO nao existe mais; e
//   - o `estorno` cujo documento e "estorno_<id>" desse movimento.
//   Num filme legitimo (producao), toda entrada aponta para lancamento existente e
//   todo estorno aponta para movimento existente. Residuo de teste quebra as duas.
//
// TRAVA: so roda se a base for a homologacao (menos de 4.000 lancamentos).
//   Producao tem 12.395 e o filme dela e legitimo: nao ha residuo a limpar.

migrate(
  (app) => {
    let totalLancamentos = 0
    try {
      totalLancamentos = app.countRecords('lancamentos')
    } catch (err) {
      throw new Error('Nao consegui contar lancamentos: ' + String(err))
    }
    if (totalLancamentos >= 4000) {
      console.log(
        '[1733000071] nao e a homologacao (' + totalLancamentos + ' lancamentos): nada a fazer.',
      )
      return
    }

    // ---- 1. entradas cujo lancamento de origem sumiu -----------------------
    const entradasOrfas = []
    let offset = 0
    for (;;) {
      const lote = app.findRecordsByFilter(
        'movimentacoes_estoque',
        'tipo = "entrada" && documento != ""',
        '',
        500,
        offset,
      )
      for (let i = 0; i < lote.length; i++) {
        const mov = lote[i]
        const doc = String(mov.getString('documento') || '')
        let existe = false
        try {
          app.findRecordById('lancamentos', doc)
          existe = true
        } catch (err) {
          existe = false
        }
        if (!existe) entradasOrfas.push(mov)
      }
      if (lote.length < 500) break
      offset += 500
    }

    if (entradasOrfas.length === 0) {
      console.log('[1733000071] nenhum residuo: o filme esta limpo.')
      return
    }

    // ---- 2. os estornos desses movimentos ----------------------------------
    const idsEntradas = {}
    for (let i = 0; i < entradasOrfas.length; i++) idsEntradas[entradasOrfas[i].id] = true

    const estornosOrfaos = []
    offset = 0
    for (;;) {
      const lote = app.findRecordsByFilter(
        'movimentacoes_estoque',
        'tipo = "estorno" && documento ~ "estorno_"',
        '',
        500,
        offset,
      )
      for (let i = 0; i < lote.length; i++) {
        const mov = lote[i]
        const doc = String(mov.getString('documento') || '')
        const origemId = doc.substring(8)
        if (idsEntradas[origemId]) estornosOrfaos.push(mov)
      }
      if (lote.length < 500) break
      offset += 500
    }

    // ---- 3. apaga: estornos primeiro, entradas depois ----------------------
    // Sem hook de delete nesta via, entao nao nasce estorno novo.
    let apagadosEstorno = 0
    for (let i = 0; i < estornosOrfaos.length; i++) {
      try {
        app.delete(estornosOrfaos[i])
        apagadosEstorno++
      } catch (err) {
        console.log(
          '[1733000071] falha ao apagar estorno ' + estornosOrfaos[i].id + ': ' + String(err),
        )
      }
    }

    let apagadosEntrada = 0
    for (let i = 0; i < entradasOrfas.length; i++) {
      try {
        app.delete(entradasOrfas[i])
        apagadosEntrada++
      } catch (err) {
        console.log(
          '[1733000071] falha ao apagar entrada ' + entradasOrfas[i].id + ': ' + String(err),
        )
      }
    }

    console.log(
      '[1733000071] residuo removido: ' +
        apagadosEntrada +
        ' entrada(s) + ' +
        apagadosEstorno +
        ' estorno(s) = ' +
        (apagadosEntrada + apagadosEstorno) +
        ' | filme agora: ' +
        Number(app.countRecords('movimentacoes_estoque')),
    )

    if (apagadosEntrada === 0 && estornosOrfaos.length > 0) {
      throw new Error(
        'Achei ' + estornosOrfaos.length + ' estorno(s) orfao(s) e nao apaguei nenhum: abortar.',
      )
    }
  },
  (app) => {},
)
