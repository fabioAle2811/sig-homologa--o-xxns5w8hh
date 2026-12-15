migrate(
  (app) => {
    // fator_derivacao was added in 0009 as an optional Number field
    // intended to default to 1.0. PocketBase number columns backfill
    // existing rows with the zero value (0), not NULL, so the
    // IS NULL backfill in 0009 did not fire. Set the intended 1.0
    // default on every existing row that still holds the zero value.
    //
    // A derivation factor of 0 is never meaningful (it would zero out
    // every derivation), so coercing 0 -> 1.0 is safe here.
    app
      .db()
      .newQuery(
        'UPDATE skus SET fator_derivacao = 1.0 WHERE fator_derivacao IS NULL OR fator_derivacao = 0',
      )
      .execute()
  },
  (app) => {
    // No-op revert: leaving the backfilled 1.0 values in place is
    // harmless and there is no prior meaningful value to restore.
  },
)
