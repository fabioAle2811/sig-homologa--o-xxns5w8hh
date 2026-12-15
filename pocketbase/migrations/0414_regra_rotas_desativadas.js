/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0414 — E9: fecha as 4 rotas que inventavam código (Regra do Tronco).
 *
 * ============================================================================
 * O QUE ESTA MIGRAÇÃO FAZ
 * ============================================================================
 * Registra no Hades a regra que descreve o desligamento, para que a trava não
 * seja um "early-return" sem lei — o padrão da casa é: o Hades descreve o que
 * o código faz, e o código faz o que o Hades descreve.
 *
 * As 4 rotas já receberam `return e.json(410, ...)` no início do handler (os
 * arquivos NÃO foram deletados). O que faltava era a lei.
 *
 * ============================================================================
 * AS 4 ROTAS E O DEFEITO DE CADA UMA
 * ============================================================================
 *   promover_conta_insumo   POST /backend/v1/promover-conta-insumo
 *     Cria SKU com código INVENTADO (max+1 na faixa do grupo). RODOU 15 VEZES:
 *     15 SKUs com `plano_conta_pai` apontando para N4 — impressão digital
 *     exclusiva dela. Viola R3 e R1.
 *
 *   migrar_revenda          POST /backend/v1/migrar-revenda
 *     Código-fonte dos 9 duplicados: produto Revenda → SKU gêmeo, produto
 *     desativado. Caminho inverso de R2. A regra que a mandava rodar foi
 *     REVOGADA pela mig 0411 (Caronte).
 *
 *   migrate_skus_to_produtos POST /backend/v1/migrate-skus-to-produtos
 *     One-time e RE-EXECUTÁVEL. Cria produto a partir do SKU e faz
 *     `sku.ativo=false`. Origem dos 156 produtos fantasma com
 *     `preco_venda = 0.01` — valor que SÓ ela grava (literal no código).
 *
 *   backfill_espelhos       POST /backend/v1/backfill-espelhos
 *     Inventa código de conta (`getNextCodigo` = max+1 sob o N3) e cria N4
 *     cujo código não é o código do item. Viola R3 e R4.
 *
 * ============================================================================
 * VERIFICADO ANTES DE DESLIGAR (11/11/2026)
 * ============================================================================
 *   - Nenhuma das 4 é chamada pelo front: conferido em Cadastros.tsx (241 KB),
 *     InsumoEditor.tsx (113 KB), PlanoContas.tsx, src/services/*.ts — 0
 *     ocorrências das strings das rotas.
 *   - O substituto existe e está no ar: POST /backend/v1/plano/garantir-itens
 *     (idempotente, reconcilia por CÓDIGO, dry_run por padrão).
 *   - O relatório de "ordem != codigo": medido, são 179 contas (N1 11, N2 21,
 *     N3 108 manuais com ordem de exibição, N4 39) — não é espelho quebrado.
 *
 * ROLLBACK: status → Inativa. Os arquivos continuam no repositório e voltam a
 * responder se o early-return for removido.
 */

migrate(
  (app) => {
    var LOG = '[mig 0414_regra_rotas_desativadas]'

    var REGRA = {
      modulo: 'Plano de Contas',
      titulo: 'Tronco: as rotas que inventavam código estão desativadas (410)',
      regra:
        'DADO que se quer criar ou religar um item ao Plano Gerencial de Contas, QUANDO a operação acontece, ENTÃO ela usa somente o caminho do Tronco: a conta N4 é criada no Plano e o item nasce com o MESMO código da conta, ou a rota idempotente POST /backend/v1/plano/garantir-itens religa o vínculo por CÓDIGO; as quatro rotas antigas respondem 410 e não executam nada, porque cada uma inventava código ou invertia a espécie do item: (1) promover-conta-insumo criava SKU com código sequencial max+1 dentro da faixa do grupo, violando a simetria estrita e tendo rodado 15 vezes; (2) migrar-revenda transformava produto Revenda em SKU gêmeo e desativava o produto, caminho inverso da regra "Revenda é PRODUTO, não SKU" que a revogou; (3) migrate-skus-to-produtos era uma migração one-time re-executável que criava produto a partir do SKU e desativava o SKU, deixando 156 produtos fantasma com preço de venda 0,01; (4) backfill-espelhos inventava código de conta (max+1 sob o N3) e criava conta N4 cujo código não era o código do item; nenhuma delas é chamada pela tela do sistema, e religar vínculo é sempre por código, nunca por nome nem por sequência inventada.',
      status: 'Ativa',
      origem:
        'v0.0.1815 — E9 da Regra do Tronco, decisão do Fábio 11/11/2026. Rotas desativadas com early-return 410; substituto POST /backend/v1/plano/garantir-itens (E5).',
      filial: '',
    }

    var existente = null
    try {
      existente = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
        m: REGRA.modulo,
        t: REGRA.titulo,
      })
    } catch (_) {
      existente = null
    }

    if (existente) {
      existente.set('regra', REGRA.regra)
      existente.set('status', REGRA.status)
      existente.set('origem', REGRA.origem)
      app.save(existente)
      console.log(LOG + ' regra atualizada id=' + existente.id)
    } else {
      var col = app.findCollectionByNameOrId('regras_negocio')
      var rec = new Record(col)
      rec.set('modulo', REGRA.modulo)
      rec.set('titulo', REGRA.titulo)
      rec.set('regra', REGRA.regra)
      rec.set('status', REGRA.status)
      rec.set('origem', REGRA.origem)
      rec.set('filial', REGRA.filial)
      app.save(rec)
      console.log(LOG + ' regra CRIADA id=' + rec.id)
    }

    // verificação
    var conf = null
    try {
      conf = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
        m: REGRA.modulo,
        t: REGRA.titulo,
      })
    } catch (_) {
      conf = null
    }
    if (!conf || String(conf.getString('status') || '') !== 'Ativa') {
      throw new Error(LOG + ' FALHA: a regra não ficou Ativa')
    }
    console.log(LOG + ' CONCLUIDO — rota desativada agora tem lei no Hades')
  },
  (app) => {
    try {
      var r = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
        m: 'Plano de Contas',
        t: 'Tronco: as rotas que inventavam código estão desativadas (410)',
      })
      if (r) r.set('status', 'Inativa')
      app.save(r)
    } catch (_) {}
    console.log('[mig 0414_regra_rotas_desativadas] down: regra Inativa')
  },
)
