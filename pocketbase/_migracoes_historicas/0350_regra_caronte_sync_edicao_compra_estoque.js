/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0350: Regra Caronte — "Edição de compra validada sincroniza o movimento de estoque".
 *
 * DADO um lançamento de compra validado (validado = true) vinculado a sku ou produto,
 * QUANDO o lançamento é editado (item, qtd, peso_total, data ou filial) com validado permanecendo true,
 * ENTÃO o movimento de estoque correspondente (origem nfe, documento = id do lançamento) é sincronizado
 * por delete + recreate — o saldo do item é ajustado pelos hooks after-delete/after-create do próprio
 * movimento (reverte no item antigo, aplica no novo); se o movimento não existia (ex.: filial não
 * mapeada na validação original), a edição o cria (cura).
 *
 * Implementação: hook onRecordAfterUpdateSuccess em lancamentos_custo_movel.js (v0.0.1610, 02/11/2026),
 * bloco "FIX 02/11" dentro da ETAPA TRANSIÇÕES DE ESTOQUE. A regra de quantidade permanece
 * peso_total > 0 ? peso_total : (qtd > 0 ? qtd : 1) — regra "Estoque por Peso" (0263).
 *
 * Revisão Caronte da regra "Estoque por Peso: quantidade vem do Peso do lançamento" (0263):
 * complementa o ciclo de vida do movimento — nascimento (❌→✅), sincronização (edição) e morte (✅→❌).
 */

migrate(
  (app) => {
    const regrasCol = app.findCollectionByNameOrId('regras_negocio')
    const moduloRegra = 'Estoque'
    const tituloRegra = 'Edição de compra validada sincroniza o movimento de estoque'
    const textoRegra =
      'DADO um lançamento de compra validado (validado = true) vinculado a sku ou produto, QUANDO o lançamento é editado (item, qtd, peso_total, data ou filial) com validado permanecendo true, ENTÃO o movimento de estoque correspondente (origem nfe, documento = id do lançamento) é sincronizado por delete + recreate, com o saldo do item ajustado pelos hooks after-delete/after-create do próprio movimento (reverte no item antigo, aplica no novo); se o movimento não existia, a edição o cria; a quantidade segue a regra peso_total > 0 ? peso_total : (qtd > 0 ? qtd : 1).'
    const versaoOrigem = 'v0.0.1610'

    let existing = null
    try {
      existing = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
        m: moduloRegra,
        t: tituloRegra,
      })
    } catch (_) {
      existing = null
    }

    if (existing) {
      existing.set('modulo', moduloRegra)
      existing.set('titulo', tituloRegra)
      existing.set('regra', textoRegra)
      existing.set('status', 'Ativa')
      existing.set('origem', versaoOrigem)
      existing.set('filial', '')
      app.save(existing)
      console.log('[0350] Regra Caronte atualizada: ' + existing.id)
    } else {
      const record = new Record(regrasCol, {
        modulo: moduloRegra,
        titulo: tituloRegra,
        regra: textoRegra,
        status: 'Ativa',
        origem: versaoOrigem,
        filial: '',
      })
      app.save(record)
      console.log('[0350] Regra Caronte inserida: ' + record.id)
    }
  },
  (app) => {
    try {
      const record = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = "Estoque" && titulo = "Edição de compra validada sincroniza o movimento de estoque"',
      )
      if (record) app.delete(record)
    } catch (_) {}
  },
)
