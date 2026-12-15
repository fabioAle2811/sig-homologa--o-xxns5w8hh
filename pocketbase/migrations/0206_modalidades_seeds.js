/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0206: campos + seeds na coleção `modalidades_pgto`.
 *
 * A 0205 foi parcialmente aplicada na build 0.0.874 (coleção criada VAZIA —
 * sem campos — antes do erro do RelationField) e ficou marcada como aplicada.
 * Esta migração completa o que falta de forma IDEMPOTENTE: só adiciona campo
 * que não existe, e só grava seed se a tabela estiver vazia.
 *
 * Ver 0205 para o desenho completo (de-para de modalidades, regras do Fábio
 * de 10/10: contas N3, plano único, iFood sem taxa de serviço).
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('modalidades_pgto')

    // SINTAXE DE OBJETO PLANO p/ col.fields.add (guia: construtores new
    // TextField{} dentro de Collection derrubam o array fields SILENCIOSAMENTE;
    // e "never change a relation's collectionId" — como o campo não existe,
    // add é seguro)
    const campos = [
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
        collectionId: app.findCollectionByNameOrId('contas_pagamento').id,
        maxSelect: 1,
      },
      { name: 'ativo', type: 'bool' },
    ]
    for (const f of campos) {
      try {
        col.fields.getByName(f.name)
      } catch (_) {
        col.fields.add(f)
      }
    }

    app.save(col)

    // ---- seeds idempotentes ----
    const colViva = app.findCollectionByNameOrId('modalidades_pgto')
    const existentes = app.findRecordsByFilter('modalidades_pgto', '', '', 1, 0)
    if (existentes.length > 0) return // já tem seeds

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
    // down: remove campos (a coleção em si fica — criada pela 0205)
    const col = app.findCollectionByNameOrId('modalidades_pgto')
    for (const nome of [
      'textos_pdv',
      'rota',
      'conta_receita',
      'conta_taxa',
      'conta_liquidacao',
      'ativo',
      'nome',
    ]) {
      try {
        col.fields.removeByName(nome)
      } catch (_) {}
    }
    app.save(col)
  },
)
