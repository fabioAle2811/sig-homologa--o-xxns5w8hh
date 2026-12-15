// 1733000007_trilha_orfaos_fin_events
//
// Item 1a da prontidão Financial iFood (11/12/2026) — parte 2.
//
// A migração 1733000006 inativou os 3 órfãos (ativo=false) e lhes devolveu a
// filial do gêmeo, mas a coleção ifood_fin_events NÃO tem campo `observacao`:
// o valor foi descartado em silêncio. Como a regra da casa exige trilha, ela
// fica embutida no bruto (JSON que já guarda o payload original).
//
// Idempotente: só mexe em quem está ativo=false e ainda não tem a trilha.

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('ifood_fin_events')
    if (!col) throw new Error('Coleção ifood_fin_events não existe.')

    const MARCA = 'item-1a-orfao-20261211'

    const inativos = app.findRecordsByFilter('ifood_fin_events', 'ativo = false', '', 0, 0)

    for (let i = 0; i < inativos.length; i++) {
      const r = inativos[i]
      let b = r.get('bruto') || {}
      if (typeof b !== 'object') b = { _original: b }
      if (b._inativacao && b._inativacao.item === MARCA) continue

      b._inativacao = {
        item: MARCA,
        motivo: 'duplicata orfa (filial vazia) do mesmo evento, que ja existe com filial',
        quando: '2026-12-11',
        ref: 'artifacts/ifood-financial-prontidao-20261211.md',
      }
      r.set('bruto', b)
      app.save(r)
    }
  },
  (app) => {
    const inativos = app.findRecordsByFilter('ifood_fin_events', 'ativo = false', '', 0, 0)
    for (let i = 0; i < inativos.length; i++) {
      const r = inativos[i]
      let b = r.get('bruto') || {}
      if (typeof b === 'object' && b._inativacao) {
        delete b._inativacao
        r.set('bruto', b)
        app.save(r)
      }
    }
  },
)
