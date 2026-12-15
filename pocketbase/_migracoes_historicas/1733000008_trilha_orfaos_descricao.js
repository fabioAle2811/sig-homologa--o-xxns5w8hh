// 1733000008_trilha_orfaos_descricao
//
// Item 1a da prontidão Financial iFood (11/12/2026) — parte 3.
//
// A migração 007 tentou gravar a trilha em bruto._inativacao e o valor não
// persistiu (o JSON cru do campo não aceitou a mutação do objeto). A trilha
// passa então para o campo `description` (texto, visível na tela) e o bruto
// é reescrito serializado.
//
// Idempotente: só age em ativo=false que ainda não tem a marca.

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('ifood_fin_events')
    if (!col) throw new Error('Coleção ifood_fin_events não existe.')

    const MARCA = '[INATIVADO 2026-12-11: duplicata orfa]'

    const inativos = app.findRecordsByFilter('ifood_fin_events', 'ativo = false', '', 0, 0)

    for (let i = 0; i < inativos.length; i++) {
      const r = inativos[i]
      const desc = String(r.get('description') || '')
      if (desc.indexOf('duplicata orfa') >= 0) continue

      r.set('description', (desc + ' ' + MARCA).substring(0, 300))
      app.save(r)

      // bruto: reescreve serializado para o campo JSON aceitar a mutação.
      try {
        const raw = r.get('bruto')
        let obj = raw
        if (typeof raw === 'string') {
          try {
            obj = JSON.parse(raw)
          } catch (_) {
            obj = { _original: raw }
          }
        }
        if (obj && typeof obj === 'object') {
          obj._inativacao = {
            item: 'item-1a-orfao-20261211',
            motivo: 'duplicata orfa (filial vazia) do mesmo evento que ja existe com filial',
            quando: '2026-12-11',
          }
          r.set('bruto', JSON.stringify(obj))
          app.save(r)
        }
      } catch (_) {}
    }
  },
  (app) => {
    const inativos = app.findRecordsByFilter('ifood_fin_events', 'ativo = false', '', 0, 0)
    for (let i = 0; i < inativos.length; i++) {
      const r = inativos[i]
      const desc = String(r.get('description') || '')
      r.set('description', desc.replace(/\s*\[INATIVADO 2026-12-11: duplicata orfa\]/g, ''))
      app.save(r)
    }
  },
)
