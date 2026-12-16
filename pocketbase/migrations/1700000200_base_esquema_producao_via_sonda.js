/// <reference path="../pb_data/types.d.ts" />
// 1700000200_base_esquema_producao_via_sonda.js — SOMENTE HOMOLOGAÇÃO (15/12/2026)
//
// Base do banco da homologação: importa o esquema REAL de produção (projeto 49648) —
// coleções com campos, regras de API e índices — lido na hora pela rota somente leitura
// GET /backend/v1/sonda/esquema (chave no segredo ESQUEMA_PRODUCAO_CHAVE).
//
// Por que assim: o histórico de migrações não reconstrói o banco do zero (0018, 0121, 0122
// e outras foram esvaziadas depois de aplicadas); as antigas ficam em
// pocketbase/_migracoes_historicas/ só como registro. Um arquivo com o esquema inteiro
// esbarrava no validador do Skip (que só enxerga coleções de migrações anteriores) e na
// mesclagem do sync com o GitHub. Aqui o PocketBase importa tudo numa transação e resolve
// sozinho ordem e vínculos circulares.
//
// Não cria registros. Não grava nada em produção (a rota só lê).

migrate(
  (app) => {
    const chave = String($secrets.get('ESQUEMA_PRODUCAO_CHAVE') || '')
    if (!chave) {
      throw new Error(
        'Segredo ESQUEMA_PRODUCAO_CHAVE ausente: não há como ler o esquema de produção.',
      )
    }
    const res = $http.send({
      url: 'https://gestao-de-insumos-f9832.shrd03.internal.goskip.dev/backend/v1/sonda/esquema',
      method: 'GET',
      headers: { 'X-Sonda-Chave': chave },
      timeout: 60,
    })
    if (res.statusCode !== 200 || !res.json || !res.json.sucesso) {
      throw new Error(
        'Esquema de produção indisponível: HTTP ' +
          res.statusCode +
          ' ' +
          String(res.raw).slice(0, 200),
      )
    }
    const colecoes = []
    const lista = res.json.colecoes || []
    for (let i = 0; i < lista.length; i++) {
      const c = lista[i]
      delete c.created
      delete c.updated
      colecoes.push(c)
    }
    app.importCollections(colecoes, false)
    console.log('[1700000200_base_esquema_producao] colecoes importadas=' + colecoes.length)
  },
  (app) => {},
)
