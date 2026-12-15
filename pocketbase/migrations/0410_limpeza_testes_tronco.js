/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0410 — LIMPEZA dos registros de teste do Tronco (11/11/2026).
 *
 * CONTEXTO: durante a prova E2E do guard `plano_tronco_guard.js` criei 4 contas
 * N4 e os itens correspondentes pelos caminhos REAIS do sistema (POST HTTP),
 * justamente para provar que o guard funciona. Eles ficaram INATIVOS porque
 * `DELETE` pela API exige superuser (403) — a limpeza nunca pôde ser feita
 * pela rota. Esta migração roda como superuser e apaga.
 *
 * O QUE É APAGADO (códigos 3019996 a 3019999 — faixa de teste, nunca usada):
 *   - plano_contas_itens: 3019996 (produto_revenda), 3019997 (produto_revenda),
 *     3019998 (sem_item), 3019999 (insumo_estoque)
 *   - produtos: 3019996, 3019997 (Revenda)
 *   - skus: 3019999 (o SKU de 3019999 já foi deletado pela API em 06:26)
 *
 * SEGURANÇA (cercas):
 *   - Só toca nos 4 códigos exatos da faixa de teste. Nada mais.
 *   - Confere o NOME antes de apagar: só remove o que começa com "ZZ TESTE".
 *     Se alguém tiver criado algo real nesse código, a migração ABORTA aquele
 *     registro e reporta, em vez de apagar dado de produção.
 *   - Ordem: primeiro os itens (skus/produtos), depois as contas — a conta
 *     aponta para o item por origem_id, e o guard de delete de conta rejeita
 *     conta com filhos. Nenhum destes tem filhos.
 *   - Idempotente: se já não existir, é no-op e loga.
 *
 * DOWN: NÃO recria (não faz sentido ressuscitar lixo de teste). Loga e segue.
 */

migrate(
  (app) => {
    var LOG = '[mig 0410_limpeza_testes_tronco]'
    var CODIGOS = [3019996, 3019997, 3019998, 3019999]
    var PREFIXO_NOME = 'ZZ TESTE'

    var apagados = { skus: 0, produtos: 0, contas: 0 }
    var pulados = []
    var erros = []

    // ---------- 1) itens: skus e produtos ----------
    var colecoesItem = ['skus', 'produtos']
    for (var ci = 0; ci < colecoesItem.length; ci++) {
      var colItem = colecoesItem[ci]
      for (var i = 0; i < CODIGOS.length; i++) {
        var cod = CODIGOS[i]
        var achados = []
        try {
          achados = app.findRecordsByFilter(colItem, 'codigo = {:c}', '', 10, 0, { c: cod }) || []
        } catch (errF) {
          erros.push(colItem + ' ' + cod + ': falha na busca (' + String(errF) + ')')
          continue
        }
        for (var j = 0; j < achados.length; j++) {
          var rec = achados[j]
          var nomeRec = String(
            rec.getString('item') || rec.getString('nome') || rec.getString('descricao') || '',
          ).trim()

          // cerca: só apaga o que é comprovadamente teste
          if (nomeRec.toUpperCase().indexOf(PREFIXO_NOME) !== 0) {
            pulados.push(
              colItem +
                ' ' +
                cod +
                ' id=' +
                rec.id +
                ' nome="' +
                nomeRec +
                '" (nome não é de teste)',
            )
            console.log(LOG + ' PULADO ' + colItem + ' ' + cod + ' — nome real: ' + nomeRec)
            continue
          }

          try {
            app.delete(rec)
            apagados[colItem]++
            console.log(LOG + ' apagado ' + colItem + ' ' + cod + ' id=' + rec.id)
          } catch (errD) {
            erros.push(colItem + ' ' + cod + ': ' + String(errD))
            console.log(LOG + ' ERRO ao apagar ' + colItem + ' ' + cod + ': ' + String(errD))
          }
        }
      }
    }

    // ---------- 2) contas do plano ----------
    for (var k = 0; k < CODIGOS.length; k++) {
      var codC = CODIGOS[k]
      var contas = []
      try {
        contas =
          app.findRecordsByFilter('plano_contas_itens', 'codigo = {:c}', '', 10, 0, { c: codC }) ||
          []
      } catch (errC) {
        erros.push('conta ' + codC + ': falha na busca')
        continue
      }
      for (var m = 0; m < contas.length; m++) {
        var conta = contas[m]
        var nomeConta = String(conta.getString('nome') || '').trim()

        if (nomeConta.toUpperCase().indexOf(PREFIXO_NOME) !== 0) {
          pulados.push(
            'conta ' + codC + ' id=' + conta.id + ' nome="' + nomeConta + '" (nome não é de teste)',
          )
          console.log(LOG + ' PULADO conta ' + codC + ' — nome real: ' + nomeConta)
          continue
        }

        // cerca: conta com filhos não pode ser apagada (integridade da árvore)
        var filhos = []
        try {
          filhos =
            app.findRecordsByFilter('plano_contas_itens', 'conta_pai = {:p}', '', 1, 0, {
              p: conta.id,
            }) || []
        } catch (_) {
          filhos = []
        }
        if (filhos.length > 0) {
          pulados.push('conta ' + codC + ' id=' + conta.id + ' tem filha(s)')
          console.log(LOG + ' PULADO conta ' + codC + ' — possui filhas')
          continue
        }

        try {
          app.delete(conta)
          apagados.contas++
          console.log(LOG + ' apagada conta ' + codC + ' id=' + conta.id)
        } catch (errDc) {
          erros.push('conta ' + codC + ': ' + String(errDc))
          console.log(LOG + ' ERRO ao apagar conta ' + codC + ': ' + String(errDc))
        }
      }
    }

    console.log(
      LOG +
        ' CONCLUIDO: skus=' +
        apagados.skus +
        ' produtos=' +
        apagados.produtos +
        ' contas=' +
        apagados.contas +
        ' | pulados=' +
        pulados.length +
        ' | erros=' +
        erros.length,
    )
    if (pulados.length > 0) {
      console.log(LOG + ' PULADOS: ' + pulados.join(' ; '))
    }
    if (erros.length > 0) {
      console.log(LOG + ' ERROS: ' + erros.join(' ; '))
    }
  },
  (app) => {
    // DOWN: não ressuscita lixo de teste.
    console.log(
      '[mig 0410_limpeza_testes_tronco] down: no-op (registros de teste não são recriados)',
    )
    return
  },
)
