/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0413 — E7: os 9 duplicados (SKU + produto ativos no mesmo código).
 *
 * ============================================================================
 * O QUE FOI MEDIDO ANTES (11/11/2026, leitura na base — não suposição)
 * ============================================================================
 *
 * GRUPO A — as 4 Coca-Cola (3003404, 3003405, 3003406, 3003407)
 *   SKU   : tipo Insumo, estoque NEGATIVO (-103 / -86 / -85,98 / -131),
 *           **338 movimentações de estoque** (todas `baixa`, origem `venda`,
 *           de 18/10 a 08/11), 0 em ficha técnica, 0 em lançamentos.
 *   Produto: tipo **Revenda**, estoque 0, **0 movimentações**, preco_venda 0,01
 *           (impressão digital do `migrate_skus_to_produtos`).
 *
 *   ⇒ O HISTÓRICO vive no SKU; a ESPÉCIE CERTA é o produto (R2: revenda é
 *     produto). Não se resolve inativando o SKU e migrando o saldo: isso
 *     jogaria 338 movimentos legítimos no lixo e deixaria o produto sem
 *     Kardex. **Resolve-se REAPONTANDO os movimentos para o produto.**
 *
 * GRUPO B — os 5 sem uso (3011724, 3013612, 3013614, 3013615, 3013616)
 *   SKU e produto com estoque 0, **0 movimentações, 0 ficha, 0 lançamentos.
 *   Zero referências.** Ambos morrem; a conta vira `sem_item`.
 *
 * ============================================================================
 * POR QUE REAPONTAR É MELHOR QUE AJUSTAR
 * ============================================================================
 *   Ajuste (o plano original) criava um movimento de ajuste no produto e um
 *   espelho negativo no SKU: o produto passaria a ter 2 movimentos e o SKU
 *   ficaria com 339 — história partida em dois lugares, e o Kardex do produto
 *   começaria do nada.
 *   Reapontar mantém UMA história, no item certo, com as datas e os pedidos
 *   originais (`observacao` preservada). O saldo do produto passa a ser a soma
 *   do próprio filme — que é exatamente a regra do hook de estoque
 *   (`saldo_derivado`: entrada/estorno +, baixa −).
 *
 *   O saldo NEGATIVO é a VERDADE e não é inventado aqui: são vendas baixadas
 *   sem entrada de compra registrada. Isso é lacuna de captura de NF-e, tema
 *   de outra fila — a E7 não maquia o número.
 *
 * ============================================================================
 * SEGURANÇA
 * ============================================================================
 *   - Só toca nos 9 códigos nomeados. Nada mais.
 *   - Antes de mexer, RECONTA os movimentos do SKU e confere que o produto
 *     tem 0 — se o produto já tiver movimento, ABORTA (evita somar histórias).
 *   - Reaponta por UPDATE do movimento (o hook `onRecordUpdate` valida
 *     item_tipo/item_sku/item_produto e aceita a troca).
 *   - O saldo do produto é DERIVADO do filme, nunca digitado.
 *   - Nenhum movimento é apagado. Nenhum lançamento é tocado.
 *   - Idempotente: SKU já inativo e sem movimento = no-op.
 *   - DOWN: não recria os SKUs nem desfaz o reapontamento (a história foi
 *     unificada no item certo de propósito). Loga e segue.
 */

