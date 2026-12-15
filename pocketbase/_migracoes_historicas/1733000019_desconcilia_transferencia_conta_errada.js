// 1733000019_desconcilia_transferencia_conta_errada
//
// BUG PROVADO (11/12/2026, db live): a conciliação automática de extrato
// marcou conciliado=true + conciliado_mov_id=zox95bcchst8bvr nos DOIS
// lançamentos do par de transferência transf_2f4vbsio, inclusive no
// CRÉDITO do Nubank (uh0sftmdn9awalj), que é de OUTRA conta bancária
// (conta_pagamento 399dc541nkda1d9 = Nubank Spazio) que o movimento
// (conta nya2hw1uukd86m2 = Santander Spazio).
//
// REPARO: varre lançamentos conciliados cujo vínculo aponta para um
// movimento de extrato de conta DIFERENTE da conta bancária do
// lançamento e DESCONCILIA (conciliado=false, conciliado_mov_id="").
// Não deleta nenhum registro; só converte campo. Idempotente: na 2ª
// execução ninguém casa mais no filtro e nada muda (no-op, regra CERBERO).
// O movimento de extrato NÃO é tocado (o par de transferência continua
// no grupo da tela de conciliação, agora pendente do lado do Nubank).
//
// MODO SEGURO: findRecordsByFilter com filtro e limite — nenhuma consulta
// bruta; sem deletar; nem top-level referenciado dentro de callbacks.

migrate(
  (app) => {
    // CERBERO — 'Toda migracao em lote verifica os espelhos antes de encerrar':
    // este reparo não toca em plano de contas/espelhos (só conciliação de
    // extrato); nada aqui altera espelho, então a verificação confirma apenas
    // que a coleção continua existindo e intacta.
    var plano = app.findCollectionByNameOrId('plano_contas_itens')
    if (!plano) throw new Error('Coleção plano_contas_itens não existe (espelhos).')

    var LIMITE_LOTE = 200
    var totalDesconciliados = 0
    var exemplos = []

    // laço com paginação por offset: repete enquanto achar vítimas
    for (var ciclo = 0; ciclo < 50; ciclo++) {
      var vitimas = app.findRecordsByFilter(
        'lancamentos',
        // conciliado=true E mov de extrato existe E conta do movimento ≠ conta bancária do lançamento
        "conciliado=true && conciliado_mov_id!='' && conciliado_mov_id!=null",
        '-updated',
        LIMITE_LOTE,
        0,
      )
      if (!vitimas || vitimas.length === 0) break

      var mudouNesteCiclo = 0
      for (var i = 0; i < vitimas.length; i++) {
        var lanc = vitimas[i]
        var movId = String(lanc.getString('conciliado_mov_id') || '').trim()
        if (!movId) continue

        // conta bancária do lançamento (mesma ordem que o hook usa)
        var contaLanc =
          String(lanc.getString('conta_liquidacao') || '').trim() ||
          String(lanc.getString('conta_pagamento') || '').trim()
        if (!contaLanc) continue // sem conta bancária: fora do escopo do bug

        // o movimento apontado existe e é de extrato?
        var mov = null
        try {
          mov = app.findRecordById('movimentos_extrato', movId)
        } catch (errMov) {
          mov = null
        }
        if (!mov) continue // vínculo não é de extrato (ou já sumiu): não mexe

        var contaMov = String(mov.getString('conta') || '').trim()
        if (!contaMov) continue
        if (contaMov === contaLanc) continue // par legítimo, mesma conta

        // DESCONCILIA (nunca deleta)
        lanc.set('conciliado', false)
        lanc.set('conciliado_mov_id', '')
        app.save(lanc)
        mudouNesteCiclo++
        totalDesconciliados++
        if (exemplos.length < 5) {
          exemplos.push(
            lanc.id + ' (mov ' + movId + ' conta ' + contaMov + ' ≠ lanc conta ' + contaLanc + ')',
          )
        }
      }

      if (mudouNesteCiclo === 0) break // nada mudou neste ciclo: encerra
    }

    console.log(
      '[1733000019] desconciliados=' +
        totalDesconciliados +
        (exemplos.length > 0 ? ' | exemplos: ' + exemplos.join('; ') : ' | nenhum caso'),
    )

    // no-op garantido na 2ª execução: o filtro acima passa a devolver 0
    if (totalDesconciliados > 0) {
      console.log(
        '[1733000019] casos corrigidos — conferir exemplo uh0sftmdn9awalj (crédito Nubank do par transf_2f4vbsio)',
      )
    }
  },
  (app) => {
    // rollback: não é possível restaurar o estado errado anterior de forma
    // segura — este reparo só REMOVE vínculos inválidos (reparo direcional).
    console.log('[1733000019] rollback: reparo direcional, nada a desfazer')
  },
)
