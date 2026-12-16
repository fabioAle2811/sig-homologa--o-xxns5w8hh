/// <reference path="../pb_data/types.d.ts" />
// =============================================================================
// CÓDIGO DE ITEM ALHEIO — conta nova não herda código de item com outro nome
// (decisão do dono, 16/12/2026; caso Mel x Hortelã 3014816, migração 1733000054)
//
// A tela sugere o próximo código livre olhando só as CONTAS. Um insumo/produto morto
// cuja conta tem outro número deixa o código "parecendo livre"; o B4 do plano_tronco_guard
// acha o item pelo código e o reativa como espelho da conta nova — item errado.
//
// Aqui: na criação via HTTP, se já existe sku ou produto com o mesmo código e NOME
// diferente do da conta, recusa com 400 dizendo quem ocupa o código. Mesmo nome passa
// (reativação legítima). Regra no Hades: "Conta nova não herda código de item com outro nome".
// =============================================================================
onRecordCreateRequest((e) => {
  var codigo = Number(e.record.get('codigo') || 0)
  var nomeConta = String(e.record.getString('nome') || '').trim()
  if (codigo && nomeConta) {
    var norm = function (s) {
      var t = String(s || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ')
      try {
        t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      } catch (_) {}
      return t
    }
    var alvos = [
      ['skus', 'item', 'insumo'],
      ['produtos', 'nome', 'produto'],
    ]
    for (var i = 0; i < alvos.length; i++) {
      var item = null
      try {
        item = e.app.findFirstRecordByFilter(alvos[i][0], 'codigo = {:c}', { c: codigo })
      } catch (_) {
        item = null
      }
      if (item) {
        var nomeItem = String(item.getString(alvos[i][1]) || '').trim()
        if (norm(nomeItem) !== norm(nomeConta)) {
          throw new BadRequestError(
            'O código ' +
              codigo +
              ' já pertence ao ' +
              alvos[i][2] +
              ' "' +
              nomeItem +
              '"' +
              (item.getBool('ativo') ? '' : ' (inativo)') +
              '. Use outro código para "' +
              nomeConta +
              '" — ou reative a conta original desse item.',
          )
        }
      }
    }
  }
  return e.next()
}, 'plano_contas_itens')
