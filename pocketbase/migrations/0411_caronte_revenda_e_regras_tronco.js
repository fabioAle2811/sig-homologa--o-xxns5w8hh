/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0411 — CARONTE da "Migração Revenda: produtos viram skus"
 *                + as 2 regras do Tronco.
 *
 * ============================================================================
 * POR QUE ESTA MIGRAÇÃO EXISTE
 * ============================================================================
 * A regra "Migração Revenda: produtos viram skus" (Ativa, origem v0.0.1174,
 * módulo Lancamentos) diz, literalmente:
 *
 *   "DADO um produto com tipo Revenda na base, QUANDO o endpoint de migração
 *    roda, ENTÃO seu sku gêmeo é reativado ou criado, lançamentos e espelhos
 *    do plano de contas são reapontados para o sku, o produto original é
 *    apenas desativado (nunca deletado)."
 *
 * Isso é o caminho INVERSO da Regra do Tronco. Decisão do Fábio (11/11):
 * "R2 — item de REVENDA é PRODUTO, não SKU." E, sobre esta regra:
 * "foi minha briga nas duas últimas semanas, perdendo tempo! Vamos derrubar isso!"
 *
 * O guard `plano_tronco_guard.js` (v0.0.1810) já IMPEDE o efeito: o B1/B2
 * rejeitam dois itens vivos com o mesmo código. Mas a regra continuava ATIVA,
 * ou seja, o sistema tinha uma lei que manda fazer o que o código proíbe.
 * Caronte resolve a contradição na fonte da verdade (Hades).
 *
 * ============================================================================
 * PADRÃO CARONTE (o da casa — mig 0387)
 * ============================================================================
 *   REVOGA a antiga (status -> 'Revogada'; NUNCA delete) e
 *   CRIA a nova citando a linhagem no campo `origem`.
 *   Idempotente por (modulo, titulo). DOWN restaura a antiga.
 *
 * ============================================================================
 * A CONTRAPROVA TÉCNICA DA NOVA REGRA
 * ============================================================================
 * A nova regra não é promessa de futuro: ela descreve o que JÁ roda.
 *   - `plano_tronco_guard.js` B1/B2/B3/B4 (v0.0.1810, provado E2E em 11/11)
 *   - migração 0408 (enum `produto_revenda`)
 *   - migração 0409 (campos de transporte de revenda)
 * Um produto `tipo=Revenda` permanece produto, recebe comportamento
 * `produto_revenda`, e SKU gêmeo eventual é desativado com o saldo migrado
 * por movimentação — nunca por `set('estoque_atual')`, que o Gate do Hades
 * rejeita (regra do saldo resultante).
 */

