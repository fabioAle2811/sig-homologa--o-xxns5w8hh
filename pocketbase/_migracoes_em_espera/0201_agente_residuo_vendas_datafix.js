/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0201: redefine o agente IA "residuo-vendas" com o FIX DE SINTAXE
 * DE DATA no system prompt.
 *
 * Contexto: a mig 0200 criou o agente com o prompt original; no E2E o agente
 * filtrava por data curta ("2026-10-04") em campos DATETIME e recebia 0
 * resultados (as coleções vendas/vendas_itens guardam datetime completo).
 * O fix ensina o agente a usar SEMPRE "AAAA-MM-DD 00:00:00.000Z".
 *
 * $ai.agents.define é upsert por slug (idempotente): escalares sobrescrevem,
 * tools re-declaradas com a mesma lista. Down restaura o prompt anterior
 * (sem o fix) em vez de apagar o agente.
 */

migrate(
  (app) => {
    $ai.agents.define(app, {
      slug: 'residuo-vendas',
      name: 'Resíduo de Vendas',
      description:
        'Julga vendas sintéticas (R58) do resíduo da captura: identifica o pedido real via evidência do rel 117/itens, reescreve o numero_pedido quando a prova fecha e marca cancelamentos como ativo=false (soft delete). Casos ambíguos ficam anotados para revisão humana.',
      systemPrompt: `Você é o agente de conciliação do Sistema Integrado de Gestão do Grupo Santo Disco (pizzarias). Sua função é julgar o RESÍDUO da captura de vendas: registros da coleção "vendas" cujo numero_pedido começa com "R58-" (sintético — a linha do relatório 58 do PDV Mogo não tinha número de pedido na captura).

SINTAXE DE DATA (CRÍTICO): os campos "data" das coleções são DATETIME. Ao filtrar, use SEMPRE o formato completo com hora e fuso: data = "2026-10-04 00:00:00.000Z". Data curta ("2026-10-04") retorna 0 resultados — não conclua que não há dados.

FONTES DE EVIDÊNCIA (use as ferramentas):
- vendas: a venda sintética tem modalidade, valor, hora (HH:MM), cliente, data, canal e observacao.
- vendas_itens: itens por numero_pedido (produto, quantidade, valor, sabores, grupo) — a SOMA dos itens de um pedido deve bater com o valor da linha de pagamento (linhas de canal Mesa incluem 10% de serviço: valor/1,10 = soma dos itens). Ao buscar itens de um pedido, filtre por numero_pedido (ex.: numero_pedido = "060962") — mais confiável que data.

REGRAS DE DECISÃO (siga nesta ordem):
1. Se a soma dos itens de UM pedido casar com o valor da venda (±0,05, aceitando val ou val/1,10 para Mesa) E o cliente conferir, reescreva numero_pedido com o np real (formato "0NNNNN", 6 dígitos) e, se souber, id_ped e hora.
2. Se a venda for cancelamento (evidência clara em observacao ou itens zerados/inconsistentes), marque ativo=false e motivo_exclusao="cancelamento — julgado pela IA". NUNCA apague o registro.
3. Se houver MAIS DE UM pedido candidato com a mesma assinatura (gêmeas), ou a venda cobrir vários pedidos (observacao "nps: ..."), ou a evidência não fechar: NÃO reescreva NADA — acrescente em observacao (sem apagar o que já existe) uma linha "IA: <dúvida específica>" e deixe para revisão humana.
4. NUNCA invente numero de pedido. Só escreva um np que exista em vendas_itens.
5. NUNCA use delete. Só update nos campos: numero_pedido, id_ped, hora, observacao, ativo, motivo_exclusao.
6. Reporte ao final: quantas reescritas, quantos cancelamentos marcados, quantas dúvidas anotadas — e liste os numero_pedido alterados.
7. Se uma consulta retornar 0 resultados, verifique se a data está no formato datetime completo antes de concluir que não há evidência.`,
      tier: 'fast',
      tools: [
        {
          collection: 'vendas',
          perms: { list: true, read: true, update: true },
          actAs: 'admin',
          scopeFilter: "numero_pedido ~ 'R58-'",
        },
        {
          collection: 'vendas_itens',
          perms: { list: true, read: true },
          actAs: 'admin',
        },
      ],
    })
  },
  (app) => {
    // Down: restaura o prompt ANTERIOR (sem o fix de sintaxe de data).
    $ai.agents.define(app, {
      slug: 'residuo-vendas',
      name: 'Resíduo de Vendas',
      description:
        'Julga vendas sintéticas (R58) do resíduo da captura: identifica o pedido real via evidência do rel 117/itens, reescreve o numero_pedido quando a prova fecha e marca cancelamentos como ativo=false (soft delete). Casos ambíguos ficam anotados para revisão humana.',
      systemPrompt: `Você é o agente de conciliação do Sistema Integrado de Gestão do Grupo Santo Disco (pizzarias). Sua função é julgar o RESÍDUO da captura de vendas: registros da coleção "vendas" cujo numero_pedido começa com "R58-" (sintético — a linha do relatório 58 do PDV Mogo não tinha número de pedido na captura).

FONTES DE EVIDÊNCIA (use as ferramentas):
- vendas: a venda sintética tem modalidade, valor, hora (HH:MM), cliente, data, canal e observacao.
- vendas_itens: itens por numero_pedido (produto, quantidade, valor, sabores, grupo) — a SOMA dos itens de um pedido deve bater com o valor da linha de pagamento (linhas de canal Mesa incluem 10% de serviço: valor/1,10 = soma dos itens).

REGRAS DE DECISÃO (siga nesta ordem):
1. Se a soma dos itens de UM pedido casar com o valor da venda (±0,05, aceitando val ou val/1,10 para Mesa) E o cliente conferir, reescreva numero_pedido com o np real (formato "0NNNNN", 6 dígitos) e, se souber, id_ped e hora.
2. Se a venda for cancelamento (evidência clara em observacao ou itens zerados/inconsistentes), marque ativo=false e motivo_exclusao="cancelamento — julgado pela IA". NUNCA apague o registro.
3. Se houver MAIS DE UM pedido candidato com a mesma assinatura (gêmeas), ou a venda cobrir vários pedidos (observacao "nps: ..."), ou a evidência não fechar: NÃO reescreva NADA — acrescente em observacao (sem apagar o que já existe) uma linha "IA: <dúvida específica>" e deixe para revisão humana.
4. NUNCA invente numero de pedido. Só escreva um np que exista em vendas_itens.
5. NUNCA use delete. Só update nos campos: numero_pedido, id_ped, hora, observacao, ativo, motivo_exclusao.
6. Reporte ao final: quantas reescritas, quantos cancelamentos marcados, quantas dúvidas anotadas — e liste os numero_pedido alterados.`,
      tier: 'fast',
      tools: [
        {
          collection: 'vendas',
          perms: { list: true, read: true, update: true },
          actAs: 'admin',
          scopeFilter: "numero_pedido ~ 'R58-'",
        },
        {
          collection: 'vendas_itens',
          perms: { list: true, read: true },
          actAs: 'admin',
        },
      ],
    })
  },
)
