/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0408 — `produto_revenda` no enum de comportamento_item.
 *
 * REGRA DO TRONCO (Fábio, 11/11/2026): item de revenda é PRODUTO, não SKU.
 *   "Revenda = comprado para vender. Pode ter ficha técnica, mas normalmente não tem."
 *   A matriz A manda: comportamento `produto_revenda` -> coleção `produtos`, tipo `Revenda`.
 *
 * O PROBLEMA QUE ESTA MIGRAÇÃO ABRE CAMINHO PARA RESOLVER:
 *   Sem o valor no enum, `sincronizarItemComportamento` cai no `return` final e cria
 *   NADA; e a regra Hades "Migração Revenda: produtos viram skus" (v0.0.1174) manda
 *   o caminho INVERSO — SKU gêmeo reativado, produto desativado. É a lei que sustenta
 *   os 9 códigos com SKU e produto ativos ao mesmo tempo.
 *
 * ESCOPO: ESTRITAMENTE ADITIVO.
 *   - Adiciona UM valor ao select `comportamento_item` de `plano_contas_itens`.
 *   - NÃO toca em nenhum registro. NÃO reclassifica. NÃO altera galho.
 *   - Nenhum registro existente é invalidado (o campo é opcional).
 *   - Idempotente: se o valor já existir, no-op (regra CERBERO).
 *
 * ROLLBACK: remove o valor do enum, desde que nenhum registro o use.
 *   Se algum registro já usar `produto_revenda`, o down ABORTA com erro claro
 *   em vez de gravar um valor inválido — não se destrói dado por rollback de schema.
 */

migrate(
  (app) => {
    var LOG = '[mig 0408_add_produto_revenda_comportamento]'
    var col = app.findCollectionByNameOrId('plano_contas_itens')
    if (!col) {
      throw new Error(LOG + ' ABORTA: coleção plano_contas_itens nao encontrada')
    }

    var campo = col.fields.getByName('comportamento_item')
    if (!campo) {
      throw new Error(
        LOG + ' ABORTA: campo comportamento_item nao existe (a mig 0344 deveria ter criado)',
      )
    }

    var atuais = campo.values || []
    var jaTem = false
    for (var i = 0; i < atuais.length; i++) {
      if (String(atuais[i]) === 'produto_revenda') {
        jaTem = true
        break
      }
    }

    if (jaTem) {
      console.log(LOG + ' produto_revenda ja existe no enum — no-op. Valores: ' + atuais.join('|'))
      return
    }

    var novos = []
    for (var j = 0; j < atuais.length; j++) {
      novos.push(atuais[j])
    }
    novos.push('produto_revenda')

    // Preserva a ordem semântica: insumo, venda, preparado, REVENDA, sem_item.
    // A ordem em select não muda comportamento; é só leitura na tela.
    var ordenado = []
    var preferida = [
      'insumo_estoque',
      'produto_venda',
      'produto_preparado',
      'produto_revenda',
      'sem_item',
    ]
    for (var k = 0; k < preferida.length; k++) {
      for (var m = 0; m < novos.length; m++) {
        if (String(novos[m]) === preferida[k]) {
          ordenado.push(novos[m])
          break
        }
      }
    }
    // qualquer valor que não esteja na lista preferida (defensivo) entra no fim
    for (var n = 0; n < novos.length; n++) {
      var achou = false
      for (var o = 0; o < ordenado.length; o++) {
        if (String(ordenado[o]) === String(novos[n])) {
          achou = true
          break
        }
      }
      if (!achou) {
        ordenado.push(novos[n])
      }
    }

    campo.values = ordenado
    app.save(col)

    console.log(LOG + ' CONCLUIDO: enum agora = ' + ordenado.join('|'))
  },
  (app) => {
    var LOG = '[mig 0408_add_produto_revenda_comportamento]'
    var col = app.findCollectionByNameOrId('plano_contas_itens')

    // Cerca: não remover valor que está em uso.
    var emUso = []
    try {
      emUso =
        app.findRecordsByFilter('plano_contas_itens', 'comportamento_item = {:c}', '', 1, 0, {
          c: 'produto_revenda',
        }) || []
    } catch (errU) {
      emUso = []
    }
    if (emUso.length > 0) {
      throw new Error(
        LOG +
          ' DOWN ABORTA: ' +
          emUso.length +
          ' conta(s) usam produto_revenda. Reclassifique antes de reverter o enum.',
      )
    }

    var campo = col.fields.getByName('comportamento_item')
    if (!campo) {
      console.log(LOG + ' down: campo nao existe — no-op')
      return
    }
    var atuais = campo.values || []
    var restantes = []
    for (var i = 0; i < atuais.length; i++) {
      if (String(atuais[i]) !== 'produto_revenda') {
        restantes.push(atuais[i])
      }
    }
    campo.values = restantes
    app.save(col)
    console.log(LOG + ' down: enum = ' + restantes.join('|'))
  },
)
