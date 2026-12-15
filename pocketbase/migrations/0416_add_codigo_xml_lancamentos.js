/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0416: campos de identidade do item do XML na coleção lancamentos.
 *
 * PROBLEMA (diagnóstico 11/11/2026): o hook nfe_auto_receive.js já extraía
 * `cProd` (código do produto no fornecedor) e `xProd` (descrição do XML) e
 * fazia `rec.set('descricao_xml', ...)` — mas o campo NÃO EXISTIA na coleção.
 * O PocketBase ignora campo inexistente em silêncio: o dado era descartado e
 * ninguém percebia.
 *
 * CONSEQUÊNCIA MEDIDA: o de-para casa por PRIORIDADE 1 = codigo_xml do
 * depara_itens × cProd do item. Sem o cProd gravado, essa prioridade NUNCA
 * dispara em nota nova, e sobra o match por descrição (substring), que falha
 * em casos como "Queijo Mussarela 3KG" × SKU "Muçarela MP".
 *
 * Estes campos são a chave de identidade do item do fornecedor — sem eles o
 * de-para não tem como aprender.
 */

migrate(
  (app) => {
    const collection = app.findCollectionByNameOrId('lancamentos')

    // código do produto no fornecedor (cProd do XML)
    if (!collection.fields.getByName('codigo_xml')) {
      collection.fields.add(
        new TextField({
          name: 'codigo_xml',
          required: false,
          max: 60,
        }),
      )
    }

    // descrição exata do produto no XML (xProd) — preservada mesmo se o humano
    // editar a descrição visível do lançamento
    if (!collection.fields.getByName('descricao_xml')) {
      collection.fields.add(
        new TextField({
          name: 'descricao_xml',
          required: false,
          max: 500,
        }),
      )
    }

    app.save(collection)
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('lancamentos')
      const c1 = collection.fields.getByName('codigo_xml')
      if (c1) collection.fields.removeById(c1.id)
      const c2 = collection.fields.getByName('descricao_xml')
      if (c2) collection.fields.removeById(c2.id)
      app.save(collection)
    } catch (_) {}
  },
)
