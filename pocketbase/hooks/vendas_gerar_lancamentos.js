// Server-side route: POST /backend/v1/vendas/gerar-lancamentos
// *** APOSENTADA (Fábio, 11/10 — Opção C) ***
//
//   "Vendas = DRE e Bancos para conciliação. Lançamentos apenas Débitos e
//    Créditos (exceto Vendas). As contas Banco abastecem: Conciliados e
//    Lançamentos (exceto transferências e Vendas)."
//
// O lançamento intermediário "Liquidação <adquirente>" foi REMOVIDO da teia:
// a conciliação bancária passa a ser RECEBÍVEL × MOVIMENTO DE EXTRATO direto
// (hook conciliar_recebivel.js), sem lançamento de vendas no diário.
// Esta rota responde 410 com o desenho novo (nenhum lote novo é criado).
routerAdd('POST', '/backend/v1/vendas/gerar-lancamentos', (e) => {
  return e.json(410, {
    error: 'Rota aposentada (Opção C — modelo contábil do Fábio, 11/10)',
    modelo: {
      vendas: 'DRE — receita bruta por modalidade + taxas (consolidador)',
      banco: 'Conciliação direta recebível × movimento de extrato (sem lançamento de vendas)',
      lancamentos: 'Apenas débitos/créditos operacionais (folha, contas, transferências)',
    },
    substituto: 'POST /backend/v1/conciliar-recebivel (auto + manual)',
  })
})
