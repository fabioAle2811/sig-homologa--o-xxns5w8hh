// pocketbase/migrations/0494_depara_lancamento_ref.js
//
// =============================================================================
// REFERÊNCIA DA NOTA QUE ENSINOU O DE-PARA (Fábio, 12/12/2026)
//
// DECISÃO DO DONO: o de-para é alimentado NO VÍNCULO, não no aceite da nota —
// o aceite acontece fora do SIG hoje e não pode virar gargalo. O mercado
// (Sigeflex, TotalERP) só memoriza depois da nota aceita, justamente para não
// aprender com nota que pode ser descartada; aqui essa proteção é trocada por
// velocidade, com um custo explícito.
//
// O CUSTO, E COMO ELE FICA AUDITÁVEL:
// se o usuário vincular um item e depois excluir o lançamento, o de-para fica
// com um aprendizado que nunca foi confirmado por uma entrada real. Para isso
// ser detectável e não silencioso:
//
//   lancamento_ref   — id do lançamento de NF-e que originou o vínculo.
//                      Com ele é possível saber de onde veio cada regra e, se o
//                      lançamento desaparecer, marcar o registro para revisão.
//
// Quando a integração com a SEFAZ for direta, a regra muda para o aceite e este
// campo continua útil: passa a apontar a nota aceita.
// =============================================================================

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('depara_itens')
    if (!col) {
      throw new Error('Coleção depara_itens não encontrada — abortando sem alterar nada.')
    }

    if (!col.fields.getByName('lancamento_ref')) {
      col.fields.add(
        new TextField({
          name: 'lancamento_ref',
          required: false,
        }),
      )
    }

    app.save(col)

    try {
      app
        .db()
        .newQuery(
          'CREATE INDEX IF NOT EXISTS idx_depara_lancamento_ref ON depara_itens (lancamento_ref)',
        )
        .execute()
    } catch (errIdx) {
      console.warn('[migration 0494] Índice de lancamento_ref não criado: ' + errIdx)
    }

    console.log('[migration 0494] campo lancamento_ref disponível em depara_itens.')
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('depara_itens')
      if (col && col.fields.getByName('lancamento_ref')) {
        col.fields.removeByName('lancamento_ref')
        app.save(col)
      }
    } catch (_) {
      // coleção já pode não existir num restore
    }
  },
)
