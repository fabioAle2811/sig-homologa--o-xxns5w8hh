migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('_pb_users_auth_')

    try {
      app.findAuthRecordByEmail('_pb_users_auth_', 'fabio@santodisco.com.br')
      return // Already seeded
    } catch (_) {}

    const record = new Record(users)
    record.setEmail('fabio@santodisco.com.br')
    record.setPassword('Skip@Pass')
    record.setVerified(true)
    record.set('name', 'Fábio')
    app.save(record)
  },
  (app) => {
    try {
      const record = app.findAuthRecordByEmail('_pb_users_auth_', 'fabio@santodisco.com.br')
      app.delete(record)
    } catch (_) {}
  },
)
