/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0476 — o espelho do saldo tem de estar no PRODUTO, não no SKU morto.
 *
 * O QUE A 0475 DEIXOU PELA METADE (08/12/2026)
 *
 * A 0475 zerou `estoque_atual` dos 3 SKUs gêmeos mortos, e isso está certo: o
 * filme deles está vazio (0 movimentações). Mas o espelho do PRODUTO vivo
 * continuou em 0, quando o filme dele agora soma negativo:
 *
 *   Base Pizza        7 baixas  somam 3.1666  -> -3.167
 *   Molho para Pizza  7 baixas  somam 0.3484  -> -0.348
 *   Béchamel         14 baixas  somam 5.6     -> -5.6
 *
 * São EXATAMENTE os saldos que estavam no SKU morto antes do reapontamento
 * (-3.166, -0.348, -5.6): o espelho precisa mudar de lado, não desaparecer.
 * Deixar o produto em 0 faria a próxima movimentação pular de 0 para o valor
 * derivado na cara do operador.
 *
 * E o negativo aqui é a VERDADE, não sujeira: são baixas de venda sem entrada
 * de compra — a lacuna de captura de NF-e desses preparados.
 *
 * RÉGUA: a mesma de `movimentacoes_estoque` AFTER-CREATE e do endpoint
 * /backend/v1/estoque/saldo — entrada/estorno soma, baixa subtrai, ajuste
 * reposiciona em `saldo_resultante`. Aqui NÃO cravo número: derivo do filme.
 *
 * Idempotente: se já está igual ao derivado, não grava.
 * Só toca os 3 ids dos produtos.
 */
migrate(
  (app) => {
    const ALVOS = [
      { codigo: 3013604, id: 'prajap1dps0ki0e', nome: 'Base Pizza' },
      { codigo: 3013617, id: '0y41x3mvbx8wrgz', nome: 'Molho para Pizza' },
      { codigo: 3013605, id: 'u2zznbwl7fzvr2o', nome: 'Béchamel' },
    ]

    for (const alvo of ALVOS) {
      let rec = null
      try {
        rec = app.findRecordById('produtos', alvo.id)
      } catch (_) {
        console.log('[0476] produto ' + alvo.id + ' nao encontrado — ignorado')
        continue
      }

      let movs = []
      try {
        movs = app.findRecordsByFilter(
          'movimentacoes_estoque',
          'item_produto = {:id}',
          'data,created',
          0,
          0,
          { id: alvo.id },
        )
      } catch (_) {
        movs = []
      }

      let soma = 0
      for (let i = 0; i < movs.length; i++) {
        const m = movs[i]
        const t = String(m.getString('tipo') || '').trim()
        const q = Number(m.get('quantidade')) || 0
        const sr = m.get('saldo_resultante')
        if (t === 'entrada' || t === 'estorno') soma += q
        else if (t === 'baixa') soma -= q
        else if (t === 'ajuste') {
          if (sr !== null && sr !== undefined && sr !== '') soma = Number(sr) || 0
          else soma -= q
        }
      }

      const derivado = Math.round(soma * 1000) / 1000
      const atual = Number(rec.get('estoque_atual')) || 0

      if (Math.abs(atual - derivado) < 0.0001) {
        console.log('[0476] produto ' + alvo.codigo + ' ja esta em ' + derivado + ' — nada a fazer')
        continue
      }

      rec.set('estoque_atual', derivado)
      app.save(rec)
      console.log(
        '[0476] produto ' +
          alvo.codigo +
          ' ' +
          alvo.nome +
          ': estoque_atual ' +
          atual +
          ' -> ' +
          derivado +
          ' (' +
          movs.length +
          ' movimentos)',
      )
    }
  },
  (app) => {
    for (const id of ['prajap1dps0ki0e', '0y41x3mvbx8wrgz', 'u2zznbwl7fzvr2o']) {
      try {
        const rec = app.findRecordById('produtos', id)
        rec.set('estoque_atual', 0)
        app.save(rec)
      } catch (_) {}
    }
  },
)
