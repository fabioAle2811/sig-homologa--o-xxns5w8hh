/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0285 — Regra CERBERO: Vendas — 1 venda = 1 lançamento = 1 lote.
 *
 * Consolida o desenho aprovado pelo Fábio (21/10): em /lancamentos cada venda
 * aparece sozinha (sem colapso visual por lote compartilhado). O lote_id das
 * pernas granulares de vendas passa a ser ÚNICO POR VENDA:
 *
 *   assinada-vendas-<slug>-<dia>-<np>[-<contador>]
 *   banco-vendas-<slug>-<dia>-<np>[-<contador>]
 *   vendas-granular-<slug>-<modalidade>-<dia>-<np>[-<contador>]
 *
 * O contador (-2, -3...) existe porque mesa/comanda podem repetir numero de
 * pedido no mesmo dia+modalidade — venda repetida fica VISÍVEL como exceção
 * nomeada em vez de colidir silenciosamente (sugestão do Fábio). np vazio vira
 * 'snp'. Taxas (dre-vendas-*) continuam diárias agregadas — não são venda.
 * Idempotente por (modulo, titulo).
 */

migrate(
  (app) => {
    console.log('[migration 0285] Sincronizando regra CERBERO: 1 venda = 1 lançamento = 1 lote...')

    const regrasCol = app.findCollectionByNameOrId('regras_negocio')
    const versaoOrigem = 'v0.0.1243'

    const def = {
      modulo: 'Vendas',
      titulo: 'Vendas: 1 venda = 1 lançamento = 1 lote (lote_id com np e contador)',
      regra:
        'DADO que o consolidador de vendas (/backend/v1/vendas/consolidar) gera lançamentos granulares 1:1, QUANDO cria o lançamento de qualquer venda (pernas PIX banco-vendas-, Assinada assinada-vendas- ou genérica vendas-granular-), ENTÃO o lote_id é ÚNICO POR VENDA no formato <família>-<slug-filial>-<dia>[-<modalidade>]-<numero_pedido>[-<contador>], onde o contador (-2, -3...) só existe se o mesmo numero_pedido repetir no mesmo dia+modalidade (mesas/comandas) e numero_pedido vazio vira snp; a tela /lancamentos exibe cada venda como lançamento individual sem agrupamento por dia; a re-consolidação remove os lotes do dia por PREFIXO (família+dia) preservando registros conciliados ou liquidados com edição manual; os lotes de TAXA (dre-vendas-) permanecem diários agregados porque não são venda.',
      status: 'Ativa',
      origem: versaoOrigem,
      filial: '',
      termoBusca: '1 venda = 1 lançamento = 1 lote',
    }

    let existing = null
    try {
      existing = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && (titulo = {:titulo} || titulo ~ {:termoBusca})',
        {
          modulo: def.modulo,
          titulo: def.titulo,
          termoBusca: def.termoBusca,
        },
      )
    } catch (_) {
      existing = null
    }

    if (existing) {
      existing.set('modulo', def.modulo)
      existing.set('titulo', def.titulo)
      existing.set('regra', def.regra)
      existing.set('status', def.status)
      existing.set('origem', def.origem)
      existing.set('filial', def.filial)
      app.save(existing)
      console.log(
        '[migration 0285] Regra CERBERO atualizada: ' + existing.id + ' (' + def.titulo + ')',
      )
    } else {
      const nova = new Record(regrasCol, {
        modulo: def.modulo,
        titulo: def.titulo,
        regra: def.regra,
        status: def.status,
        origem: def.origem,
        filial: def.filial,
      })
      app.save(nova)
      console.log('[migration 0285] Regra CERBERO criada: ' + nova.id + ' (' + def.titulo + ')')
    }
  },
  (app) => {
    try {
      const regra = app.findFirstRecordByFilter('regras_negocio', 'titulo = {:t}', {
        t: 'Vendas: 1 venda = 1 lançamento = 1 lote (lote_id com np e contador)',
      })
      if (regra) app.delete(regra)
    } catch (_) {}
  },
)
