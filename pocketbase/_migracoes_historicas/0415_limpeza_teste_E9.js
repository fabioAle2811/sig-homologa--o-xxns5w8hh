/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0415 — LIMPEZA do registro de teste da prova E9 (11/11/2026).
 *
 * CONTEXTO: para provar que o caminho do Tronco continuava criando item depois
 * de desligar as 4 rotas, criei a conta N4 3019995 pelo POST HTTP real e o guard
 * criou o SKU correspondente. A prova passou (conta + SKU com o mesmo código) e
 * os dois foram DESATIVADOS, mas o `DELETE` pela API exige superuser (403) — a
 * mesma situação da mig 0410. Esta migração roda como superuser e apaga.
 *
 * O QUE É APAGADO: conta 3019995 e o SKU 3019995 — um par, da mesma prova.
 *
 * SEGURANÇA (as mesmas cercas da 0410):
 *   - Só toca no código 3019995. Nada mais.
 *   - Só apaga se o nome começar com "ZZ TESTE". Se alguém tiver criado algo
 *     real nesse código, PULA e reporta em vez de apagar dado de produção.
 *   - Ordem: SKU primeiro, conta depois (a conta referencia o SKU por
 *     origem_id; apagar a conta primeiro deixaria o SKU órfão).
 *   - Idempotente: se não existir, é no-op.
 *
 * DOWN: no-op — não ressuscita lixo de teste.
 */

migrate(
  (app) => {
    var LOG = '[mig 0415_limpeza_teste_E9]'
    var COD = 3019995
    var PREFIXO = 'ZZ TESTE'

    var apagados = []

    // ---- 1) SKU primeiro ----
    var skus = []
    try {
      skus = app.findRecordsByFilter('skus', 'codigo = {:c}', '', 10, 0, { c: COD }) || []
    } catch (_) {
      skus = []
    }
    for (var i = 0; i < skus.length; i++) {
      var s = skus[i]
      var nomeS = String(s.getString('item') || '').toUpperCase()
      if (nomeS.indexOf(PREFIXO) !== 0) {
        console.log(
          LOG + ' PULADO sku ' + s.id + ' — nome real: ' + String(s.getString('item') || ''),
        )
        continue
      }
      try {
        app.delete(s)
        apagados.push('sku:' + s.id)
        console.log(LOG + ' apagado sku ' + s.id)
      } catch (errS) {
        console.log(LOG + ' ERRO ao apagar sku ' + s.id + ': ' + String(errS))
      }
    }

    // ---- 2) conta depois ----
    var contas = []
    try {
      contas =
        app.findRecordsByFilter('plano_contas_itens', 'codigo = {:c}', '', 10, 0, { c: COD }) || []
    } catch (_) {
      contas = []
    }
    for (var j = 0; j < contas.length; j++) {
      var c = contas[j]
      var nomeC = String(c.getString('nome') || '').toUpperCase()
      if (nomeC.indexOf(PREFIXO) !== 0) {
        console.log(
          LOG + ' PULADO conta ' + c.id + ' — nome real: ' + String(c.getString('nome') || ''),
        )
        continue
      }
      // cerca: conta com filha não sai
      var filhas = []
      try {
        filhas =
          app.findRecordsByFilter('plano_contas_itens', 'conta_pai = {:p}', '', 1, 0, {
            p: c.id,
          }) || []
      } catch (_) {
        filhas = []
      }
      if (filhas.length > 0) {
        console.log(LOG + ' PULADO conta ' + c.id + ' — tem filha(s)')
        continue
      }
      try {
        app.delete(c)
        apagados.push('conta:' + c.id)
        console.log(LOG + ' apagada conta ' + c.id)
      } catch (errC) {
        console.log(LOG + ' ERRO ao apagar conta ' + c.id + ': ' + String(errC))
      }
    }

    console.log(LOG + ' CONCLUIDO: apagados=' + apagados.length + ' [' + apagados.join(', ') + ']')
  },
  (app) => {
    console.log('[mig 0415_limpeza_teste_E9] down: no-op (registro de teste não é recriado)')
    return
  },
)
