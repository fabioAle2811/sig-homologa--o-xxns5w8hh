/// <reference path="../pb_data/types.d.ts" />
// Normaliza todos os usuários existentes da coleção 'users' setando emailVisibility = true.
// Permite que campos de e-mail fiquem visíveis para administradores não-superusuários na listagem e edição.
// Idempotente: atualiza apenas registros onde emailVisibility não está definido como true.

migrate(
  (app) => {
    const users = app.findRecordsByFilter('users', 'emailVisibility != true', '', 0, 0)
    for (const record of users) {
      record.set('emailVisibility', true)
      app.save(record)
    }
  },
  (app) => {
    // Reversão opcional (não reverte o valor de visibilidade caso não estritamente necessário)
  },
)
