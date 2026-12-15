/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0387 (E5 do plano split nov/26): Caronte da regra
 * "Vendas: desconto iFood dividido por custeador".
 *
 * A regra Ativa yps3wehut8ulsfd (origem v0.0.1217–1219) descreve só a via
 * XLSX (ponte display_id_ifood). O desenho novo (decisão do Fábio 07/11,
 * plano do J Collins Musk executado pelo IK Brunel e auditado pelo Mulder):
 *
 *   1) SPLIT LOCAL: o split nasce na CAPTURA diária (montar_vendas →
 *      vendas_ingest), derivado de desconto + desconto_origem do Mogo
 *      (IFood → desconto_ifood; Estabelecimento → desconto_loja; sem origem →
 *      0/0 + anotação "IA: origem do desconto não identificada").
 *   2) REFINAMENTO: o XLSX do relatório de pedidos iFood sobrescreve o split
 *      local quando chega (descdiv = refinador; casamento display_id_ifood
 *      para out/26, valor+hora dia±5min+valor±0,02 quando não há display —
 *      chave provada pelo Mulder em 562/574 de out/26).
 *   3) ANTI-PISO: re-captura nunca reverte refinamento (split do payload só
 *      grava quando o registro está zerado — guard no ponto de gravação).
 *   4) DEDUÇÃO: o consolidador soma o split na 2101104 e EXCLUI as linhas
 *      Desconto cujo np já tem split (guard splitNps — sem dupla contagem).
 *
 * Padrão Caronte: REVOGA a antiga (status → Revogada) e CRIA a nova citando
 * a linhagem. Idempotente por (modulo, titulo). DOWN restaura a antiga.
 */

migrate(
  (app) => {
    const LOG_PREFIX = '[caronte_split]'

    const REGRA_NOVA = {
      modulo: 'Vendas',
      titulo: 'Vendas: desconto iFood dividido por custeador — split local na captura, XLSX refina',
      regra:
        'DADO um pedido com desconto na coleção vendas (desconto > 0), QUANDO a captura diária monta a venda, ENTÃO o split desconto_ifood/desconto_loja nasce derivado de desconto_origem do Mogo (IFood → desconto_ifood = desconto; Estabelecimento → desconto_loja = desconto; sem origem → 0/0 com anotação "IA: origem do desconto não identificada" — nunca inventa custeio); QUANDO o XLSX do relatório de pedidos iFood chega (descdiv), ENTÃO ele REFINA o split local com o custeio CERTO (casamento display_id_ifood para out/26; valor+hora dia±5min+valor±0,02 quando não há display) e sobrescreve o local; QUANDO o dia é re-capturado, ENTÃO o split local NUNCA reverte um refinamento do XLSX (guard anti-piso: só grava sobre split zerado); QUANDO o consolidador consolida o dia, ENTÃO a dedução 2101104 = split (ifood+loja) + linhas Desconto não-iFood cujo np NÃO tem split (guard splitNps — sem dupla contagem); Mogo atribui a origem pelo CANAL e erra o custeio em ~6% dos pares — o XLSX iFood é o adulto na sala.',
      status: 'Ativa',
      origem: 'v0.0.1704 — revisão Caronte da regra yps3wehut8ulsfd (plano split nov/26, E5)',
      filial: '',
    }

    const REGRA_ANTIGA = {
      modulo: 'Vendas',
      titulo: 'Vendas: desconto iFood dividido por custeador (desconto_ifood/desconto_loja)',
    }

    const buscar = (t) => {
      try {
        return app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
          m: REGRA_NOVA.modulo,
          t: t,
        })
      } catch (_) {
        return null
      }
    }

    // 1. Revoga a antiga (nunca delete — Caronte)
    const antiga = buscar(REGRA_ANTIGA.titulo)
    if (antiga && antiga.getString('status') === 'Ativa') {
      antiga.set('status', 'Revogada')
      app.save(antiga)
      console.log(LOG_PREFIX + ' regra antiga REVOGADA: id=' + antiga.id)
    } else {
      console.log(LOG_PREFIX + ' regra antiga não encontrada ou já revogada')
    }

    // 2. Cria a nova (idempotente)
    let nova = buscar(REGRA_NOVA.titulo)
    if (nova) {
      nova.set('regra', REGRA_NOVA.regra)
      nova.set('status', REGRA_NOVA.status)
      nova.set('origem', REGRA_NOVA.origem)
      app.save(nova)
      console.log(LOG_PREFIX + ' regra nova atualizada: id=' + nova.id)
    } else {
      const col = app.findCollectionByNameOrId('regras_negocio')
      const rec = new Record(col)
      rec.set('modulo', REGRA_NOVA.modulo)
      rec.set('titulo', REGRA_NOVA.titulo)
      rec.set('regra', REGRA_NOVA.regra)
      rec.set('status', REGRA_NOVA.status)
      rec.set('origem', REGRA_NOVA.origem)
      rec.set('filial', REGRA_NOVA.filial)
      app.save(rec)
      console.log(LOG_PREFIX + ' regra nova CRIADA: id=' + rec.id)
    }

    // 3. Verificação
    const conf = buscar(REGRA_NOVA.titulo)
    if (!conf || conf.getString('status') !== 'Ativa') {
      throw new Error(LOG_PREFIX + ' Falha crítica: regra nova não encontrada/Ativa')
    }
    console.log(LOG_PREFIX + ' migração concluída')
  },
  (app) => {
    // DOWN: remove a nova e restaura a antiga como Ativa
    try {
      const nova = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
        m: 'Vendas',
        t: 'Vendas: desconto iFood dividido por custeador — split local na captura, XLSX refina',
      })
      if (nova) app.delete(nova)
      const antiga = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:m} && titulo = {:t}',
        {
          m: 'Vendas',
          t: 'Vendas: desconto iFood dividido por custeador (desconto_ifood/desconto_loja)',
        },
      )
      if (antiga) {
        antiga.set('status', 'Ativa')
        app.save(antiga)
      }
    } catch (_) {}
  },
)