migrate(
  (app) => {
    var LOG = '[caronte_tronco]'

    // ------------------------------------------------------------------
    // 1) A REGRA QUE MORRE
    // ------------------------------------------------------------------
    var ANTIGA_MODULO = 'Lancamentos'
    var ANTIGA_TITULO = 'Migração Revenda: produtos viram skus'

    // ------------------------------------------------------------------
    // 2) A REGRA QUE NASCE NO LUGAR
    // ------------------------------------------------------------------
    var NOVA_REVENDA = {
      modulo: 'Lancamentos',
      titulo: 'Revenda é PRODUTO, não SKU',
      regra:
        'DADO um produto com tipo Revenda na base, QUANDO o sistema avalia seu item, ENTÃO ele PERMANECE produto (nunca vira SKU): recebe comportamento_item = produto_revenda na conta N4 de mesmo código, com galho produto, destinado_venda = true, participa_ft = true, controla_estoque = true e apura_custo_medio = true; QUANDO existir SKU gêmeo do mesmo código, ENTÃO o SKU é desativado e o saldo migra por MOVIMENTAÇÃO de estoque (tipo ajuste, origem inventario, com saldo_resultante gravado) — nunca por escrita direta em estoque_atual; QUANDO a conta já tiver os dois itens vivos, ENTÃO o guard rejeita com 400 e exige que o vínculo seja resolvido antes; a simetria é estrita — o código do item é o código da conta, e um código nunca tem dois itens vivos. Revenda é comprado para vender e PODE ter ficha técnica, mas normalmente não tem: isso o distingue de produto produzido, não o transforma em insumo.',
      status: 'Ativa',
      origem:
        'v0.0.1811 — Caronte da regra "Migração Revenda: produtos viram skus" (v0.0.1174). Decisão do Fábio 11/11/2026. Sustentada por plano_tronco_guard.js (v0.0.1810) + mig 0408 (enum produto_revenda) + mig 0409.',
      filial: '',
    }

    // ------------------------------------------------------------------
    // 3) AS DUAS REGRAS DO TRONCO
    // ------------------------------------------------------------------
    var TRONCO_CRIA = {
      modulo: 'Plano de Contas',
      titulo: 'Tronco: só o Plano cria item, e o código do item é o código da conta',
      regra:
        'DADO que se quer criar um item (insumo ou produto), QUANDO a criação acontece, ENTÃO ela parte SEMPRE do Plano Gerencial de Contas: a conta N4 Analítica é criada com comportamento_item, e o item nasce com o MESMO código da conta (simetria estrita — R3), vinculado ao N3 pai; Insumos e Produtos apenas GERENCIAM o que o Plano criou, nunca criam; QUANDO um item é criado por fora (POST direto em skus ou produtos), ENTÃO o servidor exige que exista conta N4 ativa de mesmo código com comportamento compatível e rejeita com 400 caso contrário — não existe item órfão do Plano; QUANDO a conta é criada, ENTÃO o par conta+item nasce junto: o guard valida tudo antes de persistir a conta e cria o item logo depois dela; QUANDO algo falhar no meio, ENTÃO a rota POST /backend/v1/plano/garantir-itens reconcilia por CÓDIGO (nunca por nome) e é idempotente — a segunda execução devolve zero criados; as rotas antigas que inventavam código (promover_conta_insumo, migrar_revenda, migrate_skus_to_produtos) são desligadas, porque código inventado rompe a simetria e a rastreabilidade.',
      status: 'Ativa',
      origem:
        'v0.0.1811 — Regra do Tronco, decisão do Fábio 11/11/2026. Implementada em plano_tronco_guard.js (B1-B4) + rota /plano/garantir-itens.',
      filial: '',
    }

    var TRONCO_MATRIZ = {
      modulo: 'Plano de Contas',
      titulo: 'Tronco: a matriz de comportamento governa o item e os indicadores da conta',
      regra:
        'DADO uma conta N4 Analítica com comportamento_item preenchido, QUANDO ela é criada ou alterada, ENTÃO o servidor NORMALIZA (não rejeita) o galho e os indicadores pela matriz: insumo_estoque → galho insumo, controla_estoque e apura_custo_medio true, destinado_venda false, aceita lançamento de compra; produto_venda e produto_preparado → galho produto, tipo Producao, participa_ft true, controla_estoque false, NÃO recebe lançamento (o custo vem da ficha técnica); produto_revenda → galho produto, tipo Revenda, controla_estoque, apura_custo_medio, participa_ft e destinado_venda true, aceita lançamento de compra; sem_item → galho conta_contabil, nenhum indicador de item, segue a natureza contábil e NÃO cria item; o campo editável é só apura_custo_medio em produto_venda/preparado e participa_ft em insumo — todo o resto é governado; QUANDO se tenta TROCAR a espécie de uma conta que já tem item vivo (insumo↔produto), ENTÃO o servidor REJEITA com 400, porque um item não vira outro e isso geraria órfão; QUANDO o comportamento vira sem_item numa conta com item vivo, ENTÃO o item é PRESERVADO e apenas o comportamento é limpo (downgrade seguro); e habilitar lançamento em conta de item segue a mesma matriz, de modo que nenhuma conta N1 ou N2 recebe lançamento direto.',
      status: 'Ativa',
      origem:
        'v0.0.1811 — Regra do Tronco, Matriz A (item) + Matriz B (conta), decisão do Fábio 11/11/2026. Provada sobre 12.001 lançamentos: insumo recebe (60), produto não recebe (0).',
      filial: '',
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------
    function acharRegra(modulo, titulo) {
      try {
        return app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
          m: modulo,
          t: titulo,
        })
      } catch (_) {
        return null
      }
    }

    function garantirRegra(def) {
      var existente = acharRegra(def.modulo, def.titulo)
      if (existente) {
        existente.set('regra', def.regra)
        existente.set('status', def.status)
        existente.set('origem', def.origem)
        app.save(existente)
        console.log(LOG + ' regra atualizada: ' + def.titulo + ' id=' + existente.id)
        return existente.id
      }
      var col = app.findCollectionByNameOrId('regras_negocio')
      var rec = new Record(col)
      rec.set('modulo', def.modulo)
      rec.set('titulo', def.titulo)
      rec.set('regra', def.regra)
      rec.set('status', def.status)
      rec.set('origem', def.origem)
      rec.set('filial', def.filial)
      app.save(rec)
      console.log(LOG + ' regra CRIADA: ' + def.titulo + ' id=' + rec.id)
      return rec.id
    }

    // ------------------------------------------------------------------
    // EXECUÇÃO
    // ------------------------------------------------------------------

    // 1) Caronte: revoga a antiga
    var antiga = acharRegra(ANTIGA_MODULO, ANTIGA_TITULO)
    if (!antiga) {
      // tenta achar sem módulo (defensivo: a base pode ter variado)
      try {
        antiga = app.findFirstRecordByFilter('regras_negocio', 'titulo = {:t}', {
          t: ANTIGA_TITULO,
        })
      } catch (_) {
        antiga = null
      }
    }

    if (antiga) {
      var statusAntes = String(antiga.getString('status') || '')
      if (statusAntes === 'Revogada') {
        console.log(LOG + ' regra antiga já estava Revogada — no-op id=' + antiga.id)
      } else {
        antiga.set('status', 'Revogada')
        antiga.set(
          'origem',
          String(antiga.getString('origem') || '') +
            ' | REVOGADA em 11/11/2026 pela mig 0411 (Caronte): revenda é produto, não SKU. Ver plano_tronco_guard.js v0.0.1810.',
        )
        app.save(antiga)
        console.log(
          LOG + ' REGRA ANTIGA REVOGADA: id=' + antiga.id + ' (era "' + statusAntes + '")',
        )
      }
    } else {
      console.log(LOG + ' AVISO: regra antiga "' + ANTIGA_TITULO + '" não encontrada')
    }

    // 2) Cria a substituta
    var idNovaRevenda = garantirRegra(NOVA_REVENDA)

    // 3) As duas regras do Tronco
    var idTroncoCria = garantirRegra(TRONCO_CRIA)
    var idTroncoMatriz = garantirRegra(TRONCO_MATRIZ)

    // 4) Verificação — a migração não termina se o estado não for o pretendido
    var confAntiga = acharRegra(ANTIGA_MODULO, ANTIGA_TITULO)
    if (confAntiga && String(confAntiga.getString('status') || '') === 'Ativa') {
      throw new Error(LOG + ' FALHA CRÍTICA: a regra antiga continua ATIVA')
    }

    var confNova = acharRegra(NOVA_REVENDA.modulo, NOVA_REVENDA.titulo)
    var confCria = acharRegra(TRONCO_CRIA.modulo, TRONCO_CRIA.titulo)
    var confMatriz = acharRegra(TRONCO_MATRIZ.modulo, TRONCO_MATRIZ.titulo)

    if (!confNova || String(confNova.getString('status') || '') !== 'Ativa') {
      throw new Error(LOG + ' FALHA CRÍTICA: regra "Revenda é PRODUTO" não está Ativa')
    }
    if (!confCria || String(confCria.getString('status') || '') !== 'Ativa') {
      throw new Error(LOG + ' FALHA CRÍTICA: regra "só o Plano cria item" não está Ativa')
    }
    if (!confMatriz || String(confMatriz.getString('status') || '') !== 'Ativa') {
      throw new Error(LOG + ' FALHA CRÍTICA: regra "matriz de comportamento" não está Ativa')
    }

    console.log(
      LOG +
        ' CONCLUIDO: antiga=Revogada | novas Ativas: ' +
        idNovaRevenda +
        ', ' +
        idTroncoCria +
        ', ' +
        idTroncoMatriz,
    )
  },
  (app) => {
    // DOWN: remove as 3 novas e devolve a antiga como Ativa.
    var LOG = '[caronte_tronco] down'
    var titulosNovos = [
      'Revenda é PRODUTO, não SKU',
      'Tronco: só o Plano cria item, e o código do item é o código da conta',
      'Tronco: a matriz de comportamento governa o item e os indicadores da conta',
    ]
    for (var i = 0; i < titulosNovos.length; i++) {
      try {
        var r = app.findFirstRecordByFilter('regras_negocio', 'titulo = {:t}', {
          t: titulosNovos[i],
        })
        if (r) {
          app.delete(r)
        }
      } catch (_) {}
    }
    try {
      var antiga = app.findFirstRecordByFilter('regras_negocio', 'titulo = {:t}', {
        t: 'Migração Revenda: produtos viram skus',
      })
      if (antiga) {
        antiga.set('status', 'Ativa')
        app.save(antiga)
      }
    } catch (_) {}
    console.log(LOG + ' antiga restaurada como Ativa, novas removidas')
  },
)
