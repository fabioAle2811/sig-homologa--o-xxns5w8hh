/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0205: coleção `modalidades_pgto` — de-para de modalidades.
 *
 * Espelho do "Registro de Modalidades" do F360 (print 10/10): o TEXTO da
 * modalidade que o PDV (Mogo) manda carrega a ROTA de tratamento e as contas
 * do plano. Fonte de verdade para: capturador (rotula venda), matcher (sabe
 * o que pode casar com recebível), saída do match (gera lançamento líquido
 * na conta corrente do adquirente) e consolidador DRE (receita bruta +
 * apropriação de taxa na N3).
 *
 * REGRAS (Fábio, 2026-10-10):
 *  - contas sempre N3 (N2 é totalizador; plano ÚNICO p/ todas as filiais —
 *    filial é dimensão do lançamento, não do código);
 *  - rota: cartoes (vai pro box, casar c/ recebível) | lancamento_direto
 *    (Assinada/Fiada/Fiada1/Outras → lançamento próprio) | extrato
 *    (PIX → casa direto c/ extrato) | caixa (Dinheiro → caixa da loja);
 *  - iFood NÃO tem taxa de serviço (10% facultativo é só Mesa/Comanda);
 *  - "Desconto" (linha do rel 58) não é venda — não tem registro aqui.
 *
 * Campos:
 *  - nome            : nome da modalidade no SIGGSD (ex "Crédito à Vista")
 *  - textos_pdv      : lista de textos exatos que o Mogo manda (de-para)
 *  - rota            : cartoes | lancamento_direto | extrato | caixa
 *  - conta_receita   : N3 de receita (1000xxx) — código
 *  - conta_taxa      : N3 de taxa (2101xxx) — código (vazio se não tem taxa)
 *  - conta_liquidacao: contas_pagamento (relation) onde o líquido cai
 *                      (cartoes: conta corrente do adquirente; iFood: virtual)
 *  - ativo
 *
 * Down: apaga a coleção.
 */

migrate(
  (app) => {
    const contas = app.findCollectionByNameOrId('contas_pagamento')

    // SINTAXE DE OBJETO PLANO (guia PB 0.36: construtores new TextField{}
    // dentro de new Collection derrubam o array fields SILENCIOSAMENTE)
    const col = new Collection({
      name: 'modalidades_pgto',
      type: 'base',
      listRule: '',
      viewRule: '',
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'nome', type: 'text', required: true, max: 80 },
        { name: 'textos_pdv', type: 'json', maxSize: 2000 },
        {
          name: 'rota',
          type: 'select',
          required: true,
          values: ['cartoes', 'lancamento_direto', 'extrato', 'caixa'],
          maxSelect: 1,
        },
        { name: 'conta_receita', type: 'text', max: 12 },
        { name: 'conta_taxa', type: 'text', max: 12 },
        {
          name: 'conta_liquidacao',
          type: 'relation',
          collectionId: contas.id,
          maxSelect: 1,
        },
        { name: 'ativo', type: 'bool' },
      ],
    })

    app.save(col)

    // recarrega do banco: o Record(col) dos seeds precisa dos campos FINALIZADOS
    const colViva = app.findCollectionByNameOrId('modalidades_pgto')

    // ---- seeds (de-para fechado c/ Fábio, 10/10) ----
    const seeds = [
      // ROTA CARTÕES (box de conciliação — casa c/ recebível F360)
      {
        nome: 'Crédito à Vista',
        textos: ['Crédito à Vista', 'Cartão Crédito - Getnet', 'Cartão Crédito', 'Crédito'],
        rota: 'cartoes',
        rec: '1000005',
        taxa: '2101107',
        liq: 'repiw0hhx9akas8',
      },
      {
        nome: 'Débito',
        textos: ['Débito', 'Cartão Débito - Getnet', 'Cartão Débito', 'Debito'],
        rota: 'cartoes',
        rec: '1000004',
        taxa: '2101108',
        liq: 'repiw0hhx9akas8',
      },
      {
        nome: 'Vouchers',
        textos: [
          'Voucher',
          'Ticket Alimentação',
          'Vale Refeição',
          'Alelo',
          'VR',
          'Sodexo',
          'Pluxee',
        ],
        rota: 'cartoes',
        rec: '1000007',
        taxa: '2101109',
        liq: 'repiw0hhx9akas8',
      },
      {
        nome: 'iFood',
        textos: ['IFood Online'],
        rota: 'cartoes',
        rec: '1000012',
        taxa: '2101110',
        liq: 'kat3l6jo1ja0dff',
      },
      // ROTA EXTRATO (contraparte = extrato, sem recebível)
      {
        nome: 'PIX',
        textos: ['PIX', 'Pix'],
        rota: 'extrato',
        rec: '1000003',
        taxa: '',
        liq: 'repiw0hhx9akas8',
      },
      // ROTA CAIXA (contraparte = caixa da loja)
      {
        nome: 'Dinheiro',
        textos: ['Dinheiro', 'Din'],
        rota: 'caixa',
        rec: '1000002',
        taxa: '',
        liq: '',
      },
      // ROTA LANÇAMENTO DIRETO (sem box — lançamento próprio)
      {
        nome: 'Assinada',
        textos: ['Assinada'],
        rota: 'lancamento_direto',
        rec: '1000010',
        taxa: '',
        liq: '',
      },
      {
        nome: 'Venda Fiada',
        textos: ['Venda Fiada', 'Fiado'],
        rota: 'lancamento_direto',
        rec: '1000010',
        taxa: '',
        liq: '',
      },
      {
        nome: 'Venda Fiada1',
        textos: ['Venda Fiada1', 'Fiada1'],
        rota: 'lancamento_direto',
        rec: '1000010',
        taxa: '',
        liq: '',
      },
    ]
    for (const s of seeds) {
      const rec = new Record(colViva)
      rec.set('nome', s.nome)
      rec.set('textos_pdv', s.textos)
      rec.set('rota', s.rota)
      rec.set('conta_receita', s.rec)
      rec.set('conta_taxa', s.taxa)
      if (s.liq) rec.set('conta_liquidacao', s.liq)
      rec.set('ativo', true)
      app.save(rec)
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('modalidades_pgto')
    app.delete(col)
  },
)
