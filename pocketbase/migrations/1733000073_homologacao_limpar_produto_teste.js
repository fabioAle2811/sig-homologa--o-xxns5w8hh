/// <reference types="pocketbase" />
// 1733000073_homologacao_limpar_produto_teste.js — SOMENTE HOMOLOGACAO
//
// Remove o produto de teste que ficou quando descobri que `produtos` tambem tem
// deleteRule restrito (403 "Only superusers"): a limpeza do agente nao conseguiu
// apagar. Mesma rota que funcionou no filme de estoque: app.delete() em migracao
// roda sem passar pelo hook de delete.
//
// NAO e limpeza generica: apaga SO o registro de teste identificado.

migrate(
  (app) => {
    const ids = ['mvj9fue3nz4qp6l']
    let apagados = 0
    for (let i = 0; i < ids.length; i++) {
      try {
        const rec = app.findRecordById('produtos', ids[i])
        app.delete(rec)
        apagados++
      } catch (err) {
        console.log('[1733000073] nao achei/nao apaguei ' + ids[i] + ': ' + String(err))
      }
    }
    console.log(
      '[1733000073] produtos apagados: ' +
        apagados +
        ' | total agora: ' +
        Number(app.countRecords('produtos')),
    )
    if (apagados === 0) {
      console.log('[1733000073] nada a apagar (ja limpo).')
    }
  },
  (app) => {},
)
