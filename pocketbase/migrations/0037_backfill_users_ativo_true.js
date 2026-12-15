migrate(
  (app) => {
    // Corrective backfill: migration 0036 added the `ativo` bool field but its
    // backfill check (record.get('ativo') === null) never matched because
    // PocketBase returns the bool zero-value `false` for unset bool fields.
    // Per spec, every existing user must have ativo = true.
    const allUsers = app.findRecordsByFilter('users', 'id != ""', 'created', 0, 0)
    allUsers.forEach((record) => {
      if (record.get('ativo') !== true) {
        record.set('ativo', true)
        app.save(record)
      }
    })
  },
  (app) => {
    // no-op: nothing to revert
  },
)
