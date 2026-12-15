/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0275: campos "desconto_ifood" e "desconto_loja" na coleção vendas.
 *
 * Divide o desconto de pedidos iFood pelo CUSTEADOR (o que o Mogo não sabe):
 *  - desconto_ifood: incentivo promocional custeado pelo iFood → subsídio
 *    (o iFood devolve; NÃO é despesa da loja).
 *  - desconto_loja: incentivo custeado pela A Santo Disco → despesa própria
 *    de promoção (conta 2101116 no consolidador).
 * Fonte da divisão: rel de pedidos do iFood, colunas "INCENTIVO PROMOCIONAL
 * DO IFOOD (R$)" × "INCENTIVO PROMOCIONAL DA LOJA (R$)", casadas pela ponte
 * display_id_ifood. O campo "desconto" (total, do Mogo) permanece intacto.
 *
 * Números (number, default 0). Histórico nasce 0; backfill out/26 e set/26
 * feito pelo Ludwig a partir dos rels de pedidos (747 vendas com incentivo).
 * PADRÃO 0191: fields.getByName retorna NULL quando não existe — guarda por
 * falsy, nunca por try/catch.
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('vendas')
    if (!col.fields.getByName('desconto_ifood')) {
      col.fields.add(
        new NumberField({
          name: 'desconto_ifood',
          required: false,
          onlyInt: false,
          min: null,
          max: null,
        }),
      )
    }
    if (!col.fields.getByName('desconto_loja')) {
      col.fields.add(
        new NumberField({
          name: 'desconto_loja',
          required: false,
          onlyInt: false,
          min: null,
          max: null,
        }),
      )
    }
    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('vendas')
      const f1 = col.fields.getByName('desconto_ifood')
      if (f1) col.fields.remove(f1)
      const f2 = col.fields.getByName('desconto_loja')
      if (f2) col.fields.remove(f2)
      app.save(col)
    } catch (_) {}
  },
)
