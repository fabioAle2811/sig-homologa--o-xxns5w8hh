/// <reference path="../pb_data/types.d.ts" />
// =============================================================================
// CONTROLA ESTOQUE — o Plano de Contas manda, o item espelha (decisão do dono, 16/12/2026)
//
// Havia dois campos que não se conheciam:
//   plano_contas_itens.controla_estoque  (governado pelo Comportamento no plano_tronco_guard)
//   skus.conta_estoque / produtos.conta_estoque  (lido pelo motor de estoque)
// O item só recebia o valor da conta ao nascer; depois o switch do cadastro ficava solto.
// Caso real: "Caixa Redonda Pequena" (3011734) com a conta ligada e o item desligado —
// o motor (movimentacoes_estoque.js) não calculava saldo.
//
// Agora:
//   E1  item gravado por qualquer caminho -> conta_estoque = controla_estoque da conta
//       de mesmo código (model hook; vale para tela, API, hooks e migrations).
//   E2  pedido HTTP que TENTA mudar conta_estoque para um valor diferente do da conta
//       é recusado com a orientação de alterar a conta. Pedido que não mexe no campo
//       passa (e o E1 alinha em silêncio).
//   E3  conta salva (criada ou alterada) -> propaga o valor aos itens de mesmo código.
//
// JSVM: cada handler roda isolado; a lógica é repetida dentro de cada um de propósito.
// Model hooks e after-success usam e.app (nunca $app) para não travar em transação.
// Regra no Hades: módulo "Plano de Contas", migração 1733000053.
// =============================================================================

// ---- E1 (create) ----
onRecordCreate(
  (e) => {
    try {
      var codigo = Number(e.record.get('codigo') || 0)
      if (codigo) {
        var conta = null
        try {
          conta = e.app.findFirstRecordByFilter('plano_contas_itens', 'codigo = {:c}', {
            c: codigo,
          })
        } catch (_) {
          conta = null
        }
        if (conta) {
          e.record.set('conta_estoque', conta.getBool('controla_estoque'))
        }
      }
    } catch (err) {
      console.error('[estoque_espelho E1 create] ' + String(err))
    }
    return e.next()
  },
  'skus',
  'produtos',
)

// ---- E1 (update) ----
onRecordUpdate(
  (e) => {
    try {
      var codigo = Number(e.record.get('codigo') || 0)
      if (codigo) {
        var conta = null
        try {
          conta = e.app.findFirstRecordByFilter('plano_contas_itens', 'codigo = {:c}', {
            c: codigo,
          })
        } catch (_) {
          conta = null
        }
        if (conta) {
          var valor = conta.getBool('controla_estoque')
          if (e.record.getBool('conta_estoque') !== valor) {
            e.record.set('conta_estoque', valor)
          }
        }
      }
    } catch (err) {
      console.error('[estoque_espelho E1 update] ' + String(err))
    }
    return e.next()
  },
  'skus',
  'produtos',
)

// ---- E2: tentativa de mudar pelo cadastro do item ----
onRecordUpdateRequest(
  (e) => {
    var antes = null
    try {
      var orig = e.record.original()
      if (orig) antes = orig.getBool('conta_estoque')
    } catch (_) {
      antes = null
    }
    var depois = e.record.getBool('conta_estoque')
    if (antes !== null && antes !== depois) {
      var codigo = Number(e.record.get('codigo') || 0)
      var conta = null
      if (codigo) {
        try {
          conta = e.app.findFirstRecordByFilter('plano_contas_itens', 'codigo = {:c}', {
            c: codigo,
          })
        } catch (_) {
          conta = null
        }
      }
      if (conta && conta.getBool('controla_estoque') !== depois) {
        throw new BadRequestError(
          'Controla Estoque é definido no Plano de Contas. A conta ' +
            codigo +
            ' — ' +
            String(conta.getString('nome') || '') +
            ' está ' +
            (conta.getBool('controla_estoque') ? 'LIGADA' : 'DESLIGADA') +
            '. Altere na conta (Plano de Contas), não no item.',
        )
      }
    }
    return e.next()
  },
  'skus',
  'produtos',
)

// ---- E3: conta criada -> itens de mesmo código ----
onRecordAfterCreateSuccess((e) => {
  e.next()
  try {
    var codigo = Number(e.record.get('codigo') || 0)
    if (!codigo) return
    var valor = e.record.getBool('controla_estoque')
    var cols = ['skus', 'produtos']
    for (var i = 0; i < cols.length; i++) {
      var itens = []
      try {
        itens = e.app.findRecordsByFilter(cols[i], 'codigo = {:c}', '', 0, 0, { c: codigo })
      } catch (_) {
        itens = []
      }
      for (var j = 0; j < itens.length; j++) {
        if (itens[j].getBool('conta_estoque') !== valor) {
          itens[j].set('conta_estoque', valor)
          e.app.save(itens[j])
          console.log(
            '[estoque_espelho E3] ' + cols[i] + ' codigo=' + codigo + ' conta_estoque=' + valor,
          )
        }
      }
    }
  } catch (err) {
    console.error('[estoque_espelho E3 create] ' + String(err))
  }
}, 'plano_contas_itens')

// ---- E3: conta alterada -> itens de mesmo código ----
onRecordAfterUpdateSuccess((e) => {
  e.next()
  try {
    var codigo = Number(e.record.get('codigo') || 0)
    if (!codigo) return
    var valor = e.record.getBool('controla_estoque')
    var cols = ['skus', 'produtos']
    for (var i = 0; i < cols.length; i++) {
      var itens = []
      try {
        itens = e.app.findRecordsByFilter(cols[i], 'codigo = {:c}', '', 0, 0, { c: codigo })
      } catch (_) {
        itens = []
      }
      for (var j = 0; j < itens.length; j++) {
        if (itens[j].getBool('conta_estoque') !== valor) {
          itens[j].set('conta_estoque', valor)
          e.app.save(itens[j])
          console.log(
            '[estoque_espelho E3] ' + cols[i] + ' codigo=' + codigo + ' conta_estoque=' + valor,
          )
        }
      }
    }
  } catch (err) {
    console.error('[estoque_espelho E3 update] ' + String(err))
  }
}, 'plano_contas_itens')
