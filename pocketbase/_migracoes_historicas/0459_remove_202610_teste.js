// Migracao 0459: REMOVE a competencia 202610 do IPCA — TESTE de recuperacao.
//
// POR QUE: a rota /backend/v1/ipca/atualizar precisa provar que GRAVA, nao so
// que le. Apagar a ultima competencia e pedir para a rota recupera-la e o unico
// teste honesto: se ela voltar com os mesmos numeros, a escrita funciona.
//
// ESTA MIGRATION NAO PODE FICAR ASSIM: a 0460 depende dela ter rodado.
// O estado final e o esperado: 202610 de volta, com indice 7706.59 e 4.63%.
migrate((app) => {
  try {
    const rec = app.findFirstRecordByData('ipca_mensal', 'competencia', '202610')
    app.delete(rec)
  } catch (_) {
    // nao existe: ok
  }
})
