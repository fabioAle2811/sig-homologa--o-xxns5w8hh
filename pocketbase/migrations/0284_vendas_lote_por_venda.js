/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0284 — VENDAS: 1 venda = 1 lançamento = 1 lote.
 *
 * Re-loteia os lançamentos granulares de vendas existentes: o lote_id deixa de
 * ser compartilhado por dia (ex.: assinada-vendas-santo-disco-2026-10-18 com N
 * vendas dentro) e passa a ser ÚNICO POR VENDA, anexando o numero_pedido e um
 * contador de segurança contra np repetido no mesmo dia+modalidade (mesas/
 * comandas — sugestão do Fábio):
 *
 *   assinada-vendas-<slug>-<dia>-<np>            (1 venda)
 *   assinada-vendas-<slug>-<dia>-<np>-2          (np repetido no dia → contador)
 *   banco-vendas-<slug>-<dia>-<np>[-N]
 *   vendas-granular-<slug>-<modalidade>-<dia>-<np>[-N]
 *
 * np vazio → 'snp'. Taxas (dre-vendas-*) NÃO são tocadas (não são venda).
 * Idempotente: lote_id já no formato novo fica intacto. Dados intactos — só o
 * lote_id é renomeado.
 */

function slugDe(filial) {
  return String(filial || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
}

function modSlugDe(mod) {
  // mesmo normKey do consolidador: só [0-9a-z]
  const out = String(mod || '').toLowerCase()
  let r = ''
  for (let i = 0; i < out.length; i++) {
    const c = out.charCodeAt(i)
    if ((c >= 48 && c <= 57) || (c >= 97 && c <= 122)) r += out[i]
  }
  return r || 'smod'
}

migrate(
  (app) => {
    console.log(
      '[migration 0284] Re-loteando lançamentos granulares de vendas (1 venda = 1 lote)...',
    )

    const col = app.findCollectionByNameOrId('lancamentos')

    // Famílias de lote granular de VENDAS (receita 1:1). dre-vendas- (taxas) fica.
    const familias = [
      { prefixo: 'assinada-vendas-', temMod: false },
      { prefixo: 'banco-vendas-', temMod: false },
      { prefixo: 'vendas-granular-', temMod: true },
    ]

    let reloteados = 0
    let jaNovo = 0

    for (const fam of familias) {
      // varre os lotes distintos existentes dessa família
      const recs = app.findRecordsByFilter(
        'lancamentos',
        'ativo = true && lote_id ~ {:p}',
        'lote_id',
        10000,
        0,
        { p: fam.prefixo },
      )
      // agrupa por lote_id atual
      const porLote = {}
      for (const r of recs) {
        const l = String(r.get('lote_id') || '')
        if (!porLote[l]) porLote[l] = []
        porLote[l].push(r)
      }
      for (const loteAntigo of Object.keys(porLote)) {
        const itens = porLote[loteAntigo]
        // contador por np DENTRO do lote antigo (dia+modalidade)
        const contPorNp = {}
        for (const r of itens) {
          const doc = String(r.get('documento') || '').trim()
          const np = doc || 'snp'
          const n = (contPorNp[np] || 0) + 1
          contPorNp[np] = n
          const atual = String(r.get('lote_id') || '')
          // idempotência: o lote do grupo já incorpora o np (formato novo) → pular
          // (re-run não re-anexa; cobre formato com e sem contador)
          if (loteAntigo.indexOf('-' + np + '-') !== -1 || loteAntigo.endsWith('-' + np)) {
            jaNovo++
            continue
          }
          const novoLote = n === 1 ? loteAntigo + '-' + np : loteAntigo + '-' + np + '-' + n
          r.set('lote_id', novoLote)
          app.save(r)
          reloteados++
        }
      }
    }

    console.log(
      '[migration 0284] Re-loteamento concluído: ' +
        reloteados +
        ' lançamento(s) re-loteado(s); ' +
        jaNovo +
        ' já no formato novo.',
    )
  },
  (app) => {
    // Down: NÃO restaura lotes compartilhados (a re-lotação é o novo padrão;
    // reverter re-agruparia e destruiria a granularidade 1:1 na tela).
    console.log(
      '[migration 0284] Down no-op — o formato 1 venda = 1 lote é o novo padrão (regra CERBERO).',
    )
  },
)
