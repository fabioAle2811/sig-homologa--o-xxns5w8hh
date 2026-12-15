/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0276 (Reino de Hades — seed): regra do desconto iFood dividido
 * por custeador.
 *
 * DADO um pedido iFood com desconto na /vendas
 * QUANDO o rel de pedidos do iFood (casado pela ponte display_id_ifood)
 *       informar INCENTIVO PROMOCIONAL DO IFOOD × DA LOJA
 * ENTÃO desconto_ifood = incentivo custeado pelo iFood (subsídio, NÃO é
 *       despesa da loja) e desconto_loja = incentivo custeado pela loja
 *       (despesa própria de promoção, conta 2101116); desconto_origem
 *       permanece = ORIGEM da campanha (Mogo), que NÃO é o custeador;
 *       desconto_ifood + desconto_loja = desconto (±0,02) quando ambos
 *       informados (guard no vendas_ingest).
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')
    let existente = null
    try {
      existente = app.findFirstRecordByFilter(col, 'titulo = {:t}', {
        t: 'Vendas: desconto iFood dividido por custeador (desconto_ifood/desconto_loja)',
      })
    } catch (_) {} // findFirstRecordByFilter lança "no rows" quando não existe — padrão 0191
    if (existente) return
    const rec = new Record(col)
    rec.set(
      'titulo',
      'Vendas: desconto iFood dividido por custeador (desconto_ifood/desconto_loja)',
    )
    rec.set(
      'regra',
      'DADO um pedido iFood com desconto na coleção vendas (desconto > 0), QUANDO o rel de pedidos do iFood — casado pela ponte display_id_ifood — informar INCENTIVO PROMOCIONAL DO IFOOD × INCENTIVO PROMOCIONAL DA LOJA, ENTÃO desconto_ifood = parcela custeada pelo iFood (subsídio, NÃO é despesa da loja) e desconto_loja = parcela custeada pela loja (despesa própria de promoção, conta 2101116); desconto_origem permanece = ORIGEM da campanha no Mogo, que NÃO é o custeador; e desconto_ifood + desconto_loja = desconto (±0,02) quando ambos informados (guard no vendas_ingest).',
    )
    rec.set('modulo', 'Vendas')
    rec.set('origem', 'Rodada out/26 — caso 061961/8188 (Fábio, 20/10/2026)')
    rec.set('status', 'Ativa')
    rec.set('filial', '')
    app.save(rec)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('regras_negocio')
      const rec = app.findFirstRecordByFilter(col, 'titulo = {:t}', {
        t: 'Vendas: desconto iFood dividido por custeador (desconto_ifood/desconto_loja)',
      })
      if (rec) app.delete(rec)
    } catch (_) {}
  },
)
