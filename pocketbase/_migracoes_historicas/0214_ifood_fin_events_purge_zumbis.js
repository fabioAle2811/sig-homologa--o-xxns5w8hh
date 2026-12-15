/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0214: purga dos registros ZUMBIS de ifood_fin_events.
 *
 * Os 8 registros criados pela versão anterior do hook usavam evento_id =
 * reference.id puro (GUID do pedido) — colapsavam vários eventos do mesmo
 * pedido em 1 linha. A chave correta (composta id|categoria|valor) SEMPRE
 * contém '|'. Zumbi = evento_id sem pipe.
 *
 * Dados sintéticos da loja de teste iFood — sem valor de negócio.
 */

migrate(
  (app) => {
    let removidos = 0
    try {
      const todos = app.findRecordsByFilter('ifood_fin_events', '', '', 4096, 0)
      for (const r of todos) {
        const eid = String(r.get('evento_id') || '')
        if (eid.indexOf('|') < 0) {
          app.delete(r)
          removidos++
        }
      }
    } catch (_) {}
    console.log('[mig 0214] zumbis removidos: ' + removidos)
  },
  (app) => {
    // down: no-op (dados de teste não são restauráveis — e não precisam ser)
  },
)
