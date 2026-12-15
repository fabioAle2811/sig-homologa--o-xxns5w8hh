/// <reference path="../pb_data/types.d.ts" />
// 1700000009_base_camada_09_20261215.js — SOMENTE HOMOLOGAÇÃO
//
// Camada 9 de 9: 1 coleção(ões) cujas dependências já existem.
// Base do banco: esquema REAL de produção (projeto 49648) em 15/12/2026, lido por
// GET /backend/v1/sonda/esquema. O histórico de migrações não reconstrói o banco do zero
// (0018, 0121, 0122… esvaziadas); as antigas ficam em pocketbase/_migracoes_historicas/.
// O validador do Skip só enxerga coleções de migrações ANTERIORES: por isso as camadas, e
// vínculos circulares e autovínculos entram só na última. Não cria registros.

migrate(
  (app) => {
    const colecoes = [{"id":"pbc_4009018055","listRule":"@request.auth.id != \"\"","viewRule":"@request.auth.id != \"\"","createRule":"@request.auth.id != \"\"","updateRule":"@request.auth.id != \"\"","deleteRule":"@request.auth.id != \"\"","name":"settlement_itens","type":"base","fields":[{"autogeneratePattern":"[a-z0-9]{15}","help":"","hidden":false,"id":"text3208210256","max":15,"min":15,"name":"id","pattern":"^[a-z0-9]+$","presentable":false,"primaryKey":true,"required":true,"system":true,"type":"text"},{"cascadeDelete":true,"collectionId":"pbc_4149088774","help":"","hidden":false,"id":"relation3718191953","maxSelect":1,"minSelect":0,"name":"settlement","presentable":false,"required":true,"system":false,"type":"relation"},{"cascadeDelete":false,"collectionId":"pbc_1581887741","help":"","hidden":false,"id":"relation1720955837","maxSelect":1,"minSelect":0,"name":"lancamento","presentable":false,"required":true,"system":false,"type":"relation"},{"cascadeDelete":false,"collectionId":"pbc_3848860771","help":"","hidden":false,"id":"relation4116289369","maxSelect":1,"minSelect":0,"name":"filial","presentable":false,"required":false,"system":false,"type":"relation"},{"cascadeDelete":false,"collectionId":"pbc_2380140680","help":"","hidden":false,"id":"relation2362683458","maxSelect":1,"minSelect":0,"name":"conta_pagamento","presentable":false,"required":false,"system":false,"type":"relation"},{"help":"","hidden":false,"id":"select2608907034","maxSelect":1,"name":"posicao","presentable":false,"required":true,"system":false,"type":"select","values":["Pagar","Receber"]},{"help":"","hidden":false,"id":"number2418465583","max":null,"min":null,"name":"valor_bruto","onlyInt":false,"presentable":false,"required":true,"system":false,"type":"number"},{"autogeneratePattern":"","help":"","hidden":false,"id":"text305795341","max":0,"min":0,"name":"observacao","pattern":"","presentable":false,"primaryKey":false,"required":false,"system":false,"type":"text"},{"hidden":false,"id":"autodate2990389176","name":"created","onCreate":true,"onUpdate":false,"presentable":false,"system":false,"type":"autodate"},{"hidden":false,"id":"autodate3332085495","name":"updated","onCreate":true,"onUpdate":true,"presentable":false,"system":false,"type":"autodate"},{"autogeneratePattern":"","help":"","hidden":false,"id":"text1394216493","max":0,"min":0,"name":"movimento_id","pattern":"","presentable":false,"primaryKey":false,"required":false,"system":false,"type":"text"},{"help":"","hidden":false,"id":"bool2233561771","name":"conciliado","presentable":false,"required":false,"system":false,"type":"bool"}],"indexes":["CREATE UNIQUE INDEX idx_settlement_itens_unico ON settlement_itens (settlement, lancamento)","CREATE INDEX idx_settlement_itens_settlement ON settlement_itens (settlement)"],"system":false}]
    app.importCollections(colecoes, false)
    console.log('[1700000009_base_camada_09_20261215] colecoes=' + colecoes.length)
  },
  (app) => {},
)
