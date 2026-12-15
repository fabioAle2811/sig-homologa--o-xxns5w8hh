/// <reference path="../pb_data/types.d.ts" />

// 1733000035_movimento_nao_se_apaga_api.js
//
// Regra Hades "Movimento de estoque não se apaga" — 14/12/2026, fechamento da dívida:
//   - movimentacoes_estoque: updateRule e deleteRule passam a nulas (só superusuário).
//     O front nunca edita nem apaga movimento; os hooks gravam com $app (sem regra de API).
//   - CERBERO RULES SYNC: texto da regra sem a lista de dívida.
// Roda em banco vazio (a coleção nasce na 0249). Down devolve as regras anteriores.

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('movimentacoes_estoque')
    col.updateRule = null
    col.deleteRule = null
    app.save(col)

    const rc = app.findCollectionByNameOrId('regras_negocio')
    let rec = null
    try {
      rec = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
        m: 'Estoque',
        t: 'Movimento de estoque não se apaga: desfaz-se com estorno',
      })
    } catch (_) {
      rec = new Record(rc)
      rec.set('modulo', 'Estoque')
      rec.set('titulo', 'Movimento de estoque não se apaga: desfaz-se com estorno')
      rec.set('filial', '')
    }
    rec.set(
      'regra',
      'DADO um movimento de estoque gravado, QUANDO a origem dele deixa de valer (lançamento excluído, desvalidado ou editado; consumo da equipe cancelado ou relançado), ENTÃO o movimento permanece no filme e nasce um ESTORNO com sinal contrário e a mesma data — o histórico do Kardex nunca perde linhas; ' +
        'o estorno é idempotente pelo documento "estorno_<id>"; o espelho estoque_atual é atualizado pelo hook de movimentacoes_estoque. ' +
        'Vigente desde 14/12/2026 em todos os caminhos do lançamento (exclusão, desvalidação e regeneração na edição — lancamentos_custo_movel) e do consumo da equipe (consumos_equipe_cancelar e consumos_equipe_ingest); revalidar depois de desvalidar cria uma entrada nova, porque movimento estornado não conta como duplicidade. ' +
        'Pela API, editar e apagar movimento ficou restrito ao superusuário (updateRule/deleteRule nulas); os hooks gravam por dentro. ' +
        'A rota /estoque/regenerar-movimentos, que apagava todas as entradas nfe sem checar login, foi desativada (410).',
    )
    rec.set('status', 'Ativa')
    rec.set('origem', 'decisão do dono 14/12/2026 — estorno em todos os caminhos do lançamento')
    app.save(rec)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('movimentacoes_estoque')
    col.updateRule = "@request.auth.id != ''"
    col.deleteRule = "@request.auth.id != ''"
    app.save(col)
  },
)
