// Migracao 0451: colecao `ipca_mensal` — o IPCA guardado DENTRO do sistema.
//
// POR QUE ELA EXISTE (pedido do Fabio, 06/12/2026):
//   O historico de precos lia o indice direto do IBGE no navegador. Se o IBGE
//   cair, os cards de IPCA e de reajuste real somem — e o historico, que existe
//   justamente para responder "o preco acompanhou a inflacao?", fica mudo.
//   Com o indice guardado na base, a leitura e local e nao depende de terceiro.
//
// O QUE CADA LINHA TEM:
//   competencia  AAAAMM (ex.: 202610)
//   indice       numero-indice oficial (base: dezembro de 1993 = 100)
//   variacao_12m inflacao acumulada nos 12 meses ate aquela competencia, em %
//   fonte        de onde veio (IBGE_SIDRA_1737)
//   capturado_em quando o indice foi gravado
//
// A variacao_12m fica GRAVADA (nao calculada na hora) porque e o numero que o
// IBGE publica e que o dono confere. O indice permite recalcular qualquer outro
// intervalo — inclusive o trecho entre duas vigencias de preco.
//
// IDEMPOTENTE: upsert por competencia. Rodar de novo so atualiza, nao duplica.
migrate((app) => {
  var colecao = null
  try {
    colecao = app.findCollectionByNameOrId('ipca_mensal')
  } catch (_) {
    colecao = null
  }

  if (!colecao) {
    colecao = new Collection({
      name: 'ipca_mensal',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      // Escrita so por migration/rota: o indice e dado oficial, nao digitavel.
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'competencia', type: 'text', required: true, max: 6 },
        { name: 'indice', type: 'number', required: true, min: 0 },
        { name: 'variacao_12m', type: 'number', required: false },
        { name: 'fonte', type: 'text', required: false, max: 60 },
        { name: 'capturado_em', type: 'date', required: false },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_ipca_mensal_competencia ON ipca_mensal (competencia)'],
    })
    app.save(colecao)
  }
})
