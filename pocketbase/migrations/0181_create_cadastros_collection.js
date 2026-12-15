/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0181: Create collection "cadastros"
 *
 * Base collection to serve as reference database for Vendas form fields:
 * - Tipo de Operacao (tipo: "tipo_operacao")
 * - Modalidade (tipo: "modalidade")
 * - Bandeira (tipo: "bandeira")
 *
 * Fields:
 * - tipo: select, required, values: ['tipo_operacao', 'modalidade', 'bandeira'], maxSelect: 1
 * - nome: text, required
 * - ativo: bool, default true (optional in schema so false is permitted)
 * - created: autodate (onCreate: true, onUpdate: false)
 * - updated: autodate (onCreate: true, onUpdate: true)
 *
 * Access Rules:
 * - listRule: "@request.auth.id != ''"
 * - viewRule: "@request.auth.id != ''"
 * - createRule: "@request.auth.id != ''"
 * - updateRule: "@request.auth.id != ''"
 * - deleteRule: "@request.auth.id != ''"
 *
 * Seed records (12 total, all ativo = true):
 * - tipo_operacao: "Venda", "Outras Receitas"
 * - modalidade: "Mesa", "Balcao", "Delivery", "Comanda"
 * - bandeira: "Visa", "Mastercard", "Elo", "Amex", "Pix", "Dinheiro"
 */

migrate(
  (app) => {
    let col
    try {
      col = app.findCollectionByNameOrId('cadastros')
    } catch (_) {
      col = new Collection({
        name: 'cadastros',
        type: 'base',
        listRule: "@request.auth.id != ''",
        viewRule: "@request.auth.id != ''",
        createRule: "@request.auth.id != ''",
        updateRule: "@request.auth.id != ''",
        deleteRule: "@request.auth.id != ''",
        fields: [
          {
            name: 'tipo',
            type: 'select',
            required: true,
            values: ['tipo_operacao', 'modalidade', 'bandeira'],
            maxSelect: 1,
          },
          {
            name: 'nome',
            type: 'text',
            required: true,
          },
          {
            name: 'ativo',
            type: 'bool',
            required: false,
          },
          {
            name: 'created',
            type: 'autodate',
            onCreate: true,
            onUpdate: false,
          },
          {
            name: 'updated',
            type: 'autodate',
            onCreate: true,
            onUpdate: true,
          },
        ],
        indexes: [
          'CREATE UNIQUE INDEX idx_cadastros_tipo_nome ON cadastros (tipo, nome)',
          'CREATE INDEX idx_cadastros_tipo_ativo ON cadastros (tipo, ativo)',
        ],
      })
      app.save(col)
    }

    const seeds = [
      // tipo_operacao
      { tipo: 'tipo_operacao', nome: 'Venda', ativo: true },
      { tipo: 'tipo_operacao', nome: 'Outras Receitas', ativo: true },
      // modalidade
      { tipo: 'modalidade', nome: 'Mesa', ativo: true },
      { tipo: 'modalidade', nome: 'Balcao', ativo: true },
      { tipo: 'modalidade', nome: 'Delivery', ativo: true },
      { tipo: 'modalidade', nome: 'Comanda', ativo: true },
      // bandeira
      { tipo: 'bandeira', nome: 'Visa', ativo: true },
      { tipo: 'bandeira', nome: 'Mastercard', ativo: true },
      { tipo: 'bandeira', nome: 'Elo', ativo: true },
      { tipo: 'bandeira', nome: 'Amex', ativo: true },
      { tipo: 'bandeira', nome: 'Pix', ativo: true },
      { tipo: 'bandeira', nome: 'Dinheiro', ativo: true },
    ]

    const targetCol = app.findCollectionByNameOrId('cadastros')
    for (const item of seeds) {
      const existing = app.findRecordsByFilter(
        'cadastros',
        `tipo = '${item.tipo}' && nome = '${item.nome}'`,
        '',
        1,
        0,
      )

      if (!existing || existing.length === 0) {
        const record = new Record(targetCol)
        record.set('tipo', item.tipo)
        record.set('nome', item.nome)
        record.set('ativo', item.ativo)
        app.save(record)
      }
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('cadastros')
      app.delete(col)
    } catch (_) {}
  },
)
