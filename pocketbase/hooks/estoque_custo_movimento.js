// pocketbase/hooks/estoque_custo_movimento.js
//
// CUSTO NO MOVIMENTO DE ESTOQUE (decisão do dono, 17/12/2026 — migração 1733000058,
// regra Hades "Custo do movimento de estoque").
//
// BEFORE-CREATE em movimentacoes_estoque: carimba custo_unitario, valor_total e
// custo_origem em TODO movimento novo, venha de onde vier (entrada de NF, venda pela
// ficha, consumo da equipe, inventário, correção/transferência/perda do gestor,
// estornos, tela "Nova movimentação", rotas de reparo). Um ponto só, em vez de mexer
// em cada criador.
//
// Régua (a mesma da ficha técnica e do CMV por venda):
//   1. documento "estorno_<id>"      → copia o custo do movimento estornado (estorno);
//   2. origem nfe + tipo entrada     → custo da própria nota (documento = id do
//      lançamento): valor_peso_kg > 0 ? valor_peso_kg : valor ÷ quantidade do
//      movimento (já por parcela) : valor ÷ qtd (nota);
//   3. demais (ou se 1/2 não resolverem) → custo vigente do item: skus.custo
//      (media_4m, ou ultima_compra quando custo_fallback) / produtos.custo_medio
//      (media_4m); sem custo → 0 e sem_custo.
// valor_total = quantidade × custo_unitario, com o sinal da quantidade. No tipo ajuste
// (inventário) a quantidade é o saldo fixado: valor_total é o valor do saldo contado.
//
// Quem já informou custo_origem (rota de backfill, reparos) não é sobrescrito.
// Erro aqui NUNCA bloqueia a gravação do movimento: o movimento vale mais que o custo.
// JSVM: tudo dentro do callback, sem referências top-level.

onRecordCreate((e) => {
  const LOG = '[estoque_custo_movimento]'
  try {
    const rec = e.record
    if (rec && !rec.getString('custo_origem')) {
      const num = function (v) {
        const n = Number(v)
        return isFinite(n) ? n : 0
      }
      const r4 = function (n) {
        return Math.round(n * 10000) / 10000
      }

      const itemTipo = rec.getString('item_tipo')
      const itemId =
        itemTipo === 'produto' ? rec.getString('item_produto') : rec.getString('item_sku')
      const tipo = rec.getString('tipo')
      const origem = rec.getString('origem')
      const documento = rec.getString('documento')
      const quantidade = num(rec.get('quantidade'))

      let custo = 0
      let custoOrigem = ''

      // 1. Estorno: copia o custo do movimento original
      if (documento.indexOf('estorno_') === 0) {
        try {
          const orig = $app.findRecordById('movimentacoes_estoque', documento.substring(8))
          if (orig.getString('custo_origem')) {
            custo = num(orig.get('custo_unitario'))
            custoOrigem = 'estorno'
          }
        } catch (_) {
          // original não encontrado: cai na régua vigente
        }
      }

      // 2. Entrada de NF: custo da própria nota
      if (!custoOrigem && origem === 'nfe' && tipo === 'entrada' && documento) {
        try {
          const lanc = $app.findRecordById('lancamentos', documento)
          const vpk = num(lanc.get('valor_peso_kg'))
          const qtd = num(lanc.get('qtd'))
          const valor = Math.abs(num(lanc.get('valor')))
          // valor_peso_kg; senão valor ÷ a quantidade que ESTE movimento põe no estoque
          // (já dividida por parcela); senão valor ÷ qtd
          let cNota = 0
          if (vpk > 0) cNota = vpk
          else if (valor > 0 && Math.abs(quantidade) > 0) cNota = valor / Math.abs(quantidade)
          else if (qtd > 0 && valor > 0) cNota = valor / qtd
          if (cNota > 0) {
            custo = cNota
            custoOrigem = 'nota'
          }
        } catch (_) {
          // lançamento não encontrado: cai na régua vigente
        }
      }

      // 3. Régua vigente do item
      if (!custoOrigem && itemId) {
        try {
          if (itemTipo === 'produto') {
            const p = $app.findRecordById('produtos', itemId)
            const c = num(p.get('custo_medio'))
            if (c > 0) {
              custo = c
              custoOrigem = 'media_4m'
            }
          } else {
            const s = $app.findRecordById('skus', itemId)
            const c = num(s.get('custo'))
            if (c > 0) {
              custo = c
              custoOrigem = s.getBool('custo_fallback') ? 'ultima_compra' : 'media_4m'
            }
          }
        } catch (_) {
          // item não encontrado: sem custo
        }
      }

      if (!custoOrigem) {
        custo = 0
        custoOrigem = 'sem_custo'
      }

      custo = r4(custo)
      rec.set('custo_unitario', custo)
      rec.set('valor_total', Math.round(quantidade * custo * 100) / 100)
      rec.set('custo_origem', custoOrigem)
    }
  } catch (err) {
    console.error(LOG + ' falha ao carimbar custo (movimento segue sem custo):', err)
  }
  e.next()
}, 'movimentacoes_estoque')
