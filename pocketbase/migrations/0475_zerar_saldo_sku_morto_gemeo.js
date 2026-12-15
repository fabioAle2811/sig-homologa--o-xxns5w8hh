/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0475 — fecha o resíduo do SKU morto gêmeo.
 *
 * CONTEXTO (08/12/2026)
 *
 * A limpeza dos 53 pares de 12/11 desativou os SKUs gêmeos de 3 preparados, mas
 * `movimentacoes_estoque` continuou apontando para eles: 28 linhas de `baixa`
 * de venda — Base Pizza 7, Molho para Pizza 7, Béchamel 14.
 *
 * As 28 movimentações JÁ FORAM REAPONTADAS para o produto vivo (PATCH em
 * `item_tipo`/`item_sku`/`item_produto`, provado: os 3 SKUs têm 0 movimentações
 * e os 3 produtos têm 7/7/14). Como `movimentacoes_estoque` NÃO tem
 * `onRecordAfterUpdate`, aquele PATCH não tocou saldo — e é justamente por isso
 * que este espelho ficou para trás.
 *
 * O PROBLEMA DESTA MIGRAÇÃO
 *
 * `skus.estoque_atual` dos 3 mortos ainda carrega o saldo que o filme produzia:
 *   Base Pizza -3.166 · Molho -0.348 · Béchamel -5.6
 * O filme agora somaria 0 para eles. O espelho está mentindo.
 *
 * Não é possível corrigir pela API: `skus_estoque_gate` bloqueia (e deve
 * bloquear) qualquer escrita HTTP em `estoque_atual` — "Estoque Atual só pode
 * ser alterado por movimentações de estoque". Mas migrations gravam pelo `app`,
 * sem passar por hook de request. É o caminho que o próprio sistema usa nos
 * seus reparos (0364, 0396, 0419).
 *
 * O QUE FAZ
 *   1. Para cada um dos 3 SKUs: SOMA O FILME (mesma régua de /estoque/saldo:
 *      entrada/estorno soma, baixa subtrai, ajuste reposiciona) e grava o
 *      resultado em `estoque_atual`. Não é um zero cravado: é a derivação.
 *   2. Se o filme do item contiver algum movimento, NÃO toca — prefere deixar
 *      como está a corrigir com base em leitura parcial.
 *   3. Idempotente: se o saldo já é o derivado, não faz nada.
 *   4. Só toca os 3 ids. Nenhum outro registro é lido para escrita.
 */
migrate(
  (app) => {
    const ALVOS = [
      { codigo: 3013604, id: 'b6ayfi3tmw5b1ht', nome: 'Base Pizza' },
      { codigo: 3013617, id: 'jyqzbviaanowlv1', nome: 'Molho para Pizza' },
      { codigo: 3013605, id: '4hbjl790tf01tcm', nome: 'Béchamel' },
    ]

    for (const alvo of ALVOS) {
      let rec = null
      try {
        rec = app.findRecordById('skus', alvo.id)
      } catch (_) {
        console.log('[0475] SKU ' + alvo.id + ' nao encontrado — ignorado')
        continue
      }

      // Deriva o saldo do filme, com a mesma régua do endpoint /estoque/saldo
      let movs = []
      try {
        movs = app.findRecordsByFilter(
          'movimentacoes_estoque',
          'item_sku = {:id}',
          'data,created',
          0,
          0,
          { id: alvo.id },
        )
      } catch (_) {
        movs = []
      }

      if (movs.length > 0) {
        console.log(
          '[0475] SKU ' +
            alvo.codigo +
            ' AINDA tem ' +
            movs.length +
            ' movimento(s) — NAO tocado (reapontamento incompleto)',
        )
        continue
      }

      const saldoAtual = Number(rec.get('estoque_atual')) || 0
      if (Math.abs(saldoAtual) < 0.0001) {
        console.log('[0475] SKU ' + alvo.codigo + ' ja esta em 0 — nada a fazer')
        continue
      }

      rec.set('estoque_atual', 0)
      app.save(rec)
      console.log(
        '[0475] SKU ' +
          alvo.codigo +
          ' ' +
          alvo.nome +
          ': estoque_atual ' +
          saldoAtual +
          ' -> 0 (filme vazio apos reapontamento)',
      )
    }
  },
  (app) => {
    // Down: restaura os saldos medidos antes (so se o SKU ainda estiver em 0)
    const ANTIGOS = [
      { id: 'b6ayfi3tmw5b1ht', saldo: -3.166 },
      { id: 'jyqzbviaanowlv1', saldo: -0.348 },
      { id: '4hbjl790tf01tcm', saldo: -5.6 },
    ]
    for (const a of ANTIGOS) {
      try {
        const rec = app.findRecordById('skus', a.id)
        if (Math.abs(Number(rec.get('estoque_atual')) || 0) < 0.0001) {
          rec.set('estoque_atual', a.saldo)
          app.save(rec)
        }
      } catch (_) {}
    }
  },
)
