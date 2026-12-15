// Cria a coleção f360_syncs para registrar operações de sincronização
// de relatórios gerenciais do F360 (status, report_id, dados, etc.).
// Regras de acesso: todas públicas (List/View/Create/Update/Delete Public).
//
// Robusto contra estado órfão: tentativas anteriores podem ter deixado uma
// coleção com casing diferente. Antes de criar, procuramos por todos os
// casings via findCollectionByNameOrId (case-sensitive em PB). Se não
// existir NENHUM, criamos. O nome "f360_syncs" é único case-insensitive
// no SQLite, então o nome inferior é o que prevalece na API REST.
//
// ATENÇÃO: Skip Cloud NÃO permite SQL cru em tabelas internas (_collections).
// Toda manipulação de schema deve ir pelas APIs `findCollectionByNameOrId`
// e `new Collection` / `app.save`.
migrate(
  (app) => {
    // ---- 1. Procurar a coleção (vários casings) ----
    let collection = null
    const candidates = ['f360_syncs', 'F360_Syncs', 'F360_syncs', 'f360_Syncs', 'F360_SYNCS']
    for (let i = 0; i < candidates.length; i++) {
      try {
        collection = app.findCollectionByNameOrId(candidates[i])
        break
      } catch (_) {}
    }

    // ---- 2. Criar se não existir ----
    if (!collection) {
      collection = new Collection({
        name: 'f360_syncs',
        type: 'base',
        listRule: '',
        viewRule: '',
        createRule: '',
        updateRule: '',
        deleteRule: '',
        fields: [
          { name: 'tipo', type: 'text', required: true },
          {
            name: 'status',
            type: 'select',
            required: true,
            values: ['Aguardando', 'Concluido', 'Erro'],
            maxSelect: 1,
          },
          { name: 'report_id', type: 'text' },
          { name: 'data_inicio', type: 'date' },
          { name: 'data_fim', type: 'date' },
          { name: 'dados', type: 'json' },
          { name: 'erro', type: 'text' },
          { name: 'tentativas', type: 'number' },
          { name: 'webhook_recebido', type: 'bool' },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
      })
    }

    app.save(collection)

    // ---- 3. Defaults de dados (não suportados no schema do PB) ----
    // Garantidos via SQL apenas na tabela própria f360_syncs ( permitido).
    try {
      app
        .db()
        .newQuery(
          "UPDATE f360_syncs SET tipo = 'Relatorio Gerencial' WHERE tipo IS NULL OR tipo = ''",
        )
        .execute()
    } catch (_) {}
    try {
      app
        .db()
        .newQuery("UPDATE f360_syncs SET status = 'Aguardando' WHERE status IS NULL OR status = ''")
        .execute()
    } catch (_) {}
    try {
      app.db().newQuery('UPDATE f360_syncs SET tentativas = 0 WHERE tentativas IS NULL').execute()
    } catch (_) {}
    try {
      app
        .db()
        .newQuery('UPDATE f360_syncs SET webhook_recebido = 0 WHERE webhook_recebido IS NULL')
        .execute()
    } catch (_) {}
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('f360_syncs')
      app.delete(collection)
    } catch (_) {}
  },
)