migrate(
  (app) => {
    var LOG = '[mig 0413_E7_duplicados]'

    var GRUPO_A = [3003404, 3003405, 3003406, 3003407] // Coca: reaponta e mata o SKU
    var GRUPO_B = [3011724, 3013612, 3013614, 3013615, 3013616] // sem uso: morrem os dois

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------
    function acharPorCodigo(colecao, codigo) {
      var achados = []
      try {
        achados = app.findRecordsByFilter(colecao, 'codigo = {:c}', '', 10, 0, { c: codigo }) || []
      } catch (_) {
        achados = []
      }
      return achados
    }

    function acharAtivo(colecao, codigo) {
      var todos = acharPorCodigo(colecao, codigo)
      for (var i = 0; i < todos.length; i++) {
        if (todos[i].getBool('ativo')) return todos[i]
      }
      return null
    }

    function movimentosDoSku(skuId) {
      try {
        return (
          app.findRecordsByFilter(
            'movimentacoes_estoque',
            'item_sku = {:s}',
            'data,created',
            0,
            0,
            {
              s: skuId,
            },
          ) || []
        )
      } catch (_) {
        return []
      }
    }

    function movimentosDoProduto(produtoId) {
      try {
        return (
          app.findRecordsByFilter(
            'movimentacoes_estoque',
            'item_produto = {:p}',
            'data,created',
            0,
            0,
            { p: produtoId },
          ) || []
        )
      } catch (_) {
        return []
      }
    }

    /** soma o filme pela regra do próprio hook: entrada/estorno +, baixa −, ajuste = saldo_resultante */
    function saldoDoFilme(movs) {
      var soma = 0
      for (var i = 0; i < movs.length; i++) {
        var t = String(movs[i].getString('tipo') || '').trim()
        var q = Number(movs[i].get('quantidade')) || 0
        var sres = movs[i].get('saldo_resultante')
        if (t === 'entrada' || t === 'estorno') {
          soma += q
        } else if (t === 'baixa') {
          soma -= q
        } else if (t === 'ajuste') {
          if (sres !== null && sres !== undefined && sres !== '') {
            soma = Number(sres) || 0
          } else {
            soma -= q
          }
        }
      }
      return Math.round(soma * 1000) / 1000
    }

    function marcarContaRevenda(conta, produtoId, codigo) {
      conta.set('comportamento_item', 'produto_revenda')
      conta.set(
        'comportamento_detalhe',
        'E7: revenda é produto (Caronte 0411) — SKU gêmeo desativado, ' +
          'movimentos reapontados para o produto',
      )
      conta.set('galho', 'produto')
      conta.set('destinado_venda', true)
      conta.set('participa_ft', true)
      conta.set('controla_estoque', true)
      conta.set('apura_custo_medio', true)
      conta.set('habilita_lancamentos', true)
      conta.set('origem_tipo', 'produto')
      conta.set('origem_id', String(produtoId))
      app.save(conta)
      console.log(LOG + ' conta ' + codigo + ' -> produto_revenda (espelho no produto)')
    }

    function marcarContaSemItem(conta, codigo) {
      conta.set('comportamento_item', 'sem_item')
      conta.set(
        'comportamento_detalhe',
        'E7: item sem uso e sem referência — SKU e produto inativados, conta sem item',
      )
      conta.set('galho', 'conta_contabil')
      conta.set('destinado_venda', false)
      conta.set('participa_ft', false)
      conta.set('controla_estoque', false)
      conta.set('apura_custo_medio', false)
      conta.set('origem_tipo', '')
      conta.set('origem_id', '')
      app.save(conta)
      console.log(LOG + ' conta ' + codigo + ' -> sem_item (espelho limpo)')
    }

    function inativar(rec, motivo) {
      rec.set('ativo', false)
      try {
        var obsAntiga = String(rec.getString('observacoes') || '')
        var nova = motivo
        if (obsAntiga) nova = obsAntiga + ' | ' + motivo
        rec.set('observacoes', nova.substring(0, 500))
      } catch (_) {
        // produto não tem 'observacoes': usa descricao
        try {
          var d = String(rec.getString('descricao') || '')
          rec.set('descricao', (d ? d + ' | ' : '') + motivo)
        } catch (_) {}
      }
      app.save(rec)
    }

    // ==================================================================
    // GRUPO A — as 4 Coca: reaponta o filme e mata o SKU
    // ==================================================================
    var movReapontados = 0
    var resumoA = []

    for (var a = 0; a < GRUPO_A.length; a++) {
      var codA = GRUPO_A[a]
      var skuA = acharAtivo('skus', codA)
      var prodA = acharAtivo('produtos', codA)

      if (!skuA || !prodA) {
        console.log(
          LOG +
            ' codigo ' +
            codA +
            ' — SKU ativo=' +
            (skuA ? 'sim' : 'nao') +
            ' produto ativo=' +
            (prodA ? 'sim' : 'nao') +
            ' (nada a fazer)',
        )
        continue
      }

      var tipoProdA = String(prodA.getString('tipo') || '').trim()
      if (tipoProdA !== 'Revenda') {
        console.log(LOG + ' ABORTA codigo ' + codA + ': produto é ' + tipoProdA + ', não Revenda')
        continue
      }

      var movsA = movimentosDoSku(skuA.id)
      var movsProdA = movimentosDoProduto(prodA.id)

      // cerca: se o produto já tem filme, somar as duas histórias inventaria saldo
      if (movsProdA.length > 0) {
        console.log(
          LOG +
            ' ABORTA codigo ' +
            codA +
            ': o produto JÁ tem ' +
            movsProdA.length +
            ' movimento(s) — não somo histórias',
        )
        continue
      }

      // ---- reaponta cada movimento do SKU para o produto ----
      var reapontadosAqui = 0
      for (var m = 0; m < movsA.length; m++) {
        var mov = movsA[m]
        try {
          var obsM = String(mov.getString('observacao') || '')
          mov.set('item_tipo', 'produto')
          mov.set('item_produto', String(prodA.id))
          mov.set('item_sku', '')
          mov.set(
            'observacao',
            (
              obsM +
              ' | E7 11/11: movimento reapontado do SKU ' +
              String(skuA.id) +
              ' para o produto ' +
              String(prodA.id) +
              ' (revenda é produto — Caronte 0411)'
            ).substring(0, 500),
          )
          app.save(mov)
          reapontadosAqui++
        } catch (errMov) {
          console.log(LOG + ' ERRO ao reapontar movimento ' + mov.id + ': ' + String(errMov))
        }
      }
      movReapontados += reapontadosAqui

      // ---- saldo do produto = soma do filme (derivado, não digitado) ----
      var movsProdDepois = movimentosDoProduto(prodA.id)
      var saldoDerivado = saldoDoFilme(movsProdDepois)
      var saldoSkuAntes = Number(skuA.get('estoque_atual')) || 0

      prodA.set('estoque_atual', saldoDerivado)
      // preço simbólico do migrate_skus_to_produtos não é preço de venda real
      if (Number(prodA.get('preco_venda')) === 0.01) {
        prodA.set('preco_venda', 0)
      }
      try {
        prodA.set(
          'descricao',
          'E7 11/11: SKU gêmeo ' +
            String(skuA.id) +
            ' desativado; ' +
            reapontadosAqui +
            ' movimento(s) reapontados do SKU para este produto',
        )
      } catch (_) {}
      app.save(prodA)

      // ---- zera e mata o SKU ----
      skuA.set('estoque_atual', 0)
      app.save(skuA)
      inativar(
        skuA,
        'E7 11/11: resíduo — revenda é PRODUTO (Caronte 0411). ' +
          reapontadosAqui +
          ' movimentos reapontados para o produto ' +
          String(prodA.id),
      )

      // ---- conta do plano ----
      var contasA = acharPorCodigo('plano_contas_itens', codA)
      for (var ca = 0; ca < contasA.length; ca++) {
        if (contasA[ca].getBool('ativo')) {
          marcarContaRevenda(contasA[ca], prodA.id, codA)
        }
      }

      resumoA.push({
        codigo: codA,
        movimentos: reapontadosAqui,
        saldo_sku_antes: saldoSkuAntes,
        saldo_produto_depois: saldoDerivado,
      })
      console.log(
        LOG +
          ' codigo ' +
          codA +
          ': ' +
          reapontadosAqui +
          ' movimentos reapontados | saldo SKU ' +
          saldoSkuAntes +
          ' -> produto ' +
          saldoDerivado,
      )
    }

    // ==================================================================
    // GRUPO B — os 5 sem uso: morrem os dois, conta vira sem_item
    // ==================================================================
    var resumoB = []

    for (var b = 0; b < GRUPO_B.length; b++) {
      var codB = GRUPO_B[b]
      var skuB = acharAtivo('skus', codB)
      var prodB = acharAtivo('produtos', codB)

      // cerca: se algum dos dois tem referência, NÃO inativa — reporta
      var temRef = false
      var refs = []
      if (skuB) {
        var mS = movimentosDoSku(skuB.id)
        if (mS.length > 0) {
          temRef = true
          refs.push('mov_sku=' + mS.length)
        }
      }
      if (prodB) {
        var mP = movimentosDoProduto(prodB.id)
        if (mP.length > 0) {
          temRef = true
          refs.push('mov_prod=' + mP.length)
        }
      }
      if (skuB) {
        try {
          var fS = app.findRecordsByFilter('produto_insumos', 'sku_id = {:s}', '', 1, 0, {
            s: skuB.id,
          })
          if (fS && fS.length > 0) {
            temRef = true
            refs.push('ficha_sku')
          }
        } catch (_) {}
        try {
          var lS = app.findRecordsByFilter('lancamentos', 'sku = {:s}', '', 1, 0, { s: skuB.id })
          if (lS && lS.length > 0) {
            temRef = true
            refs.push('lanc_sku')
          }
        } catch (_) {}
      }
      if (prodB) {
        try {
          var lP = app.findRecordsByFilter('lancamentos', 'produto = {:p}', '', 1, 0, {
            p: prodB.id,
          })
          if (lP && lP.length > 0) {
            temRef = true
            refs.push('lanc_prod')
          }
        } catch (_) {}
      }

      if (temRef) {
        console.log(LOG + ' codigo ' + codB + ' PULADO — ainda tem referência: ' + refs.join(','))
        continue
      }

      if (skuB) {
        inativar(skuB, 'E7 11/11: sem uso e sem referência — item duplicado inativado')
      }
      if (prodB) {
        inativar(prodB, 'E7 11/11: sem uso e sem referência — item duplicado inativado')
      }

      var contasB = acharPorCodigo('plano_contas_itens', codB)
      for (var cb = 0; cb < contasB.length; cb++) {
        if (contasB[cb].getBool('ativo')) {
          marcarContaSemItem(contasB[cb], codB)
        }
      }
      resumoB.push(codB)
      console.log(LOG + ' codigo ' + codB + ': SKU e produto inativados, conta sem_item')
    }

    // ==================================================================
    // VERIFICAÇÃO
    // ==================================================================
    var aindaDuplicados = []
    for (var g = 0; g < GRUPO_A.length + GRUPO_B.length; g++) {
      var codG = g < GRUPO_A.length ? GRUPO_A[g] : GRUPO_B[g - GRUPO_A.length]
      var sG = acharAtivo('skus', codG)
      var pG = acharAtivo('produtos', codG)
      if (sG && pG) aindaDuplicados.push(codG)
    }

    console.log(
      LOG +
        ' CONCLUIDO: movimentos reapontados=' +
        movReapontados +
        ' | Grupo A ok=' +
        resumoA.length +
        '/4 | Grupo B ok=' +
        resumoB.length +
        '/5 | codigos ainda duplicados=' +
        aindaDuplicados.length,
    )
    if (aindaDuplicados.length > 0) {
      console.log(LOG + ' ATENÇÃO ainda duplicados: ' + aindaDuplicados.join(','))
    }
  },

  (app) => {
    // DOWN: NÃO recria SKU nem devolve movimentos ao SKU. A história foi
    // unificada no item certo de propósito; desfazer reintroduziria a duplicata
    // que a Regra do Tronco proíbe. Reversão real = restaurar do backup.
    console.log(
      '[mig 0413_E7_duplicados] down: no-op — a unificação do filme no produto é intencional e não é revertida',
    )
    return
  },
)
